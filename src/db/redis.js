// Redis – необязательное хранилище для работы нескольких экземпляров backend (REDIS_URL).
// - Адаптер Socket.IO (@socket.io/redis-adapter): события, комнаты и список «онлайн» общие для всех экземпляров.
// - Лимиты запросов (rate-limit-redis): счетчики общие для всех экземпляров.
// Без REDIS_URL модуль выключен (state() === 'disabled'), и приложение работает как один экземпляр.
// При отказе Redis экземпляр продолжает работать локально: клиент переподключается сам (reconnectStrategy),
// /ready показывает redis: down, Socket.IO рассылает события только своим клиентам, лимиты считаются в памяти.
const { createClient } = require('redis');
const config = require('../config');

let pub = null;   // команды и публикация сообщений адаптера
let sub = null;   // подписка адаптера (соединение в режиме подписки не выполняет другие команды)
let wasReady = false;
const listeners = new Set();

const log = (...args) => {
    if (!config.isTest) console.log(...args);
};

// Адрес без пароля – для журналов
const describeTarget = (url = config.redis.url) => {
    if (!url) return '(REDIS_URL не задан)';
    try {
        const u = new URL(url);
        return `${u.hostname}:${u.port || 6379}${u.pathname}`;
    } catch {
        return '(некорректный REDIS_URL)';
    }
};

const isEnabled = () => Boolean(pub);
const isReady = () => Boolean(pub && sub && pub.isReady && sub.isReady);

// disabled – REDIS_URL не задан; up – оба соединения готовы; down – Redis недоступен (идет переподключение)
const state = () => {
    if (!pub) return 'disabled';
    return isReady() ? 'up' : 'down';
};

const notify = () => {
    const ready = isReady();
    if (ready === wasReady) return;
    wasReady = ready;
    log(ready ? `Redis connected: ${describeTarget()}` : 'Redis недоступен: экземпляр работает локально, идет переподключение');
    for (const fn of listeners) fn(ready);
};

const makeClient = (url) => {
    const client = createClient({
        url,
        socket: {
            connectTimeout: config.redis.connectTimeoutMs,
            // пауза между попытками переподключения растет до retryMaxMs; попытки не прекращаются
            reconnectStrategy: (retries) => Math.min(100 * 2 ** Math.min(retries, 10), config.redis.retryMaxMs)
        }
    });
    // ошибки соединения не завершают процесс: состояние отражают события ready и end
    client.on('error', () => notify());
    client.on('ready', () => notify());
    client.on('end', () => notify());
    client.on('reconnecting', () => notify());
    return client;
};

// Создать клиенты и начать подключение в фоне: запуск сервера не ждет Redis.
// url – для тестов (несколько «экземпляров» в одном процессе создают свои клиенты через createClients)
const createClients = (url) => {
    const p = makeClient(url);
    const s = p.duplicate();
    s.on('error', () => notify());
    s.on('ready', () => notify());
    s.on('end', () => notify());
    p.connect().catch(() => {});
    s.connect().catch(() => {});
    return { pub: p, sub: s };
};

// Глобальные клиенты процесса (server.js); вызывается один раз при загрузке модулей, если задан REDIS_URL
const start = () => {
    if (pub || !config.redis.url) return isEnabled();
    ({ pub, sub } = createClients(config.redis.url));
    return true;
};

// Публикация адаптера Socket.IO без необработанных ошибок: если соединение оборвалось во время отправки,
// событие для других экземпляров теряется, а локальные клиенты его уже получили
const safePublisher = (client) => new Proxy(client, {
    get(target, prop) {
        if (prop === 'publish') return (...args) => target.publish(...args).catch(() => 0);
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
    }
});

const clients = () => (pub ? { pub, sub } : null);

const onStatus = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
};

const closeClient = async (client) => {
    if (!client) return;
    try {
        if (client.isOpen) await client.close();
    } catch {
        client.destroy();
    }
};

const close = async () => {
    const list = [pub, sub];
    pub = null;
    sub = null;
    wasReady = false;
    await Promise.all(list.map(closeClient));
};

module.exports = {
    start, close, state, isEnabled, isReady, clients, createClients, safePublisher, onStatus, describeTarget, closeClient
};
