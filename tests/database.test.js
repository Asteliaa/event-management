const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { validForm, encode } = require('./helpers');
const request = require('supertest');
const app = require('../app');
const store = require('../data/events');
const db = require('../data/db');

beforeEach(() => store.reset());

describe('PostgreSQL', () => {
  test('таблицу events переименовали – она не создается заново, показывается понятная ошибка', async () => {
    await db.query('DROP TABLE IF EXISTS events_renamed');
    await db.query('ALTER TABLE events RENAME TO events_renamed');
    try {
      for (const path of ['/', '/item/1']) {
        const res = await request(app).get(path).expect(500);
        assert.match(res.text, /Таблица мероприятий не найдена/);
        assert.doesNotMatch(res.text, /42P01|relation|events_renamed/);
      }
      const res = await request(app).post('/add?auth=1').type('form').send(encode(validForm())).expect(500);
      assert.match(res.text, /Таблица мероприятий не найдена/);
      const { rows } = await db.query("SELECT to_regclass('events') AS t");
      assert.equal(rows[0].t, null);
    } finally {
      await db.query('ALTER TABLE events_renamed RENAME TO events');
    }
    const res = await request(app).get('/').expect(200);
    assert.match(res.text, /Всего в каталоге: 4\./);
  });

  test('запуск сервера не создает пропавшую таблицу events, а сообщает о ней', async () => {
    await db.query('DROP TABLE IF EXISTS events_renamed');
    await db.query('ALTER TABLE events RENAME TO events_renamed');
    try {
      await assert.rejects(store.init(), /Таблица мероприятий не найдена/);
      const { rows } = await db.query("SELECT to_regclass('events') AS t");
      assert.equal(rows[0].t, null);
    } finally {
      await db.query('ALTER TABLE events_renamed RENAME TO events');
    }
    await store.init();
  });

  test('npm run db:create создает обе таблицы с начальными данными и не дублирует их', async () => {
    const { createTables } = require('../data/setup');
    const schema = 't_setup_check';
    await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    try {
      assert.deepEqual(await createTables(process.env.DATABASE_URL, schema), { seeded: true });
      assert.deepEqual(await createTables(process.env.DATABASE_URL, schema), { seeded: false });
      const { rows } = await db.query(`SELECT (SELECT count(*)::int FROM ${schema}.events) AS e,
        (SELECT count(*)::int FROM ${schema}.logs) AS l`);
      assert.deepEqual(rows[0], { e: 4, l: 0 });
    } finally {
      await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    }
  });

  test('без таблицы events форма добавления и вход открываются', async () => {
    await db.query('DROP TABLE IF EXISTS events_renamed');
    await db.query('ALTER TABLE events RENAME TO events_renamed');
    try {
      await request(app).get('/add?auth=1').expect(200);
      await request(app).get('/login').expect(200);
    } finally {
      await db.query('ALTER TABLE events_renamed RENAME TO events');
    }
  });

  test('таблицу очистили – сайт показывает пустой список, а не ошибку', async () => {
    await db.query('DELETE FROM events');
    const res = await request(app).get('/').expect(200);
    assert.match(res.text, /Ничего не найдено/);
    await request(app).get('/item/1').expect(404);
  });

  test('соединения с базой разорваны (перезапуск PostgreSQL) – сайт продолжает работать', async () => {
    await request(app).get('/').expect(200);
    await db.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE application_name = $1 AND pid <> pg_backend_pid()`, [`meetgrid_pz1_${process.env.DB_SCHEMA}`]);
    await new Promise((r) => setTimeout(r, 200));
    let res = await request(app).get('/');
    if (res.status === 500) {
      assert.match(res.text, /базой данных/);
      res = await request(app).get('/');
    }
    assert.equal(res.status, 200);
  });

  test('поиск: символы % и _ ищутся как обычные символы', async () => {
    let res = await request(app).get('/?q=%25').expect(200);
    assert.match(res.text, /Ничего не найдено/);
    res = await request(app).get('/?q=_').expect(200);
    assert.match(res.text, /Ничего не найдено/);
  });

  test('поиск: SQL-инъекция не выполняется', async () => {
    const res = await request(app).get('/?q=' + encodeURIComponent("' OR 1=1; DROP TABLE events; --")).expect(200);
    assert.match(res.text, /Ничего не найдено/);
    assert.equal(await store.count(), 4);
  });

  test('поиск по кириллице без учета регистра выполняется в базе', async () => {
    const res = await request(app).get('/?q=ВЕБИНАР').expect(200);
    assert.match(res.text, /Найдено мероприятий: 2 из 4\./);
  });

  test('ограничения длины продублированы в таблице', async () => {
    await assert.rejects(
      db.query(`INSERT INTO events (title, type, format, date, time, location, capacity, organizer)
        VALUES (repeat('a', 121), 'meetup', 'offline', CURRENT_DATE, '10:00', 'М', 1, 'О')`),
      (err) => err.cause && err.cause.code === '22001'
    );
  });

  test('100 одновременных добавлений – все записи сохранены, номера не повторяются', async () => {
    const results = await Promise.all(Array.from({ length: 100 }, (_, i) =>
      request(app).post('/add?auth=1').type('form').send(encode(validForm({ title: 'Параллельно ' + i })))));
    assert.ok(results.every((r) => r.status === 303));
    assert.equal(await store.count(), 104);
  });
});
