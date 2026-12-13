import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Сервер API в режиме разработки (npm run dev в корне проекта слушает порт 5000)
const API_TARGET = process.env.VITE_PROXY_TARGET || 'http://localhost:5000'

export default defineConfig({
  plugins: [react()],
  server: {
    // В dev клиент обращается к относительным адресам /api и /socket.io, а Vite передает их серверу.
    // Так браузер видит один источник, и CORS на сервере ослаблять не нужно
    proxy: {
      '/api': { target: API_TARGET },
      '/socket.io': { target: API_TARGET, ws: true },
    },
  },
})
