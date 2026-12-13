# Web app (React + Vite) served by nginx (YAW-17). Build from the repository root. One image for every environment: the
# public URLs, realm and client come from the environment of the container (web/docker/40-yawar-config.sh).
#   docker build -f web/Dockerfile -t yawar/web:local .
FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY web/package.json web/
COPY desktop/package.json desktop/
COPY mobile/package.json mobile/
RUN npm ci --workspace @yawar/web --workspace @yawar/shared --include-workspace-root
COPY shared shared
COPY web web
COPY scripts/precompress.mjs scripts/
RUN npm run build --workspace @yawar/web && node scripts/precompress.mjs web/dist

FROM nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6
# Security fixes published after the pinned base image (Trivy gate, V-03).
USER root
RUN apk upgrade --no-cache
USER 101
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY web/docker/yawar-security-headers.inc /etc/nginx/yawar-security-headers.inc
COPY --from=build /src/web/dist /usr/share/nginx/html
COPY --chmod=0755 web/docker/40-yawar-config.sh /docker-entrypoint.d/
EXPOSE 8080
