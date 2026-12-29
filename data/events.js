const db = require('./db');

const { CONFIG } = require('../utils/constants');
const MAX_EVENTS = CONFIG.maxEvents;

const seed = [
  {
    title: 'Конференция «Веб-технологии 2026»',
    type: 'conference',
    format: 'offline',
    date: '2026-12-12',
    time: '10:00',
    location: 'Минск, ул. П. Бровки, 6, актовый зал',
    capacity: 250,
    organizer: 'Кафедра ИТАС',
    description: 'Доклады о современных фреймворках, архитектуре веб-приложений и опыте внедрения.\nПерерыв на кофе в 12:30.'
  },
  {
    title: 'Вебинар: Middleware в Express.js',
    type: 'webinar',
    format: 'online',
    date: '2026-12-03',
    time: '18:30',
    location: 'Онлайн-трансляция',
    capacity: 500,
    organizer: 'MeetGrid',
    description: 'Разбор цепочки обработки запроса, обработчиков ошибок и порядка подключения middleware.'
  },
  {
    title: 'Встреча выпускников ФИТУ',
    type: 'meetup',
    format: 'offline',
    date: '2027-01-20',
    time: '19:00',
    location: 'Минск, коворкинг «Точка»',
    capacity: 40,
    organizer: 'Студенческий совет',
    description: 'Неформальная встреча: истории о первой работе и знакомство с выпускниками прошлых лет.'
  },
  {
    title: 'Вебинар: Шаблонизатор EJS на практике',
    type: 'webinar',
    format: 'online',
    date: '2026-12-17',
    time: '17:00',
    location: 'Онлайн-трансляция',
    capacity: 300,
    organizer: 'MeetGrid',
    description: 'Partials, циклы, условия и передача данных из контроллера в шаблон.'
  }
];

const CREATE_TABLE = `
  CREATE TABLE IF NOT EXISTS events (
    id          SERIAL PRIMARY KEY,
    title       VARCHAR(120)  NOT NULL CHECK (btrim(title) <> ''),
    type        VARCHAR(20)   NOT NULL CHECK (type IN ('conference', 'webinar', 'meetup')),
    format      VARCHAR(20)   NOT NULL CHECK (format IN ('offline', 'online')),
    date        DATE          NOT NULL,
    time        TIME          NOT NULL,
    location    VARCHAR(150)  NOT NULL CHECK (btrim(location) <> ''),
    capacity    INTEGER       NOT NULL CHECK (capacity BETWEEN 1 AND 10000),
    organizer   VARCHAR(80)   NOT NULL CHECK (btrim(organizer) <> ''),
    description VARCHAR(1000) NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT clock_timestamp()
  )`;

const COLUMNS = `id, title, type, format,
  to_char(date, 'YYYY-MM-DD') AS date, to_char(time, 'HH24:MI') AS time,
  location, capacity, organizer, description, created_at AS "createdAt"`;

const INSERT = `INSERT INTO events (title, type, format, date, time, location, capacity, organizer, description)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING ${COLUMNS}`;

const SEED_INSERT = `INSERT INTO events (title, type, format, date, time, location, capacity, organizer, description, created_at)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, clock_timestamp() - $10::int * interval '1 minute')`;

const values = (e) => [e.title, e.type, e.format, e.date, e.time, e.location, e.capacity, e.organizer, e.description || ''];

async function insertSeed(client) {
  for (let i = 0; i < seed.length; i++) {
    await client.query(SEED_INSERT, [...values(seed[i]), seed.length - i]);
  }
}

const SCHEMA_RE = /^[a-z_][a-z0-9_]{0,40}$/;

const MISSING = 'Таблица мероприятий не найдена в базе данных: возможно, ее удалили или переименовали.';

const missingTable = (err) => (err.code === '42P01' ? new db.DbError(MISSING, err.cause || err) : err);

let ready = null;

function ensureReady() {
  if (!ready) {
    ready = db.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(2101)');
      const schema = process.env.DB_SCHEMA;
      if (schema && SCHEMA_RE.test(schema)) await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
      await client.query(CREATE_TABLE);
      await client.query('ALTER TABLE events ALTER COLUMN created_at SET DEFAULT clock_timestamp()');
      const { rows } = await client.query('SELECT count(*)::int AS n FROM events');
      if (rows[0].n === 0) {
        await insertSeed(client);
      }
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
    throw missingTable(err);
  }
}

const likePattern = (s) => '%' + s.replace(/[\\%_]/g, (c) => '\\' + c) + '%';

async function list({ type = '', q = '' } = {}) {
  const where = [];
  const params = [];
  if (type) {
    params.push(type);
    where.push(`type = $${params.length}`);
  }
  if (q) {
    params.push(likePattern(q));
    const p = `$${params.length}`;
    where.push(`(title ILIKE ${p} OR location ILIKE ${p} OR organizer ILIKE ${p})`);
  }
  const sql = `SELECT ${COLUMNS} FROM events
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY events.date, events.time, id`;
  const { rows } = await run(sql, params);
  return rows;
}

async function findById(id) {
  const { rows } = await run(`SELECT ${COLUMNS} FROM events WHERE id = $1`, [id]);
  return rows[0] || null;
}

async function count() {
  const { rows } = await run('SELECT count(*)::int AS n FROM events');
  return rows[0].n;
}

async function add(data) {
  await ensureReady();
  return db.transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(2102)');
    const { rows } = await client.query('SELECT count(*)::int AS n FROM events');
    if (rows[0].n >= MAX_EVENTS) return null;
    const res = await client.query(INSERT, values(data));
    return res.rows[0];
  }).catch((err) => {
    throw missingTable(err);
  });
}

async function remove(id) {
  const { rows } = await run(`DELETE FROM events WHERE id = $1 RETURNING ${COLUMNS}`, [id]);
  return rows[0] || null;
}

async function reset() {
  await ensureReady();
  await db.transaction(async (client) => {
    await client.query('TRUNCATE events RESTART IDENTITY');
    await insertSeed(client);
  }).catch((err) => {
    throw missingTable(err);
  });
}

const init = ensureReady;

module.exports = { MAX_EVENTS, list, findById, count, add, remove, reset, init };
