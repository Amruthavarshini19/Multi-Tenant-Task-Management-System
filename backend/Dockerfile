FROM node:25-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Exact versions from the lockfile, production dependencies only
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:25-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
EXPOSE 4000
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/health/ready || exit 1
CMD ["node", "src/server.js"]
