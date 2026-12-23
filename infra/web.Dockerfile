# Production web build served by Nginx, which also load-balances the API/sync servers.
# Used by docker-compose.multi.yml. Build from the repository root.
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @conote/web...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @conote/web exec vite build

FROM nginx:1.27-alpine
COPY infra/nginx.conf /etc/nginx/conf.d/default.conf
COPY infra/conote-locations.inc /etc/nginx/conf.d/conote-locations.inc
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080 8081 8082
