# ============================================================
# FIELDMATE BETA — Web (Next.js 16) Dockerfile
# ============================================================

FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci

FROM node:20-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Defaults here are the production URLs; docker-compose.yml passes them as
# build-args too, but having defaults prevents empty-string bake-in if the
# build is ever invoked without --build-arg (empty string != unset in Next.js).
ARG NEXT_PUBLIC_API_URL=https://fieldmate.bluestudiolab.com/api/v1
ARG NEXT_PUBLIC_WS_URL=wss://fieldmate.bluestudiolab.com
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_WS_URL=$NEXT_PUBLIC_WS_URL
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json

USER nextjs
EXPOSE 3000
CMD ["npm", "run", "start"]
