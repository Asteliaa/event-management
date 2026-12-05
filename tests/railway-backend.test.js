// Backend на Railway: адрес прослушивания ::, имя экземпляра из RAILWAY_REPLICA_ID, CSP с источником Plausible
const http = require('http');
const request = require('supertest');
const { listen } = require('../src/listen');

describe('Запуск backend на Railway', () => {
    const saved = { ...process.env };
    afterEach(() => {
        process.env = { ...saved };
        jest.resetModules();
    });

    it('X-Instance: INSTANCE_ID, иначе RAILWAY_REPLICA_ID, иначе имя хоста', () => {
        delete process.env.INSTANCE_ID;
        process.env.RAILWAY_REPLICA_ID = 'replica-7f3a';
        expect(require('../src/config').instanceId).toBe('replica-7f3a');

        jest.resetModules();
        delete process.env.RAILWAY_REPLICA_ID;
        expect(require('../src/config').instanceId).toBe(require('os').hostname());

        jest.resetModules();
        process.env.INSTANCE_ID = 'backend-1';
        process.env.RAILWAY_REPLICA_ID = 'replica-7f3a';
        expect(require('../src/config').instanceId).toBe('backend-1');
    });

    it('адрес прослушивания по умолчанию ::, HOST его переопределяет', () => {
        delete process.env.HOST;
        expect(require('../src/config').host).toBe('::');
        jest.resetModules();
        process.env.HOST = '0.0.0.0';
        expect(require('../src/config').host).toBe('0.0.0.0');
    });

    it('сервер на :: принимает подключения по IPv4 (и по IPv6, если он есть в системе)', async () => {
        const server = http.createServer((req, res) => res.end('ok'));
        await listen(server, 0, '::');
        const { port } = server.address();
        const res = await request(`http://127.0.0.1:${port}`).get('/');
        expect(res.text).toBe('ok');
        await new Promise((resolve) => server.close(resolve));
    });

    it('при недоступном IPv6 сервер переходит на 0.0.0.0', async () => {
        const server = http.createServer((req, res) => res.end('ok'));
        const realListen = server.listen.bind(server);
        // имитация системы без IPv6: первая попытка на :: завершается ошибкой EAFNOSUPPORT
        server.listen = (port, host, cb) => {
            if (host === '::') {
                process.nextTick(() => server.emit('error', Object.assign(new Error('нет IPv6'), { code: 'EAFNOSUPPORT' })));
                return server;
            }
            return realListen(port, host, cb);
        };
        await listen(server, 0, '::');
        expect(server.address().address).toBe('0.0.0.0');
        await new Promise((resolve) => server.close(resolve));
    });

    it('другая ошибка запуска (порт занят) не скрывается', async () => {
        const first = http.createServer();
        await listen(first, 0, '127.0.0.1');
        const second = http.createServer();
        await expect(listen(second, first.address().port, '127.0.0.1')).rejects.toMatchObject({ code: 'EADDRINUSE' });
        await new Promise((resolve) => first.close(resolve));
    });

    it('CSP ответов backend разрешает Plausible в script-src и connect-src', async () => {
        const app = require('../src/app');
        const res = await request(app).get('/health');
        const csp = res.headers['content-security-policy'];
        expect(csp).toMatch(/script-src 'self' https:\/\/plausible\.io/);
        expect(csp).toMatch(/connect-src 'self' https:\/\/plausible\.io/);
        expect(csp).toMatch(/default-src 'self'/);
    });
});
