/**
 * Журнал запросов в таблице logs базы PostgreSQL.
 * Проверяется запись каждого запроса, восстановление таблицы,
 * отказ записи (страница 500, действие не выполняется) и страница /logs.
 */
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { validForm, encode } = require('./helpers');
const request = require('supertest');
const app = require('../app');
const store = require('../data/events');
const logs = require('../data/logs');
const db = require('../data/db');

/** Ломает запись журнала: любая вставка в logs завершается ошибкой. */
async function breakJournal() {
  await db.query(`CREATE OR REPLACE FUNCTION pz1_fail() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'journal is broken'; END $$ LANGUAGE plpgsql`);
  await db.query('CREATE TRIGGER pz1_fail BEFORE INSERT ON logs FOR EACH ROW EXECUTE FUNCTION pz1_fail()');
}

async function repairJournal() {
  await db.query('DROP TRIGGER IF EXISTS pz1_fail ON logs');
}

const lastRow = async () => (await logs.last(1))[0];

beforeEach(async () => {
  await store.reset();
  await logs.init();
  await repairJournal();
  await logs.clear();
});

describe('Запись журнала в базу', () => {
  test('запрос записывается: метод, URL и время', async () => {
    await request(app).get('/item/1?auth=1').expect(200);
    const row = await lastRow();
    assert.equal(row.method, 'GET');
    assert.equal(row.url, '/item/1?auth=1');
    assert.match(row.time, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  test('каждый запрос дает одну запись', async () => {
    await request(app).get('/');
    await request(app).get('/item/2');
    await request(app).get('/nope');
    assert.equal(await logs.count(), 3);
  });

  test('POST тоже записывается', async () => {
    await request(app).post('/add?auth=1').type('form').send('title=').expect(400);
    assert.equal((await lastRow()).method, 'POST');
  });

  test('запросы к статике (CSS) не записываются', async () => {
    await request(app).get('/css/style.css').expect(200);
    assert.equal(await logs.count(), 0);
  });

  test('огромный URL сокращается до 200 символов', async () => {
    await request(app).get('/' + 'x'.repeat(5000)).expect(404);
    const row = await lastRow();
    assert.ok([...row.url].length <= 201);
    assert.ok(row.url.endsWith('…'));
  });

  test('управляющие символы в URL заменяются', async () => {
    await request(app).get('/%0d%0aGET%20/fake').expect(404);
    assert.doesNotMatch((await lastRow()).url, /[\r\n]/);
  });

  test('SQL в адресе сохраняется как текст', async () => {
    await request(app).get("/?q=" + encodeURIComponent("'); DROP TABLE logs; --")).expect(200);
    assert.match((await lastRow()).url, /DROP%20TABLE%20logs/);
    assert.equal(await logs.count(), 1);
  });

  test('50 одновременных запросов – 50 записей', async () => {
    await Promise.all(Array.from({ length: 50 }, (_, i) => request(app).get('/item/' + (i % 4 + 1))));
    assert.equal(await logs.count(), 50);
  });
});

describe('Восстановление таблицы журнала', () => {
  test('таблицу logs удалили во время работы – создается заново', async () => {
    await db.query('DROP TABLE logs');
    await request(app).get('/').expect(200);
    assert.equal(await logs.count(), 1);
  });

  test('таблицу очистили – журнал продолжает писаться', async () => {
    await request(app).get('/');
    await db.query('DELETE FROM logs');
    await request(app).get('/item/1').expect(200);
    assert.equal((await lastRow()).url, '/item/1');
  });
});

describe('Журнал записать нельзя – страница 500, действие не выполняется', () => {
  test('главная → 500 с понятным сообщением без системного текста', async () => {
    await breakJournal();
    const res = await request(app).get('/').expect(500);
    assert.match(res.text, /Внутренняя ошибка сервера/);
    assert.doesNotMatch(res.text, /journal is broken|pz1_fail|stack/);
  });

  test('добавление мероприятия не выполняется', async () => {
    await breakJournal();
    await request(app).post('/add?auth=1').type('form').send(encode(validForm())).expect(500);
    assert.equal(await store.count(), 4);
  });

  test('удаление мероприятия не выполняется', async () => {
    await breakJournal();
    await request(app).post('/item/1/delete?auth=1').expect(500);
    assert.ok(await store.findById(1));
  });

  test('на странице 500 организатор остается организатором', async () => {
    await breakJournal();
    const res = await request(app).get('/?auth=1').expect(500);
    assert.match(res.text, /Организатор/);
  });

  test('стили отдаются, хотя журнал сломан', async () => {
    await breakJournal();
    await request(app).get('/css/style.css').expect(200);
  });

  test('сайт снова работает, как только журнал починили (без перезапуска)', async () => {
    await breakJournal();
    await request(app).get('/').expect(500);
    await repairJournal();
    await request(app).get('/').expect(200);
  });
});

describe('Страница журнала GET /logs', () => {
  test('гость получает 403', async () => {
    const res = await request(app).get('/logs').expect(403);
    assert.match(res.text, /Доступ запрещён/);
  });

  test('организатор видит записи, новые сверху', async () => {
    await request(app).get('/item/1');
    await request(app).get('/item/2');
    const res = await request(app).get('/logs?auth=1').expect(200);
    const a = res.text.indexOf('/item/2');
    const b = res.text.indexOf('/item/1');
    assert.ok(a > 0 && b > a);
    assert.match(res.text, /таблицы <code>logs<\/code>/);
  });

  test('выводится не больше 100 записей', async () => {
    await db.query(`INSERT INTO logs (method, url) SELECT 'GET', '/x' || g FROM generate_series(1, 150) g`);
    const res = await request(app).get('/logs?auth=1').expect(200);
    assert.equal((res.text.match(/<tr>/g) || []).length - 1, 100);
  });

  test('HTML в журнале экранируется', async () => {
    await request(app).get('/<script>alert(1)</script>');
    const res = await request(app).get('/logs?auth=1').expect(200);
    assert.doesNotMatch(res.text, /<script>alert/);
  });

  test('пустой журнал не ломает страницу', async () => {
    const res = await request(app).get('/logs?auth=1').expect(200);
    // в журнале одна запись – сам запрос /logs
    assert.match(res.text, /\/logs\?auth=1/);
  });
});
