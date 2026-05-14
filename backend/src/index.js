// backend/src/index.js

const express    = require('express');
const cors       = require('cors');
const bcrypt     = require('bcryptjs');
const jwt        = require('jsonwebtoken');
const { Pool }   = require('pg');
const redis      = require('redis');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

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

// ─── Función: recalcular score total del ranking ───────────────────────────
// El score del ranking es la SUMA de los mejores scores de cada nivel.
// Así completar el nivel 2 SÍ sube el ranking aunque el nivel 1 ya estuviera.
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

// ─── AUTH: Registro ────────────────────────────────────────────────────────
app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: 'Usuario y contraseña requeridos' });
  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await db.query(
      'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username',
      [username, hash]
    );
    const user = result.rows[0];

    // Skin por defecto al registrarse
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
    const user = result.rows[0];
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
// Se llama cada vez que el jugador muere O completa un nivel.
// Recibe: level (1-5), score, percent, coins (monedas recogidas en esa partida)
app.post('/api/scores', authMiddleware, async (req, res) => {
  const { level, score, percent, coins } = req.body;
  const { id: userId, username } = req.user;

  try {
    // 1. Insertar registro en historial
    await db.query(
      'INSERT INTO scores (user_id, level, score, percent) VALUES ($1, $2, $3, $4)',
      [userId, level, score, percent]
    );

    // 2. Acumular monedas SIEMPRE, independientemente del porcentaje
    const coinsEarned = parseInt(coins) || 0;
    if (coinsEarned > 0) {
      await db.query(
        'UPDATE users SET coins = coins + $1 WHERE id = $2',
        [coinsEarned, userId]
      );
    }
    console.log('[scores]', username, 'nivel:', level, 'pct:', percent, 'score:', score, 'coins:', coinsEarned);

    // 3. Recalcular ranking (suma de mejores scores por nivel)
    const rankTotal = await recalcRankingScore(userId, username);
    console.log('[ranking]', username, 'total acumulado:', rankTotal);

    res.json({ ok: true, coinsEarned });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// ─── PROGRESS: Mejor progreso por nivel ───────────────────────────────────
// Devuelve el mejor % y mejores monedas de cada nivel para ese usuario.
// El game.js lo usa al arrancar para mostrar el progreso en el menú.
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
      username:  entry.value,
      score:     Math.round(entry.score),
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

// ─── SHOP: Listar skins ────────────────────────────────────────────────────
app.get('/api/shop/skins', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM skins ORDER BY price ASC');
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
       WHERE p.user_id = $1`,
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

    const price = skinResult.rows[0].price;
    const userResult = await db.query('SELECT coins FROM users WHERE id = $1', [userId]);
    const coins = userResult.rows[0]?.coins || 0;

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
    // Verificar que el usuario tiene esa skin
    const owns = await db.query(
      'SELECT id FROM purchases WHERE user_id=$1 AND skin_id=$2',
      [userId, skinId]
    );
    // También permitir skins por defecto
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

// ─── SHOP: Skin activa del usuario ────────────────────────────────────────
app.get('/api/shop/active-skin', authMiddleware, async (req, res) => {
  const { id: userId } = req.user;
  try {
    const result = await db.query(
      `SELECT s.* FROM skins s
       JOIN user_active_skin u ON u.skin_id = s.id
       WHERE u.user_id = $1`,
      [userId]
    );
    // Si no tiene skin activa, devolver la por defecto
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

// ─── SHOP: Upload skin ─────────────────────────────────────────────────────
app.post('/api/shop/upload-skin', authMiddleware, async (req, res) => {
  res.json({ message: 'Upload de skins próximamente' });
});

// ─── Arrancar ──────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`[backend] Servidor corriendo en puerto ${PORT}`);
});
