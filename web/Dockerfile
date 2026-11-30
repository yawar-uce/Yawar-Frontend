# Web app (React + Vite) served by nginx (YAW-17). Build from the repository root; the VITE_* values are public and
# fixed at build time (web/.env.example). All are required, so an image never points to localhost by mistake.
#   docker build -f web/Dockerfile --build-arg VITE_API_URL=https://<host> ... -t yawar/web:local .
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
ARG VITE_API_URL
ARG VITE_KEYCLOAK_URL
ARG VITE_KEYCLOAK_REALM
ARG VITE_KEYCLOAK_CLIENT_ID=yawar-web
RUN : "${VITE_API_URL:?}" "${VITE_KEYCLOAK_URL:?}" "${VITE_KEYCLOAK_REALM:?}" && npm run build --workspace @yawar/web

FROM nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6
# Security fixes published after the pinned base image (Trivy gate, V-03).
USER root
RUN apk upgrade --no-cache
USER 101
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/web/dist /usr/share/nginx/html
EXPOSE 8080
