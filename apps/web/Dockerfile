# syntax=docker/dockerfile:1
# -----------------------------------------------------------------------------
# Stage 1: Install dependencies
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

# Manifests only, so this layer is reused from the build cache until a dependency changes.
COPY --from=manifests /m/ ./
# The lockfile links two local stand-ins (vendor/*/); npm ci fails without them.
COPY vendor/ ./vendor/

# The web app's packages only: the API's (three, web-ifc, firebase-admin…) stay out.
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund --workspace=apps/web --workspace=packages/ui --workspace=packages/auth --include-workspace-root
# npm nests packages whose versions clash with the root under apps/web/node_modules; the builder needs them too.
RUN mkdir -p apps/web/node_modules

# -----------------------------------------------------------------------------
# Stage 2: Build Next.js standalone application
# -----------------------------------------------------------------------------
FROM node:22-alpine AS builder

WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY packages/ ./packages/
COPY --from=deps /app/vendor ./vendor
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/web/ ./apps/web/

# If .env.production exists or was exported by CI, copy into app directory
RUN if [ -f apps/web/.env.production ]; then cp apps/web/.env.production apps/web/.env; fi

WORKDIR /app/apps/web
RUN --mount=type=cache,target=/app/apps/web/.next/cache npm run build

# -----------------------------------------------------------------------------
# Stage 3: Production runtime image
# -----------------------------------------------------------------------------
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3041 \
    HOSTNAME=0.0.0.0

# Copy Next.js standalone bundle and public assets
COPY --from=builder --chown=node:node /app/apps/web/public ./apps/web/public
COPY --from=builder --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static

USER node

EXPOSE 3041

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3041)+'/dang-nhap',{redirect:'manual'}).then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/web/server.js"]

