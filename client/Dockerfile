# Frontend: многоэтапная сборка
# Этап 1: сборка React-приложения (Vite)
FROM node:22-alpine AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci

COPY . .
# В браузере API доступен через тот же nginx по относительному адресу /api
ARG VITE_API_URL=/api/v1
ENV VITE_API_URL=$VITE_API_URL
# демо-учетные записи на странице входа: по умолчанию выключены (публичная сборка), docker-compose.yml включает их
ARG VITE_SHOW_DEMO_ACCOUNTS=false
ENV VITE_SHOW_DEMO_ACCOUNTS=$VITE_SHOW_DEMO_ACCOUNTS
# домен сайта в Plausible (docs/analytics.md): пусто – скрипт аналитики в сборку не попадает.
# Railway передает переменные сервиса в сборку только как объявленные ARG
ARG VITE_PLAUSIBLE_DOMAIN=
ENV VITE_PLAUSIBLE_DOMAIN=$VITE_PLAUSIBLE_DOMAIN
RUN npm run build

# Этап 2: только собранная статика и nginx, без Node.js и node_modules
FROM nginx:1.27-alpine
# Шаблон конфигурации: при запуске образ подставляет переменные (envsubst) – nginx/default.conf.template.
# BACKEND_UPSTREAM по умолчанию – сервис backend из docker-compose.yml; на Railway задается переменной сервиса web.
# NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 – образ берет DNS-серверы из /etc/resolv.conf в NGINX_LOCAL_RESOLVERS
# PORT – порт nginx: 80 в Compose, на Railway платформа задает свой и направляет на него публичный домен
ENV BACKEND_UPSTREAM=backend:5000     NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1     PORT=80
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:${PORT}/nginx-health || exit 1

CMD ["nginx", "-g", "daemon off;"]
