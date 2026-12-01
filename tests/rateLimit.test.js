process.env.TEST_RATE_LIMIT = '1';
process.env.AUTH_RATE_LIMIT = '3';
// короткое окно: проверка, что после окна вход снова доступен
process.env.AUTH_RATE_WINDOW_MS = '1500';
const request = require('supertest');
const app = require('../src/app');
const { useTestDB, createUser } = require('./helpers');

useTestDB();

const login = (email, password) => request(app).post('/api/v1/auth/login').send({ email, password });
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

describe('Ограничение попыток входа', () => {
    it('после лимита возвращает 429 в прежнем формате', async () => {
        const body = { email: 'x@y.z', password: '' };
        for (let i = 0; i < 3; i += 1) {
            expect((await request(app).post('/api/v1/auth/login').send(body)).status).toBe(422);
        }
        const res = await request(app).post('/api/v1/auth/login').send(body);
        expect(res.status).toBe(429);
        expect(res.body).toEqual({
            error: { status: 429, code: 'TOO_MANY_REQUESTS', message: 'Слишком много попыток, повторите через 15 минут' }
        });
    });

    it('успешные входы не расходуют лимит', async () => {
        const user = await createUser({ email: 'ok@test.local', password: 'secret123' });
        for (let i = 0; i < 8; i += 1) {
            expect((await login(user.email, 'secret123')).status).toBe(200);
        }
        // и после множества успешных входов остаются все неудачные попытки лимита
        for (let i = 0; i < 3; i += 1) expect((await login(user.email, 'wrong-pass1')).status).toBe(401);
        expect((await login(user.email, 'wrong-pass1')).status).toBe(429);
    });

    it('неудачные попытки блокируют только пару IP + email, другой email с того же IP проходит', async () => {
        const victim = await createUser({ email: 'victim@test.local', password: 'secret123' });
        const other = await createUser({ email: 'other@test.local', password: 'secret123' });
        for (let i = 0; i < 3; i += 1) expect((await login(victim.email, 'wrong-pass1')).status).toBe(401);
        expect((await login(victim.email, 'wrong-pass1')).status).toBe(429);
        expect((await login(other.email, 'secret123')).status).toBe(200);
        expect((await login(other.email, 'wrong-pass1')).status).toBe(401);
    });

    it('email нормализуется: регистр и пробелы по краям – одна пара', async () => {
        const user = await createUser({ email: 'norm@test.local', password: 'secret123' });
        expect((await login('norm@test.local', 'wrong-pass1')).status).toBe(401);
        expect((await login('  NORM@test.local ', 'wrong-pass1')).status).toBe(401);
        expect((await login('Norm@Test.Local', 'wrong-pass1')).status).toBe(401);
        const blocked = await login(' norm@TEST.local', 'wrong-pass1');
        expect(blocked.status).toBe(429);
        expect(user.email).toBe('norm@test.local');
    });

    it('после окна лимита вход снова доступен', async () => {
        const user = await createUser({ email: 'window@test.local', password: 'secret123' });
        for (let i = 0; i < 3; i += 1) expect((await login(user.email, 'wrong-pass1')).status).toBe(401);
        expect((await login(user.email, 'secret123')).status).toBe(429);
        await sleep(1700);
        expect((await login(user.email, 'secret123')).status).toBe(200);
    });
});
