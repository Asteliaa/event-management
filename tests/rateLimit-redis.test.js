// Лимиты запросов в Redis (rate-limit-redis): лимит входа общий для двух экземпляров backend.
// Каждый «экземпляр» – отдельная копия приложения (jest.isolateModules) со своими соединениями с Redis.
// Нужен TEST_REDIS_URL; без него набор пропускается
process.env.TEST_RATE_LIMIT = '1';
process.env.AUTH_RATE_LIMIT = '3';
const request = require('supertest');
const { createClient } = require('redis');
const { useTestDB, createUser } = require('./helpers');

const REDIS_URL = process.env.TEST_REDIS_URL;
const describeRedis = REDIS_URL ? describe : describe.skip;

useTestDB();

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Отдельная копия приложения с REDIS_URL: свои модули лимитов, Redis и PostgreSQL
const loadInstance = (redisUrl) => {
    let inst;
    process.env.REDIS_URL = redisUrl;
    jest.isolateModules(() => {
        inst = {
            app: require('../src/app'),
            redis: require('../src/db/redis'),
            sequelize: require('../src/db').sequelize
        };
    });
    delete process.env.REDIS_URL;
    return inst;
};

const waitReady = async (inst) => {
    for (let i = 0; i < 100 && !inst.redis.isReady(); i += 1) await sleep(50);
    expect(inst.redis.isReady()).toBe(true);
    await sleep(100);  // скрипты Lua загружены
};

const login = (inst, email, password) => request(inst.app).post('/api/v1/auth/login').send({ email, password });

describeRedis('Лимит входа в Redis', () => {
    let one;
    let two;

    beforeAll(async () => {
        const admin = createClient({ url: REDIS_URL });
        await admin.connect();
        await admin.flushDb();
        await admin.close();
        one = loadInstance(REDIS_URL);
        two = loadInstance(REDIS_URL);
        await waitReady(one);
        await waitReady(two);
    });

    afterAll(async () => {
        for (const inst of [one, two]) await Promise.all([inst.redis.close(), inst.sequelize.close()]);
    });

    it('неудачные попытки на двух экземплярах складываются: после лимита 429 на любом экземпляре', async () => {
        const user = await createUser({ email: 'shared@test.local', password: 'secret123' });
        expect((await login(one, user.email, 'wrong-pass1')).status).toBe(401);
        expect((await login(two, user.email, 'wrong-pass1')).status).toBe(401);
        expect((await login(one, user.email, 'wrong-pass1')).status).toBe(401);
        // четвертая попытка – на другом экземпляре; в памяти у него было бы только 1 из 3
        const blocked = await login(two, user.email, 'wrong-pass1');
        expect(blocked.status).toBe(429);
        expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
        expect((await login(one, user.email, 'secret123')).status).toBe(429);
    });

    it('счетчик хранится в Redis с префиксом лимита', async () => {
        await login(one, 'keys@test.local', 'wrong-pass1');
        const admin = createClient({ url: REDIS_URL });
        await admin.connect();
        const keys = await admin.keys('rl:login:*');
        await admin.close();
        expect(keys.some((k) => k.endsWith('|keys@test.local'))).toBe(true);
    });

    it('при недоступном Redis лимит считается в памяти экземпляра, запросы не зависают и не дают 500', async () => {
        const down = loadInstance('redis://127.0.0.1:1');
        try {
            expect(down.redis.state()).toBe('down');
            for (let i = 0; i < 3; i += 1) expect((await login(down, 'local@test.local', 'wrong-pass1')).status).toBe(401);
            expect((await login(down, 'local@test.local', 'wrong-pass1')).status).toBe(429);
        } finally {
            await Promise.all([down.redis.close(), down.sequelize.close()]);
        }
    });
});
