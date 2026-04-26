# ============================================================
# FIELDMATE BETA 1 — Production Dockerfile
# Multi-stage build: compile TS → slim production image
# ============================================================

# ------ STAGE 1: Builder ------
FROM node:20-alpine AS builder

WORKDIR /app

# Install dependencies first (cached layer)
COPY package.json package-lock.json* ./
RUN npm ci --ignore-scripts

# Copy Prisma schema and generate client
COPY prisma ./prisma
RUN npx prisma generate

# Copy source and compile TypeScript
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc --build

# ------ STAGE 2: Production ------
FROM node:20-alpine AS production

# Security: run as non-root
RUN addgroup -g 1001 -S fieldmate && \
    adduser -S fieldmate -u 1001

WORKDIR /app

# Runtime libs for Prisma engine + build tools for native modules (bcrypt)
COPY package.json package-lock.json* ./
RUN apk add --no-cache openssl libstdc++ && \
    apk add --no-cache --virtual .build-deps python3 make g++ && \
    npm ci --omit=dev && \
    apk del .build-deps && \
    npm cache clean --force

# Copy Prisma schema + generated client from builder
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client

# Copy compiled JavaScript from builder
COPY --from=builder /app/dist ./dist

# Metadata
LABEL maintainer="fieldmate-dev"
LABEL version="1.0.0"
LABEL description="Fieldmate Beta 1 — Multi-tenant SaaS API"

# Environment defaults
ENV NODE_ENV=production
ENV PORT=4100

# Expose API port
EXPOSE 4100

# Health check — port must match PORT env var and docker-compose.yml PORT: 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:4100/api/v1/health || exit 1

# Switch to non-root user
USER fieldmate

# Start the server
CMD ["node", "dist/index.js"]
