FROM node:22.22-alpine3.22 AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

RUN npm run build && npm prune --omit=dev

FROM node:22.22-alpine3.22

WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY THIRD-PARTY-NOTICES.md ./THIRD-PARTY-NOTICES.md

# The router reads and writes .oauth-tokens.json and .router-mappings.json
# relative to the working directory, so keep it on the persistent volume.
WORKDIR /data

# Re-runs the OAuth flow in place, overwriting /data/.oauth-tokens.json without
# a restart: docker compose exec -it main reauth
RUN printf '#!/bin/sh\nexec node /app/dist/reauth.js\n' > /usr/local/bin/reauth \
    && chmod +x /usr/local/bin/reauth

EXPOSE 3000

CMD ["node", "/app/dist/router/server.js", "--disable-bearer-passthrough"]
