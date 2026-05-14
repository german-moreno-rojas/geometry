// backend/src/worker.js
// Consumer de Kafka — solo se usa en producción
// Lee eventos del topic "game-events" y actualiza Redis + PostgreSQL
// sin bloquear la API HTTP del backend principal

const { Kafka }  = require('kafkajs');
const { Pool }   = require('pg');
const redis      = require('redis');

const kafka = new Kafka({
  clientId: 'geodash-worker',
  brokers: (process.env.KAFKA_BROKERS || 'kafka:9092').split(','),
});

const consumer = kafka.consumer({
  groupId: process.env.KAFKA_GROUP_ID || 'geodash-workers',
});

const db = new Pool({
  host:     process.env.DB_HOST,
  port:     parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME,
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const redisClient = redis.createClient({ url: process.env.REDIS_URL });

async function run() {
  await redisClient.connect();
  await consumer.connect();
  await consumer.subscribe({ topic: 'game-events', fromBeginning: false });

  console.log('[worker] Escuchando topic game-events...');

  await consumer.run({
    eachMessage: async ({ message }) => {
      let event;
      try {
        event = JSON.parse(message.value.toString());
      } catch {
        console.error('[worker] Mensaje inválido:', message.value.toString());
        return;
      }

      console.log('[worker] Evento recibido:', event.type, event.username);

      if (event.type === 'score') {
        // Actualizar ranking en Redis si el score es mejor
        const current = await redisClient.zScore('leaderboard', event.username);
        if (current === null || event.score > parseFloat(current)) {
          await redisClient.zAdd('leaderboard', [{ score: event.score, value: event.username }]);
          console.log(`[worker] Ranking actualizado: ${event.username} → ${event.score}`);
        }
        // Guardar historial en PostgreSQL
        await db.query(
          'INSERT INTO scores (user_id, level, score, percent) VALUES ($1, $2, $3, $4)',
          [event.userId, event.level, event.score, event.percent]
        );
      }

      if (event.type === 'purchase') {
        await db.query(
          'INSERT INTO purchases (user_id, skin_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [event.userId, event.skinId]
        );
      }
    },
  });
}

run().catch(err => {
  console.error('[worker] Error fatal:', err);
  process.exit(1);
});