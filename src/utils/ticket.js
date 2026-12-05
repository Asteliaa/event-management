// Билет на мероприятие – подписанный токен (HMAC-SHA256, секрет TICKET_SECRET).
// Формат: EH1.<данные base64url>.<подпись base64url>, данные – JSON { r: id регистрации, e: id мероприятия,
// x: срок действия в секундах Unix – окончание мероприятия }. Персональных данных (имя, email) в токене нет:
// по QR-коду нельзя узнать, кто владелец билета, без доступа организатора к базе
const crypto = require('crypto');
const config = require('../config');

const PREFIX = 'EH1';

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const hmac = (data) => crypto.createHmac('sha256', config.ticket.secret).update(`${PREFIX}.${data}`).digest();

// Срок действия билета – окончание мероприятия (без окончания – начало)
const expiresAtFor = (event) => new Date(event.endsAt || event.startsAt);

const sign = ({ registrationId, eventId, expiresAt }) => {
    if (!config.ticket.secret) throw new Error('Не задана переменная окружения TICKET_SECRET');
    const data = b64(JSON.stringify({ r: String(registrationId), e: String(eventId), x: Math.floor(new Date(expiresAt).getTime() / 1000) }));
    return `${PREFIX}.${data}.${b64(hmac(data))}`;
};

// Проверка подписи и срока. Результат: { ok: true, registrationId, eventId, expiresAt }
// или { ok: false, reason: 'invalid' | 'expired' }
const verify = (token, now = new Date()) => {
    if (typeof token !== 'string' || !config.ticket.secret) return { ok: false, reason: 'invalid' };
    const parts = token.trim().split('.');
    if (parts.length !== 3 || parts[0] !== PREFIX) return { ok: false, reason: 'invalid' };
    const [, data, signature] = parts;
    const expected = hmac(data);
    const given = Buffer.from(signature, 'base64url');
    // сравнение за постоянное время: по времени ответа нельзя подобрать подпись
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return { ok: false, reason: 'invalid' };
    let payload;
    try {
        payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    } catch {
        return { ok: false, reason: 'invalid' };
    }
    if (!/^\d+$/.test(String(payload.r)) || !/^\d+$/.test(String(payload.e)) || !Number.isInteger(payload.x)) {
        return { ok: false, reason: 'invalid' };
    }
    const expiresAt = new Date(payload.x * 1000);
    if (expiresAt.getTime() < now.getTime()) return { ok: false, reason: 'expired', expiresAt };
    return { ok: true, registrationId: String(payload.r), eventId: String(payload.e), expiresAt };
};

module.exports = { sign, verify, expiresAtFor };
