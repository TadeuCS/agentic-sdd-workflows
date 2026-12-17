# syntax=docker/dockerfile:1
# Imagem de orchestrator (Node 22, multi-stage, usuario nao-root). Contexto de build: a propria pasta orchestrator/.
FROM node:22.22.2-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:22.22.2-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:22.22.2-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
RUN mkdir -p /data/artifacts && chown -R node:node /data
USER 1000:1000
ENV HOST=0.0.0.0 PORT=8080 DATA_DIR=/data ARTIFACTS_DIR=/data/artifacts
EXPOSE 8080
# wget (busybox) vem na imagem alpine; nao ha cliente HTTP adicional.
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
  CMD ["wget", "-qO-", "http://127.0.0.1:8080/healthz"]
CMD ["node", "dist/index.js"]
