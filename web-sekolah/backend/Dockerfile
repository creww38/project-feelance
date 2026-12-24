# syntax=docker/dockerfile:1

# ---- Build stage ----
# Node 20 matches @types/node ^20 in package.json (engines: >=18.x).
FROM node:20-alpine AS build
WORKDIR /app

# Install dependencies first so this layer is cached until the lockfile changes.
COPY package.json package-lock.json ./
RUN npm ci

# Compile TypeScript (tsconfig outDir: dist, rootDir: src).
COPY tsconfig.json ./
COPY src ./src
RUN npm run build \
  && npm prune --omit=dev

# ---- Runtime stage ----
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./

# Run as the unprivileged user bundled with the Node image.
USER node

# src/index.ts listens on PORT (default 5000) outside Vercel/production-serverless.
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-5000}/health" >/dev/null 2>&1 || exit 1

CMD ["node", "dist/index.js"]
