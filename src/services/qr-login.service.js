// Вход по QR-коду (одноразовая сессия в Redis).
// 1) Компьютер: POST /auth/qr/start – случайный id (256 бит), запись qr:<id> в Redis с TTL 60 с и данными
//    о браузере (User-Agent, IP, время). Компьютер подключается к Socket.IO как гость этой сессии
//    (auth: { qrSession: id }) и ждет в комнате qr:<id>.
// 2) Телефон, где пользователь уже вошел, сканирует QR (ссылка /qr-login/<id>), видит данные браузера
//    и подтверждает или отклоняет вход.
// 3) POST /auth/qr/approve атомарно забирает сессию (GETDEL): подтвердить можно только один раз и только до
//    истечения TTL. JWT пользователя отправляется компьютеру событием qr:approved в комнату сессии.
// Без Redis функция выключена: эндпоинты отвечают 404 QR_LOGIN_DISABLED, клиент скрывает кнопку
const crypto = require('crypto');
const QRCode = require('qrcode');
const config = require('../config');
const redis = require('../db/redis');
const ApiError = require('../utils/ApiError');
const notify = require('../socket/notify');
const { User } = require('../models');
const { signToken } = require('./auth.service');

const ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const key = (id) => `qr:${id}`;
const room = (id) => `qr:${id}`;

const isEnabled = () => redis.isEnabled();

// Клиент Redis для команд; при отказе Redis – 503, при выключенной функции – 404
const client = () => {
    if (!isEnabled()) throw new ApiError(404, 'Вход по QR-коду недоступен', { code: 'QR_LOGIN_DISABLED' });
    if (!redis.isReady()) throw new ApiError(503, 'Вход по QR-коду временно недоступен', { code: 'QR_LOGIN_UNAVAILABLE' });
    return redis.clients().pub;
};

const gone = () => new ApiError(410, 'Сессия входа истекла или уже использована', { code: 'QR_SESSION_GONE' });

const start = async ({ userAgent, ip }) => {
    const redisClient = client();
    const id = crypto.randomBytes(32).toString('base64url');
    const session = { userAgent: String(userAgent || '').slice(0, 300), ip: ip || null, createdAt: new Date().toISOString() };
    await redisClient.set(key(id), JSON.stringify(session), { expiration: { type: 'EX', value: config.qrLogin.ttlSec } });
    const url = `${config.appUrl}/qr-login/${id}`;
    const qr = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
    return { id, url, qr, expiresIn: config.qrLogin.ttlSec };
};

// Данные сессии для экрана подтверждения на телефоне (сессия не забирается)
const peek = async (id) => {
    if (!ID_PATTERN.test(id)) throw gone();
    const raw = await client().get(key(id));
    if (!raw) throw gone();
    const ttl = await client().ttl(key(id));
    return { id, ...JSON.parse(raw), expiresIn: Math.max(ttl, 0) };
};

// Атомарно забрать сессию: второй вызов (повтор, второй телефон) получит null
const take = async (id) => {
    if (!ID_PATTERN.test(id)) return null;
    const raw = await client().getDel(key(id));
    return raw ? JSON.parse(raw) : null;
};

const approve = async (id, authUser) => {
    const session = await take(id);
    if (!session) throw gone();
    const user = await User.findByPk(authUser.id);
    if (!user || !user.canSignIn) throw ApiError.forbidden('Учетная запись недоступна');
    const token = signToken(user);
    notify.toRooms([room(id)], 'qr:approved', { token, user: user.toJSON() });
    return { ok: true, session };
};

const reject = async (id) => {
    const session = await take(id);
    if (!session) throw gone();
    notify.toRooms([room(id)], 'qr:rejected', { reason: 'Вход отклонен на телефоне' });
    return { ok: true };
};

// Гостевое соединение Socket.IO компьютера: только комната своей сессии, пока она существует
const exists = async (id) => {
    if (!ID_PATTERN.test(id) || !redis.isReady()) return false;
    return (await redis.clients().pub.exists(key(id))) === 1;
};

module.exports = { isEnabled, start, peek, approve, reject, exists, room, ID_PATTERN };
