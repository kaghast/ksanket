# Coolify-ready production multi-stage Dockerfile for AnketMetrik
# Uses node:22-slim (glibc) so Vite 8 (Rolldown), Tailwind CSS v4 (Oxide), and LightningCSS native binaries work reliably.
FROM node:22-slim AS builder

WORKDIR /app
ENV NODE_ENV=development

COPY package.json ./
RUN npm install --include=dev --no-audit --no-fund --legacy-peer-deps

COPY . .
RUN npm run build && ./node_modules/.bin/esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist/server.mjs

FROM node:22-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund --legacy-peer-deps && npm cache clean --force

COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/data && chown -R node:node /app
USER node

VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.mjs"]
