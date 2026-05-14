# backend/Dockerfile
# Imagen para PRODUCCIÓN y STAGING
# Objetivo: imagen pequeña, sin devDependencies, sin código fuente innecesario

# ── Etapa 1: instalar dependencias ──────────────────────────────────────────
FROM node:20-alpine AS deps
WORKDIR /app
# Copiar solo los manifiestos primero → Docker reutiliza esta capa si no cambian
COPY package.json package-lock.json* ./
# --omit=dev excluye nodemon y otras devDependencies
RUN npm ci --omit=dev

# ── Etapa 2: imagen final ────────────────────────────────────────────────────
FROM node:20-alpine
WORKDIR /app

# Copiar dependencias ya instaladas desde la etapa anterior
COPY --from=deps /app/node_modules ./node_modules

# Copiar solo el código fuente
COPY package.json ./
COPY src/          ./src/

# Puerto que usa Express
EXPOSE 3000

# Usuario sin privilegios (buena práctica de seguridad)
USER node

CMD ["node", "src/index.js"]