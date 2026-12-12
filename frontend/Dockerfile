# syntax=docker/dockerfile:1

# --- dev: Vite dev server with live reload (used by docker-compose.yml) ---
FROM docker.io/library/node:24-alpine AS dev
RUN apk upgrade --no-cache
WORKDIR /app
RUN chown node:node /app
USER node
COPY --chown=node:node package*.json ./
RUN npm ci
COPY --chown=node:node . .
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host"]

# --- build: static production bundle ---
FROM docker.io/library/node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# --- production (default): unprivileged nginx serving the bundle ---
FROM docker.io/nginxinc/nginx-unprivileged:1.31-alpine
USER root
RUN apk upgrade --no-cache
USER 101
# The app lives under /wenfree/ (vite.config.ts `base`).
COPY --from=build /app/dist /usr/share/nginx/html/wenfree
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --chmod=755 nginx/15-real-ip.sh /docker-entrypoint.d/15-real-ip.sh
# Where /wenfree/api is proxied to (the backend's base URL, no trailing slash).
ENV WENFREE_API_UPSTREAM=http://backend:8000
# Addresses of the proxies in front of nginx whose X-Forwarded-For is trusted
# (e.g. your ingress controller's or the cluster's pod CIDR). Empty: none.
ENV TRUSTED_PROXY_CIDRS=""
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
