# syntax=docker/dockerfile:1
# Imagem de worker (Node 22, multi-stage, usuario nao-root). Contexto de build: a propria pasta worker/.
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
USER 1000:1000
# /healthz (vivo) e /readyz (ultimo ReceiveMessage ok) so existem com HEALTH_PORT > 0.
ENV HEALTH_PORT=8081 HEALTH_HOST=0.0.0.0
EXPOSE 8081
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=4 \
  CMD ["wget", "-qO-", "http://127.0.0.1:8081/readyz"]
# SIGTERM chega direto ao node (sem shell): o worker termina a mensagem em curso antes de sair.
CMD ["node", "dist/index.js"]
