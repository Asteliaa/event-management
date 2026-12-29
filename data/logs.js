const db = require('./db');

const CREATE_TABLE = `
  CREATE TABLE IF NOT EXISTS logs (
    id         SERIAL PRIMARY KEY,
    method     VARCHAR(10)  NOT NULL,
    url        VARCHAR(210) NOT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
  )`;

const MISSING = 'Таблица журнала запросов не найдена в базе данных: возможно, ее удалили или переименовали.';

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

async function run(text, params) {
  await ensureReady();
  try {
    return await db.query(text, params);
  } catch (err) {
    throw err.code === '42P01' ? new db.DbError(MISSING, err.cause || err) : err;
  }
}

async function append(method, url) {
  await run('INSERT INTO logs (method, url) VALUES ($1, $2)', [method, url]);
}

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

async function clear() {
  await run('TRUNCATE logs RESTART IDENTITY');
}

module.exports = { append, last, count, clear, init: ensureReady };
