const logs = require('../data/logs');
const { DbError } = require('../data/db');

const SILENT = process.env.NODE_ENV === 'test';
const MAX_URL = require('../utils/constants').CONFIG.logUrlMax;
const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);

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
  let journalError = null;

  res.on('finish', () => {
    if (SILENT) return;
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const note = journalError ? `, в журнал не записан: ${journalError.userMessage || journalError.message}` : '';
    console.log(`[${stamp(startedAt)}] ${req.method} ${url} → ${res.statusCode} (${ms.toFixed(1)} мс)${note}`);
  });

  try {
    await logs.append(req.method, url);
  } catch (err) {
    if (!READ_ONLY.has(req.method)) {
      const reason = err.userMessage ? ` ${err.userMessage}` : '';
      return next(new DbError(`Действие не выполнено: запрос не удалось записать в журнал.${reason}`, err.cause || err));
    }
    journalError = err;
    res.locals.journalUnavailable = true;
  }
  next();
}

module.exports = requestLogger;
