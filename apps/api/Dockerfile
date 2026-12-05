# syntax=docker/dockerfile:1
# -----------------------------------------------------------------------------
# Stage 1: Install the API's dependencies only, from the manifests alone, so this layer is reused from the build cache
# until a package.json or the lockfile changes. The web app's packages (Next, React…) stay out of the API image.
# -----------------------------------------------------------------------------
# Our own packages' release numbers zeroed, so a new release alone does not invalidate the dependency install below.
FROM node:22-alpine AS manifests
WORKDIR /m
COPY package.json package-lock.json ./
COPY packages/auth/package.json ./packages/auth/
COPY packages/server-kit/package.json ./packages/server-kit/
COPY packages/ui/package.json ./packages/ui/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY scripts/strip-versions.mjs /strip-versions.mjs
RUN node /strip-versions.mjs

FROM node:22-alpine AS deps

WORKDIR /app

RUN apk add --no-cache python3 make g++

COPY --from=manifests /m/ ./
# Local stand-ins the lockfile links (see vendor/*/): npm ci needs them, and node_modules links into them at runtime.
COPY vendor/ ./vendor/

# Dev dependencies stay: the migrate job runs the prisma CLI and the load scripts run through tsx.
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund --workspace=apps/api --workspace=packages/auth --workspace=packages/server-kit --include-workspace-root
# npm nests packages whose versions clash with the root under apps/api/node_modules (fragments, web-ifc).
RUN mkdir -p apps/api/node_modules
COPY tsconfig.base.json ./

# -----------------------------------------------------------------------------
# Stage 2: Generate the Prisma client and bundle the API
# -----------------------------------------------------------------------------
FROM deps AS builder

COPY packages/ ./packages/
COPY apps/api/ ./apps/api/
COPY scripts/ ./scripts/

WORKDIR /app/apps/api
RUN npx prisma generate
RUN node ../../scripts/build-api.mjs

# -----------------------------------------------------------------------------
# Stage 3: Production runtime image. The heavy, rarely changing layers come first, so a new version only ships the
# small layers at the end and the node pulls just those.
# -----------------------------------------------------------------------------
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3040

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=deps /app/vendor ./vendor
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/tsconfig.base.json ./
COPY --from=builder /app/apps/api/package.json /app/apps/api/tsconfig.json /app/apps/api/prisma.config.ts ./apps/api/
# The migrate job runs `prisma migrate deploy` (Prisma 7 reads the database URL from prisma.config.ts)
# and then the seed, which tsx runs from source, so both need the config, scripts and src.
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/api/scripts ./apps/api/scripts
COPY --from=builder /app/apps/api/src ./apps/api/src
COPY --from=builder /app/apps/api/dist ./apps/api/dist

WORKDIR /app/apps/api

# Ensure upload directory exists
RUN mkdir -p /app/data/files && chown node:node /app/data /app/data/files

USER node

EXPOSE 3040

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3040)+'/.well-known/jwks.json').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/main.js"]
