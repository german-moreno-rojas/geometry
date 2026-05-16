// backend/src/index.js

const express  = require('express');
const cors     = require('cors');
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const { Pool } = require('pg');
const redis    = require('redis');
const { S3Client, PutObjectCommand, CreateBucketCommand, HeadBucketCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const promClient = require('prom-client');

// ─── Métricas Prometheus ───────────────────────────────────────────────────
const register = new promClient.Registry();
promClient.collectDefaultMetrics({ register });

const httpRequestsTotal = new promClient.Counter({
  name: 'http_requests_total',
  help: 'Total de peticiones HTTP',
  labelNames: ['method', 'route', 'status'],
  registers: [register]
});

const httpRequestDuration = new promClient.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duración de peticiones HTTP en segundos',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 2, 5],
  registers: [register]
});

const leaderboardPlayers = new promClient.Gauge({
  name: 'geodash_leaderboard_total_players',
  help: 'Número de jugadores en el ranking',
  registers: [register]
});

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '5mb' }));  // permitir base64 de imágenes

// ─── Middleware de métricas HTTP ──────────────────────────────────────────
app.use(function(req, res, next) {
  const end   = httpRequestDuration.startTimer();
  const route = req.path;
  res.on('finish', function() {
    httpRequestsTotal.inc({ method: req.method, route, status: res.statusCode });
    end({ method: req.method, route, status: res.statusCode });
  });
  next();
});

// ─── PostgreSQL ────────────────────────────────────────────────────────────
const db = new Pool({
  host:     process.env.DB_HOST     || 'geodash_db_dev',
  port:     parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME     || 'geodash',
  user:     process.env.DB_USER     || 'geodash_user',
  password: process.env.DB_PASSWORD || 'geodash_pass',
});

// ─── Redis ─────────────────────────────────────────────────────────────────
const redisClient = redis.createClient({
  url: process.env.REDIS_URL || 'redis://geodash_redis_dev:6379'
});
redisClient.connect().catch(console.error);

// ─── RustFS (S3 compatible) ────────────────────────────────────────────────
const s3 = new S3Client({
  endpoint:        process.env.RUSTFS_ENDPOINT   || 'http://geodash_rustfs_dev:9000',
  region:          'us-east-1',
  credentials: {
    accessKeyId:     process.env.RUSTFS_ACCESS_KEY || 'admin',
    secretAccessKey: process.env.RUSTFS_SECRET_KEY || 'password123',
  },
  forcePathStyle: true,  // necesario para RustFS/MinIO
});

const BUCKET = process.env.RUSTFS_BUCKET || 'geodash-assets';

// Crear el bucket si no existe al arrancar
async function ensureBucket() {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: BUCKET }));
    console.log('[rustfs] Bucket', BUCKET, 'ya existe');
  } catch {
    try {
      await s3.send(new CreateBucketCommand({ Bucket: BUCKET }));
      console.log('[rustfs] Bucket', BUCKET, 'creado');
    } catch (err) {
      console.error('[rustfs] Error creando bucket:', err.message);
    }
  }
}
ensureBucket();

// ─── Middleware JWT ────────────────────────────────────────────────────────
function authMiddleware(req, res, next) {
  const header = req.headers['authorization'];
  if (!header) return res.status(401).json({ error: 'Token requerido' });
  const token = header.split(' ')[1];
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET || 'dev_secret');
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido' });
  }
}

// ─── Recalcular score del ranking ─────────────────────────────────────────
async function recalcRankingScore(userId, username) {
  const result = await db.query(
    `SELECT SUM(best_score) AS total
     FROM (
       SELECT MAX(score) AS best_score
       FROM scores
       WHERE user_id = $1
       GROUP BY level
     ) t`,
    [userId]
  );
  const total = parseInt(result.rows[0]?.total || 0);
  if (total > 0) {
    await redisClient.zAdd('leaderboard', [{ score: total, value: username }]);
  }
  return total;
}

// ─── Health check ──────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

