/**
 * Журнал запросов в PostgreSQL (таблица logs).
 *
 * Чётный вариант задания: журнал хранится в базе данных, а не в файле.
 * Таблица создается автоматически при первом обращении и заново,
 * если ее удалили во время работы.
 */
const db = require('./db');

const CREATE_TABLE = `
  CREATE TABLE IF NOT EXISTS logs (
    id         SERIAL PRIMARY KEY,
    method     VARCHAR(10)  NOT NULL,
    url        VARCHAR(210) NOT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
  )`;

let ready = null;

function ensureReady() {
  if (!ready) {
    ready = db.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(2103)');
      await client.query(CREATE_TABLE);
    }).catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

/** Выполняет запрос; если таблицу удалили (42P01), создает ее и повторяет один раз. */
async function run(text, params) {
  await ensureReady();
  try {
    return await db.query(text, params);
  } catch (err) {
    if (err.code !== '42P01') throw err;
    ready = null;
    await ensureReady();
    return db.query(text, params);
  }
}

/** Добавляет запись журнала: метод и адрес, время ставит база. */
async function append(method, url) {
  await run('INSERT INTO logs (method, url) VALUES ($1, $2)', [method, url]);
}

/** Последние записи, новые сверху. */
async function last(limit = 100) {
  const { rows } = await run(
    `SELECT id, method, url, to_char(created_at, 'YYYY-MM-DD HH24:MI:SS') AS time
     FROM logs ORDER BY id DESC LIMIT $1`, [limit]);
  return rows;
}

async function count() {
  const { rows } = await run('SELECT count(*)::int AS n FROM logs');
  return rows[0].n;
}

/** Очищает журнал (используется в тестах). */
async function clear() {
  await run('TRUNCATE logs RESTART IDENTITY');
}

module.exports = { append, last, count, clear, init: ensureReady };
