# syntax=docker/dockerfile:1
# Samvok – single-container modular monolith (Express API + built React client + SQLite)
ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS build
# Optional About-page video (public, build-time; not a secret).
ARG VITE_YOUTUBE_VIDEO_ID=""
ENV VITE_YOUTUBE_VIDEO_ID=${VITE_YOUTUBE_VIDEO_ID}
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts vitest.config.ts ./
COPY shared ./shared
COPY server ./server
COPY client ./client
# Type-check, run the test suite and build. A failing test fails the image build.
RUN npm run typecheck && npm test && npm run build

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_PATH=/data/samvok.db \
    CLIENT_DIST_PATH=/app/dist/client
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown -R node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server/index.js"]
