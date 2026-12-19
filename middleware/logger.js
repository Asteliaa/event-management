/**
 * Журнал запросов. Запрос идет дальше только после записи в таблицу logs,
 * поэтому при сбое журнала добавление или удаление не выполняется.
 * В консоль строка выводится после ответа, когда известны код и длительность.
 */
const logs = require('../data/logs');

const SILENT = process.env.NODE_ENV === 'test';
const MAX_URL = require('../utils/constants').CONFIG.logUrlMax;

// Перевод строки в URL не подделает запись журнала, длинный адрес обрезается
function safeUrl(url) {
  const clean = String(url).replace(/[\u0000-\u001F\u007F]/g, '?');
  return clean.length > MAX_URL ? `${clean.slice(0, MAX_URL)}…` : clean;
}

const pad = (n) => String(n).padStart(2, '0');

function stamp(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

async function requestLogger(req, res, next) {
  const startedAt = new Date();
  const start = process.hrtime.bigint();
  const url = safeUrl(req.originalUrl);

  res.on('finish', () => {
    if (SILENT) return;
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`[${stamp(startedAt)}] ${req.method} ${url} → ${res.statusCode} (${ms.toFixed(1)} мс)`);
  });

  try {
    await logs.append(req.method, url);
  } catch (err) {
    return next(err);
  }
  next();
}

module.exports = requestLogger;
