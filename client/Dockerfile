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
RUN npm run build

# Этап 2: только собранная статика и nginx, без Node.js и node_modules
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1/nginx-health || exit 1

CMD ["nginx", "-g", "daemon off;"]
