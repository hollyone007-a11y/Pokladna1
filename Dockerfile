# =============================================================================
# Dockerfile — Multi-stage production build
# Stages: base → deps → builder → runner (Next.js app)
#                                → bot-runner (Telegram bot worker)
#                                → dev (hot-reload dev server)
# =============================================================================

# -----------------------------------------------------------------------------
# Stage 1: base — OS deps + non-root user
# -----------------------------------------------------------------------------
FROM node:22-slim AS base

RUN apt-get update -y \
    && apt-get install -y --no-install-recommends \
       openssl \
       ca-certificates \
       dumb-init \
       wget \
    && rm -rf /var/lib/apt/lists/*

# Non-root user for all runtime stages
RUN groupadd -r app --gid=1001 && useradd -r -g app --uid=1001 app

WORKDIR /app

# -----------------------------------------------------------------------------
# Stage 2: deps — install all dependencies (cache layer)
# -----------------------------------------------------------------------------
FROM base AS deps

COPY package.json package-lock.json* ./

# Install prod + dev deps (dev needed for tsx / prisma generate in builder)
RUN npm ci --frozen-lockfile

# -----------------------------------------------------------------------------
# Stage 3: builder — generate Prisma client + build Next.js
# -----------------------------------------------------------------------------
FROM base AS builder

ARG NODE_ENV=production
ENV NODE_ENV=${NODE_ENV}
ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Generate Prisma client (must run before build)
RUN npx prisma generate

# Build Next.js (output: standalone for minimal image size)
RUN npm run build

# -----------------------------------------------------------------------------
# Stage 4: runner — production Next.js app
# -----------------------------------------------------------------------------
FROM base AS runner

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000

# Only copy what's needed for runtime
COPY --from=builder --chown=app:app /app/public           ./public
COPY --from=builder --chown=app:app /app/.next            ./.next
COPY --from=builder --chown=app:app /app/node_modules     ./node_modules
COPY --from=builder --chown=app:app /app/package.json     ./package.json
COPY --from=builder --chown=app:app /app/next.config.ts   ./next.config.ts
COPY --from=builder --chown=app:app /app/tsconfig.json    ./tsconfig.json
COPY --from=builder --chown=app:app /app/prisma           ./prisma
COPY --from=builder --chown=app:app /app/src              ./src

USER app
EXPOSE 3000

# dumb-init handles PID 1 signal forwarding (graceful shutdown)
ENTRYPOINT ["dumb-init", "--"]
CMD ["npm", "run", "docker:start"]

# -----------------------------------------------------------------------------
# Stage 5: bot-runner — Telegram bot / BullMQ worker process
# -----------------------------------------------------------------------------
FROM base AS bot-runner

ENV NODE_ENV=production

COPY --from=builder --chown=app:app /app/node_modules ./node_modules
COPY --from=builder --chown=app:app /app/package.json ./package.json
COPY --from=builder --chown=app:app /app/tsconfig.json ./tsconfig.json
COPY --from=builder --chown=app:app /app/prisma      ./prisma
COPY --from=builder --chown=app:app /app/src         ./src

USER app
EXPOSE 3001

ENTRYPOINT ["dumb-init", "--"]
CMD ["npm", "run", "bot"]

# -----------------------------------------------------------------------------
# Stage 6: dev — hot-reload development (not for production)
# -----------------------------------------------------------------------------
FROM base AS dev

ENV NODE_ENV=development

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN npx prisma generate

USER app
EXPOSE 3000

ENTRYPOINT ["dumb-init", "--"]
CMD ["npm", "run", "dev"]
