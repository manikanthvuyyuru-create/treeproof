# Root Dockerfile for Google Cloud Run (`gcloud run deploy --source .`) and root-context `docker build .`.
# Build context is the repository root (mirrors backend/Dockerfile so both layouts are identical).
# Container layout mirrors the repository layout so relative paths
# (../../frontend in app.js, ../database/* in server.js) resolve unchanged.

FROM node:20-bookworm-slim AS deps
WORKDIR /app/backend
# Build tools are only needed if bcrypt cannot use a prebuilt binary for this Node ABI
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:20-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app/backend

# Copy production dependencies and backend source (owned by non-root 'node' user)
COPY --from=deps --chown=node:node /app/backend/node_modules ./node_modules
COPY --chown=node:node backend/package.json backend/package-lock.json ./
COPY --chown=node:node backend/src ./src
COPY --chown=node:node backend/database ./database
COPY --chown=node:node frontend /app/frontend

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/v1/health').then(r => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"

CMD ["node", "src/server.js"]
