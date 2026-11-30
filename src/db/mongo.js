// Подключение к MongoDB через Mongoose (один экземпляр на процесс).
// MongoDB хранит только сообщения чата мероприятий, поэтому ее недоступность не останавливает приложение:
// - при запуске подключение не блокирует сервер, неудачные попытки повторяются раз в config.mongo.retryMs;
// - после первого подключения драйвер сам восстанавливает соединение;
// - bufferCommands: false – запросы при разрыве завершаются ошибкой сразу, а не копятся в очереди;
// - подписчики onStatus узнают о смене состояния (сокеты сообщают клиентам, сервис чата запускает сверку).
const os = require('os');
const mongoose = require('mongoose');
const config = require('../config');

mongoose.set('bufferCommands', false);
mongoose.set('strictQuery', true);

const listeners = new Set();
let available = false;
let retryTimer = null;
let stopped = false;

const log = (...args) => {
    if (!config.isTest) console.log(...args);
};

// Адрес без логина и пароля – для журналов
const describeTarget = (url = config.mongo.url) => {
    if (!url) return '(MONGO_URI не задан)';
    try {
        const u = new URL(url);
        return `${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname}`;
    } catch {
        return '(некорректный MONGO_URI)';
    }
};

const setAvailable = (value) => {
    if (available === value) return;
    available = value;
    // штатное отключение (close) – не сбой
    if (value || !stopped) log(value ? `MongoDB connected: ${describeTarget()}` : 'MongoDB недоступна: чат временно не работает');
    for (const fn of listeners) {
        try {
            fn(value);
        } catch (err) {
            console.error('Ошибка обработчика состояния MongoDB:', err.message);
        }
    }
};

const conn = mongoose.connection;
conn.on('connected', () => setAvailable(true));
conn.on('reconnected', () => setAvailable(true));
conn.on('disconnected', () => setAvailable(false));
conn.on('close', () => setAvailable(false));
// ошибки соединения не должны завершать процесс: состояние отражают события выше
conn.on('error', () => {});

const options = () => ({
    // модуль os передается драйверу явно: по умолчанию он загружается через import(), который недоступен
    // в песочнице Jest, и тогда сервер отклоняет подключение (нет сведений о драйвере в handshake)
    runtimeAdapters: { os },
    serverSelectionTimeoutMS: config.mongo.timeoutMs,
    socketTimeoutMS: 20_000,
    maxPoolSize: 10
});

// Одна попытка подключения; ошибка возвращается вызывающему
const connect = async (url = config.mongo.url) => {
    if (!url) throw new Error('Не задана переменная окружения MONGO_URI');
    stopped = false;
    await mongoose.connect(url, options());
    // индексы коллекций создаются явно (autoIndex выключен в схемах)
    await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
    setAvailable(true);
    return conn;
};

// Фоновое подключение с повторами: сервер стартует, даже если MongoDB еще не поднялась
const start = () => {
    if (!config.mongo.url) {
        console.warn('MONGO_URI не задан: чат мероприятий будет недоступен');
        return;
    }
    const attempt = async () => {
        retryTimer = null;
        try {
            await connect();
        } catch (err) {
            log(`Нет подключения к MongoDB (${describeTarget()}): ${err.message}. Повтор через ${config.mongo.retryMs} мс`);
            if (!stopped) {
                retryTimer = setTimeout(attempt, config.mongo.retryMs);
                retryTimer.unref();
            }
        }
    };
    attempt();
};

const close = async () => {
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    await mongoose.disconnect();
    setAvailable(false);
};

// Готова ли MongoDB принимать запросы прямо сейчас
const isAvailable = () => available && conn.readyState === 1;

const onStatus = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
};

module.exports = { mongoose, connect, start, close, isAvailable, onStatus, describeTarget };
