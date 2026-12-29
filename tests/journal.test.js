const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { validForm, encode } = require('./helpers');
const request = require('supertest');
const app = require('../app');
const store = require('../data/events');
const logs = require('../data/logs');
const db = require('../data/db');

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

describe('Таблица журнала переименована или удалена', () => {
  test('таблица не создается заново, журнал показывает понятную ошибку', async () => {
    await db.query('DROP TABLE IF EXISTS logs_renamed');
    await db.query('ALTER TABLE logs RENAME TO logs_renamed');
    try {
      const res = await request(app).get('/logs?auth=1').expect(500);
      assert.match(res.text, /Таблица журнала запросов не найдена/);
      assert.doesNotMatch(res.text, /42P01|relation|logs_renamed/);
      const { rows } = await db.query("SELECT to_regclass('logs') AS t");
      assert.equal(rows[0].t, null);
    } finally {
      await db.query('ALTER TABLE logs_renamed RENAME TO logs');
    }
  });

  test('без таблицы журнала просмотр работает, а добавление и удаление – нет', async () => {
    await db.query('DROP TABLE IF EXISTS logs_renamed');
    await db.query('ALTER TABLE logs RENAME TO logs_renamed');
    try {
      const page = await request(app).get('/?auth=1').expect(200);
      assert.match(page.text, /Журнал запросов сейчас недоступен/);
      const res = await request(app).post('/add?auth=1').type('form').send(encode(validForm())).expect(500);
      assert.match(res.text, /Действие не выполнено.*Таблица журнала запросов не найдена/s);
      await request(app).post('/item/1/delete?auth=1').expect(500);
      assert.equal(await store.count(), 4);
    } finally {
      await db.query('ALTER TABLE logs_renamed RENAME TO logs');
    }
  });

  test('запуск сервера не создает пропавшую таблицу logs, а сообщает о ней', async () => {
    await db.query('DROP TABLE IF EXISTS logs_renamed');
    await db.query('ALTER TABLE logs RENAME TO logs_renamed');
    try {
      await assert.rejects(logs.init(), /Таблица журнала запросов не найдена/);
      const { rows } = await db.query("SELECT to_regclass('logs') AS t");
      assert.equal(rows[0].t, null);
    } finally {
      await db.query('ALTER TABLE logs_renamed RENAME TO logs');
    }
  });

  test('после возврата имени журнал снова пишется (без перезапуска)', async () => {
    await db.query('DROP TABLE IF EXISTS logs_renamed');
    await db.query('ALTER TABLE logs RENAME TO logs_renamed');
    await request(app).get('/').expect(200);
    await db.query('ALTER TABLE logs_renamed RENAME TO logs');
    await request(app).get('/item/1').expect(200);
    assert.equal((await lastRow()).url, '/item/1');
  });

  test('таблицу очистили – журнал продолжает писаться', async () => {
    await request(app).get('/');
    await db.query('DELETE FROM logs');
    await request(app).get('/item/1').expect(200);
    assert.equal((await lastRow()).url, '/item/1');
  });
});

describe('Журнал записать нельзя – просмотр работает, изменения не выполняются', () => {
  test('главная открывается, организатор видит предупреждение, запись не появляется', async () => {
    await breakJournal();
    const res = await request(app).get('/?auth=1').expect(200);
    assert.match(res.text, /Журнал запросов сейчас недоступен/);
    assert.equal(await logs.count(), 0);
  });

  test('гость предупреждение не видит', async () => {
    await breakJournal();
    const res = await request(app).get('/').expect(200);
    assert.doesNotMatch(res.text, /Журнал запросов сейчас недоступен/);
  });

  test('отправка формы → 500 с понятным сообщением без системного текста', async () => {
    await breakJournal();
    const res = await request(app).post('/add?auth=1').type('form').send(encode(validForm())).expect(500);
    assert.match(res.text, /Внутренняя ошибка сервера/);
    assert.match(res.text, /Действие не выполнено/);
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
    const res = await request(app).post('/item/1/delete?auth=1').expect(500);
    assert.match(res.text, /Организатор/);
  });

  test('стили отдаются, хотя журнал сломан', async () => {
    await breakJournal();
    await request(app).get('/css/style.css').expect(200);
  });

  test('добавление снова работает, как только журнал починили (без перезапуска)', async () => {
    await breakJournal();
    await request(app).post('/add?auth=1').type('form').send(encode(validForm())).expect(500);
    await repairJournal();
    await request(app).post('/add?auth=1').type('form').send(encode(validForm())).expect(303);
    assert.equal(await store.count(), 5);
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
    assert.match(res.text, /\/logs\?auth=1/);
  });
});