// ─── Métricas Prometheus ───────────────────────────────────────────────────
app.get('/metrics', async (req, res) => {
  try {
    // Actualizar gauge de jugadores en el ranking
    const count = await redisClient.zCard('leaderboard');
    leaderboardPlayers.set(count);
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (err) {
    res.status(500).end(err.message);
  }
});

// ─── AUTH: Registro ────────────────────────────────────────────────────────
app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: 'Usuario y contraseña requeridos' });
  try {
    const hash   = await bcrypt.hash(password, 10);
    const result = await db.query(
      'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username',
      [username, hash]
    );
    const user = result.rows[0];

    await db.query(
      'INSERT INTO purchases (user_id, skin_id) VALUES ($1, 1) ON CONFLICT DO NOTHING',
      [user.id]
    );
    await db.query(
      'INSERT INTO user_active_skin (user_id, skin_id) VALUES ($1, 1) ON CONFLICT (user_id) DO NOTHING',
      [user.id]
    );

    const token = jwt.sign(
      { id: user.id, username: user.username },
      process.env.JWT_SECRET || 'dev_secret',
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );
    res.status(201).json({ token, username: user.username });
  } catch (err) {
    if (err.code === '23505')
      return res.status(409).json({ error: 'El usuario ya existe' });
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── AUTH: Login ───────────────────────────────────────────────────────────
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const result = await db.query('SELECT * FROM users WHERE username = $1', [username]);
    const user   = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    const token = jwt.sign(
      { id: user.id, username: user.username },
      process.env.JWT_SECRET || 'dev_secret',
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );
    res.json({ token, username: user.username });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── SCORES: Guardar puntuación ────────────────────────────────────────────
app.post('/api/scores', authMiddleware, async (req, res) => {
  const { level, score, percent, coins } = req.body;
  const { id: userId, username } = req.user;
  try {
    await db.query(
      'INSERT INTO scores (user_id, level, score, percent) VALUES ($1, $2, $3, $4)',
      [userId, level, score, percent]
    );

    const coinsEarned = parseInt(coins) || 0;
    if (coinsEarned > 0) {
      await db.query(
        'UPDATE users SET coins = coins + $1 WHERE id = $2',
        [coinsEarned, userId]
      );
    }
    console.log('[scores]', username, 'nivel:', level, 'pct:', percent, 'score:', score, 'coins:', coinsEarned);

    const rankTotal = await recalcRankingScore(userId, username);
    console.log('[ranking]', username, 'total acumulado:', rankTotal);

    res.json({ ok: true, coinsEarned });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── PROGRESS: Mejor progreso por nivel ───────────────────────────────────
app.get('/api/progress', authMiddleware, async (req, res) => {
  const { id: userId } = req.user;
  try {
    const result = await db.query(
      `SELECT
         level,
         MAX(percent) AS best_percent,
         MAX(score)   AS best_score,
         MAX(score - percent * 100) / 50 AS best_coins
       FROM scores
       WHERE user_id = $1
       GROUP BY level
       ORDER BY level`,
      [userId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── RANKING: Top 10 ───────────────────────────────────────────────────────
app.get('/api/ranking', async (req, res) => {
  try {
    const top = await redisClient.zRangeWithScores('leaderboard', 0, 9, { REV: true });
    const ranking = top.map((entry, i) => ({
      position: i + 1,
      username: entry.value,
      score:    Math.round(entry.score),
    }));
    res.json(ranking);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── RANKING: Posición propia ──────────────────────────────────────────────
app.get('/api/ranking/my-position', authMiddleware, async (req, res) => {
  const { username } = req.user;
  try {
    const rank  = await redisClient.zRevRank('leaderboard', username);
    const score = await redisClient.zScore('leaderboard', username);
    if (rank === null) return res.json({ position: null, score: null });
    res.json({ position: rank + 1, score: parseFloat(score) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── USER: Monedas ─────────────────────────────────────────────────────────
app.get('/api/user/coins', authMiddleware, async (req, res) => {
  const { id: userId } = req.user;
  try {
    const result = await db.query('SELECT coins FROM users WHERE id = $1', [userId]);
    res.json({ coins: result.rows[0]?.coins || 0 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── SHOP: Listar skins ───────────────────────────────────────────────────
// Devuelve:
//   - Todas las skins predefinidas (image_url IS NULL) para todos los usuarios
//   - Las skins custom (pixel art) SOLO del usuario logueado
// Así las skins personalizadas de un usuario no aparecen en la tienda de otros
app.get('/api/shop/skins', authMiddleware, async (req, res) => {
  const { id: userId } = req.user;
  try {
    const result = await db.query(
      `SELECT s.*,
        CASE WHEN p.user_id IS NOT NULL OR s.is_default THEN true ELSE false END AS owned
       FROM skins s
       LEFT JOIN purchases p ON p.skin_id = s.id AND p.user_id = $1
       WHERE
         s.image_url IS NULL          -- skins predefinidas (visibles para todos)
         OR p.user_id = $1            -- skins custom que YO compré/creé
       ORDER BY s.price ASC, s.created_at ASC`,
      [userId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── SHOP: Mis skins ───────────────────────────────────────────────────────
app.get('/api/shop/my-skins', authMiddleware, async (req, res) => {
  const { id: userId } = req.user;
  try {
    const result = await db.query(
      `SELECT s.* FROM skins s
       JOIN purchases p ON p.skin_id = s.id
       WHERE p.user_id = $1
       ORDER BY p.bought_at ASC`,
      [userId]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── SHOP: Comprar skin ────────────────────────────────────────────────────
app.post('/api/shop/purchase', authMiddleware, async (req, res) => {
  const { skinId } = req.body;
  const { id: userId } = req.user;
  try {
    const skinResult = await db.query('SELECT price FROM skins WHERE id = $1', [skinId]);
    if (!skinResult.rows.length)
      return res.status(404).json({ error: 'Skin no encontrada' });

    const price      = skinResult.rows[0].price;
    const userResult = await db.query('SELECT coins FROM users WHERE id = $1', [userId]);
    const coins      = userResult.rows[0]?.coins || 0;

    if (coins < price)
      return res.status(400).json({ error: 'Monedas insuficientes' });

    const existing = await db.query(
      'SELECT id FROM purchases WHERE user_id=$1 AND skin_id=$2',
      [userId, skinId]
    );
    if (existing.rows.length > 0)
      return res.status(409).json({ error: 'Ya tienes esta skin' });

    await db.query('UPDATE users SET coins = coins - $1 WHERE id = $2', [price, userId]);
    await db.query('INSERT INTO purchases (user_id, skin_id) VALUES ($1, $2)', [userId, skinId]);

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── SHOP: Equipar skin ───────────────────────────────────────────────────
app.put('/api/shop/equip-skin', authMiddleware, async (req, res) => {
  const { skinId } = req.body;
  const { id: userId } = req.user;
  try {
    const owns = await db.query(
      'SELECT id FROM purchases WHERE user_id=$1 AND skin_id=$2',
      [userId, skinId]
    );
    const isDefault = await db.query(
      'SELECT id FROM skins WHERE id=$1 AND is_default=true',
      [skinId]
    );
    if (!owns.rows.length && !isDefault.rows.length)
      return res.status(403).json({ error: 'No tienes esta skin' });

    await db.query(
      `INSERT INTO user_active_skin (user_id, skin_id, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET skin_id=$2, updated_at=NOW()`,
      [userId, skinId]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── SHOP: Skin activa ────────────────────────────────────────────────────
app.get('/api/shop/active-skin', authMiddleware, async (req, res) => {
  const { id: userId } = req.user;
  try {
    const result = await db.query(
      `SELECT s.* FROM skins s
       JOIN user_active_skin u ON u.skin_id = s.id
       WHERE u.user_id = $1`,
      [userId]
    );
    if (!result.rows.length) {
      const def = await db.query('SELECT * FROM skins WHERE is_default=true LIMIT 1');
      return res.json(def.rows[0] || null);
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── SHOP: Crear skin custom (pixel art → RustFS) ─────────────────────────
// Recibe: name (string), imageData (base64 PNG sin prefijo)
// Costo: 1000 monedas
// Flujo: verifica monedas → sube PNG a RustFS → inserta en skins → inserta en purchases
app.post('/api/shop/create-skin', authMiddleware, async (req, res) => {
  const { name, imageData } = req.body;
  const { id: userId, username } = req.user;

  if (!name || !imageData)
    return res.status(400).json({ error: 'Nombre e imagen requeridos' });

  if (name.length > 30)
    return res.status(400).json({ error: 'Nombre demasiado largo (máx 30 caracteres)' });

  const SKIN_COST = 1000;

  try {
    // 1. Verificar monedas
    const userResult = await db.query('SELECT coins FROM users WHERE id = $1', [userId]);
    const coins      = userResult.rows[0]?.coins || 0;

    if (coins < SKIN_COST)
      return res.status(400).json({ error: `Necesitas ${SKIN_COST} monedas. Tienes ${coins}.` });

    // 2. Verificar que no exista otra skin con el mismo nombre para este usuario
    const dupCheck = await db.query(
      `SELECT s.id FROM skins s
       JOIN purchases p ON p.skin_id = s.id
       WHERE p.user_id = $1 AND s.name = $2`,
      [userId, name]
    );
    if (dupCheck.rows.length > 0)
      return res.status(409).json({ error: 'Ya tienes una skin con ese nombre' });

    // 3. Subir PNG a RustFS
    const imageBuffer = Buffer.from(imageData, 'base64');
    const fileKey     = `skins/${username}/${Date.now()}_${name.replace(/\s+/g, '_')}.png`;

    await s3.send(new PutObjectCommand({
      Bucket:      BUCKET,
      Key:         fileKey,
      Body:        imageBuffer,
      ContentType: 'image/png',
    }));

    // URL pública via backend proxy — /skin-image/* sirve desde RustFS internamente
    const imageUrl = `/skin-image/${fileKey}`;
    console.log('[create-skin]', username, 'subió skin a RustFS:', fileKey);

    // 4. Insertar skin en la tabla skins
    const skinInsert = await db.query(
      `INSERT INTO skins (name, description, price, image_url, is_default)
       VALUES ($1, $2, 0, $3, false)
       RETURNING id`,
      [name, 'Skin personalizada de ' + username, imageUrl]
    );
    const newSkinId = skinInsert.rows[0].id;

    // 5. Asignar skin al usuario en purchases
    await db.query(
      'INSERT INTO purchases (user_id, skin_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [userId, newSkinId]
    );

    // 6. Descontar monedas
    await db.query(
      'UPDATE users SET coins = coins - $1 WHERE id = $2',
      [SKIN_COST, userId]
    );

    console.log('[create-skin]', username, 'creó skin:', name, '| skin_id:', newSkinId, '| monedas restantes:', coins - SKIN_COST);

    res.status(201).json({ ok: true, skinId: newSkinId, imageUrl });

  } catch (err) {
    console.error('[create-skin] Error:', err.message);
    res.status(500).json({ error: 'Error al crear la skin: ' + err.message });
  }
});

// ─── SKIN IMAGE: Proxy de imágenes desde RustFS ───────────────────────────
// El browser pide /skin-image/skins/usuario/archivo.png
// El backend lo descarga de RustFS y lo devuelve como imagen
app.get('/skin-image/*', async (req, res) => {
  const fileKey = req.params[0];  // ej: skins/german/123_mi_skin.png
  try {
    const command  = new GetObjectCommand({ Bucket: BUCKET, Key: fileKey });
    const response = await s3.send(command);

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');  // cache 1 día

    // Convertir el stream de S3 a buffer y enviarlo
    const chunks = [];
    for await (const chunk of response.Body) {
      chunks.push(chunk);
    }
    res.end(Buffer.concat(chunks));

  } catch (err) {
    console.error('[skin-image] Error sirviendo', fileKey, ':', err.message);
    res.status(404).json({ error: 'Imagen no encontrada' });
  }
});

// ─── Arrancar ──────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`[backend] Servidor corriendo en puerto ${PORT}`);
});