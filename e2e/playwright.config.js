const { defineConfig } = require('@playwright/test');

// Сквозные тесты идут на запущенном стеке (docker compose или npm run dev + vite):
// E2E_BASE_URL – адрес клиента (по умолчанию Vite на 5173, он проксирует /api и /socket.io на сервер)
module.exports = defineConfig({
  testDir: './specs',
  timeout: 60_000,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    locale: 'ru-RU',
    timezoneId: 'Europe/Minsk',
    launchOptions: process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {},
  },
});
