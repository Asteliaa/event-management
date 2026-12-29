const db = require('./db');

const CREATE_TABLE = `
  CREATE TABLE IF NOT EXISTS logs (
    id         SERIAL PRIMARY KEY,
    method     VARCHAR(10)  NOT NULL,
    url        VARCHAR(210) NOT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
  )`;

const MISSING = 'Таблица журнала запросов не найдена в базе данных: ее не создали, удалили или переименовали.';

const missingTable = (err) => (err.code === '42P01' ? new db.DbError(MISSING, err.cause || err) : err);

async function createTable(client) {
  await client.query(CREATE_TABLE);
}

async function init() {
  const { rows } = await db.query("SELECT to_regclass('logs') AS t");
  if (!rows[0].t) {
    throw missingTable(Object.assign(new Error('relation "logs" does not exist'), { code: '42P01' }));
  }
}

async function run(text, params) {
  try {
    return await db.query(text, params);
  } catch (err) {
    throw missingTable(err);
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

module.exports = { append, last, count, clear, init, createTable };
