// Проверки состояния (/health, /ready) и корректное завершение процесса (src/shutdown.js)
const http = require('http');
const request = require('supertest');
const app = require('../src/app');
const mongo = require('../src/db/mongo');
const { sequelize } = require('../src/db');
const { createShutdown } = require('../src/shutdown');
const { useTestDB } = require('./helpers');

useTestDB();

describe('/health и /ready', () => {
    it('/health: процесс жив, базы не опрашиваются', async () => {
        for (const path of ['/health', '/api/v1/health']) {
            const res = await request(app).get(path);
            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ status: 'ok' });
            expect(res.body.instance).toEqual(expect.any(String));
            expect(res.body).not.toHaveProperty('db');
        }
    });

    it('/ready: состояние db, mongo и redis (без REDIS_URL – disabled)', async () => {
        for (const path of ['/ready', '/api/v1/ready']) {
            const res = await request(app).get(path);
            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ status: 'ok', db: 'up', mongo: 'up', redis: 'disabled' });
        }
    });

    it('/ready: без MongoDB – 200 и degraded, /health не меняется', async () => {
        await mongo.close();
        const res = await request(app).get('/ready');
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ status: 'degraded', db: 'up', mongo: 'down' });
        expect((await request(app).get('/health')).body.status).toBe('ok');
    });

    it('/ready: без PostgreSQL – 503 и error', async () => {
        const spy = jest.spyOn(sequelize, 'query').mockRejectedValueOnce(new Error('connection refused'));
        try {
            const res = await request(app).get('/ready');
            expect(res.status).toBe(503);
            expect(res.body).toMatchObject({ status: 'error', db: 'down' });
        } finally {
            spy.mockRestore();
        }
    });
});

describe('Корректное завершение', () => {
    const listen = () => new Promise((resolve) => {
        const server = http.createServer((req, res) => res.end('ok'));
        server.listen(0, () => resolve(server));
    });

    it('перестает принимать соединения, дожидается фоновых задач, закрывает Socket.IO и базы по порядку', async () => {
        const server = await listen();
        const order = [];
        let finishJob;
        const job = new Promise((resolve) => { finishJob = resolve; });
        const exit = jest.fn();
        const shutdown = createShutdown({
            server,
            io: { close: (cb) => { order.push('io'); cb(); } },
            stopJobs: [async () => { await job; order.push('job'); }],
            closers: [async () => order.push('pg'), async () => order.push('mongo'), async () => order.push('redis')],
            timeoutMs: 2000,
            exit,
            log: () => {}
        });
        const done = shutdown('SIGTERM');
        expect(shutdown('SIGINT')).toBe(done);  // повторный сигнал не запускает завершение заново
        expect(server.listening).toBe(false);
        expect(order).toEqual([]);              // ждет текущий проход фоновой задачи
        finishJob();
        expect(await done).toBe('done');
        expect(order).toEqual(['job', 'io', 'pg', 'mongo', 'redis']);
        expect(exit).toHaveBeenCalledWith(0);
    });

    it('зависший шаг: по истечении времени процесс завершается с кодом 1', async () => {
        const server = await listen();
        const exit = jest.fn();
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const shutdown = createShutdown({
            server, io: null, stopJobs: [() => new Promise(() => {})], closers: [], timeoutMs: 100, exit, log: () => {}
        });
        expect(await shutdown('SIGTERM')).toBe('timeout');
        expect(exit).toHaveBeenCalledWith(1);
        spy.mockRestore();
    });
});
