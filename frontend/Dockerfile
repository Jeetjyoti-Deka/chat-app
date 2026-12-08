# syntax=docker/dockerfile:1

# Next.js in standalone mode (docs/phase-5a-deploy-design.md).
#   docker build --build-arg NEXT_PUBLIC_API_URL=https://api.<domain> .
#
# Unlike the backend, this builds on the target architecture: some dependencies
# (Next's SWC, Tailwind's oxide, lightningcss) ship per-platform binaries, and the
# standalone output copies what was installed. Cross-arch builds use emulation.

# ---- deps: install from the lockfile only ----
FROM node:24-alpine AS deps
WORKDIR /app
RUN npm install -g pnpm@11.1.1
# Only the manifests: this layer is reused until the dependencies change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# ---- build ----
FROM deps AS build
COPY . .
# NEXT_PUBLIC_* values are inlined into the JavaScript bundle at build time,
# not read at runtime. A different API URL means a different image.
ARG NEXT_PUBLIC_API_URL
RUN test -n "$NEXT_PUBLIC_API_URL" || (echo "build arg NEXT_PUBLIC_API_URL is required" >&2; exit 1)
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

# ---- runner: node plus the standalone output, no pnpm, no source ----
FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
# standalone/ holds server.js and the traced node_modules. Static assets and
# public/ are not included by Next; they are copied next to it.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# The node image ships an unprivileged "node" user.
USER node
EXPOSE 3000
CMD ["node", "server.js"]
