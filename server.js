require('dotenv').config();
const app = require('./app');
const store = require('./data/events');
const logs = require('./data/logs');
const db = require('./data/db');

const PORT = Number(process.env.PORT) || 3000;

const server = app.listen(PORT, () => {
  console.log(`MeetGrid (ПЗ1) запущен: http://localhost:${PORT}`);
  console.log(`Режим организатора: http://localhost:${PORT}/?auth=1`);
  Promise.all([store.init(), logs.init()])
    .then(() => console.log('PostgreSQL: подключение установлено, таблицы events и logs готовы'))
    .catch((err) => {
      const hint = err.code === '42P01' ? ' Создать таблицы: npm run db:create' : '';
      console.error(`PostgreSQL: ${err.userMessage || err.message}${hint}`);
    });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Порт ${PORT} занят. Запустите с другим портом, например: PORT=3001 npm start`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

process.on('SIGINT', () => {
  server.close();
  db.close().finally(() => process.exit(0));
});

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
