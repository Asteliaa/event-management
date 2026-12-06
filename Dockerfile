# Backend: Node.js/Express + Socket.IO
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

# Сначала только package*.json: слой с зависимостями пересобирается,
# только когда они меняются, а не при каждой правке кода
COPY package*.json ./
# --ignore-scripts: скрипт prepare (хуки git) в образе не нужен, а scripts/ на этом слое еще не скопирована
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY . .

# Приложение работает не от root
USER node

EXPOSE 5000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
    CMD wget -qO- http://127.0.0.1:${PORT:-5000}/health || exit 1

CMD ["node", "server.js"]
