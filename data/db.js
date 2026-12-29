const { Pool } = require('pg');

const DEFAULT_URL = 'postgres://postgres:postgres@localhost:5432/meetgrid_pz1';

class DbError extends Error {
  constructor(userMessage, cause) {
    super(userMessage);
    this.name = 'DbError';
    this.status = 500;
    this.userMessage = userMessage;
    this.code = cause && cause.code;
    this.cause = cause;
  }
}

const UNAVAILABLE = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE',
  '57P01',
  '57P02',
  '57P03',
  '08000', '08001', '08003', '08004', '08006'
]);

function toDbError(err) {
  if (err instanceof DbError) return err;
  const code = err && err.code;
  let message;
  if (UNAVAILABLE.has(code) || /timeout|terminat|Connection ended/i.test(String(err && err.message))) {
    message = 'Нет соединения с базой данных: сервер PostgreSQL остановлен или недоступен. Попробуйте позже.';
  } else if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    message = 'Не найден сервер базы данных, указанный в настройках приложения.';
  } else if (code === '28P01' || code === '28000') {
    message = 'Приложение не может войти в базу данных: неверные имя пользователя или пароль в настройках.';
  } else if (code === '3D000') {
    message = 'База данных, указанная в настройках приложения, не существует.';
  } else if (code === '42501') {
    message = 'Нет прав доступа к таблице мероприятий в базе данных.';
  } else if (code === '53300') {
    message = 'База данных перегружена: слишком много подключений. Попробуйте позже.';
  } else if (code === '53100') {
    message = 'На сервере базы данных закончилось место на диске.';
  } else {
    message = 'Ошибка при работе с базой данных.';
  }
  return new DbError(message, err);
}

let pool = null;

function getPool() {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL || DEFAULT_URL,
      max: 10,
      connectionTimeoutMillis: 3000,
      query_timeout: 5000,
      idleTimeoutMillis: 10000,
      application_name: process.env.DB_SCHEMA ? `meetgrid_pz1_${process.env.DB_SCHEMA}` : 'meetgrid_pz1',
      options: process.env.DB_SCHEMA ? `-c search_path=${process.env.DB_SCHEMA}` : undefined
    });
    pool.on('error', (err) => {
      if (process.env.NODE_ENV !== 'test') {
        console.error(`[БД] соединение разорвано: ${err.code || ''} ${err.message}`);
      }
    });
  }
  return pool;
}

async function query(text, params) {
  try {
    return await getPool().query(text, params);
  } catch (err) {
    throw toDbError(err);
  }
}

async function transaction(fn) {
  let client;
  try {
    client = await getPool().connect();
  } catch (err) {
    throw toDbError(err);
  }
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw toDbError(err);
  } finally {
    client.release();
  }
}

async function close() {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

module.exports = { query, transaction, close, DbError, toDbError };
