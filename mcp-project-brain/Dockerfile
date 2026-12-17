# syntax=docker/dockerfile:1
# Imagem de mcp-project-brain (Node 22, multi-stage, usuario nao-root). Contexto de build: a propria pasta mcp-project-brain/.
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
# Servidor MCP via stdio: nao ha porta nem endpoint para checar. O cliente (Claude Code) o inicia sob demanda.
HEALTHCHECK NONE
ENTRYPOINT ["node", "dist/index.js"]
