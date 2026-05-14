-- db/init.sql
-- Se ejecuta UNA SOLA VEZ cuando se crea el volumen de PostgreSQL
-- (si ya existe el volumen con datos, este script NO se vuelve a ejecutar)

-- ─── Tabla de usuarios ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      VARCHAR(30) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  coins         INTEGER NOT NULL DEFAULT 0,    -- monedas acumuladas en el juego
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── Tabla de scores (historial de partidas) ──────────────────────────────
CREATE TABLE IF NOT EXISTS scores (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level      SMALLINT NOT NULL,               -- 1-5
  score      INTEGER NOT NULL,                -- puntuación calculada en frontend
  percent    SMALLINT NOT NULL DEFAULT 0,     -- % del nivel completado (0-100)
  played_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índice para consultar ranking por score rápido
CREATE INDEX IF NOT EXISTS idx_scores_score ON scores(score DESC);
CREATE INDEX IF NOT EXISTS idx_scores_user  ON scores(user_id);

-- ─── Tabla de skins (catálogo de la tienda) ───────────────────────────────
CREATE TABLE IF NOT EXISTS skins (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(50) NOT NULL,
  description TEXT,
  price       INTEGER NOT NULL DEFAULT 100,   -- precio en monedas del juego
  image_url   TEXT,                           -- URL en RustFS (S3)
  is_default  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── Tabla de compras ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS purchases (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skin_id    INTEGER NOT NULL REFERENCES skins(id),
  bought_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, skin_id)                    -- un usuario no puede comprar la misma skin dos veces
);

-- ─── Skin activa del usuario ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS user_active_skin (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  skin_id    INTEGER NOT NULL REFERENCES skins(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─── Datos iniciales: skins por defecto ───────────────────────────────────
INSERT INTO skins (name, description, price, is_default) VALUES
  ('Cubo Neon',    'El cubo clásico con glow neón',         0,   TRUE),
  ('Cubo Fuego',   'Animación de llamas en el cubo',        150, FALSE),
  ('Cubo Hielo',   'Partículas de hielo al aterrizar',      150, FALSE),
  ('Nave Oscura',  'Nave oscura para modo bonus',           200, FALSE),
  ('Cubo Arco',    'Degradado arcoíris',                    300, FALSE)
ON CONFLICT DO NOTHING;