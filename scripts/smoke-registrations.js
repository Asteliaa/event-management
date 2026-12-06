// Смоук-тест нагрузки: 50 участников одновременно записываются на мероприятие с 20 местами.
// Ожидание: ровно 20 записей «registered», остальные 30 получают 409 (мест нет, в лист ожидания встают отдельным запросом), перепродажи нет, ошибок 5xx нет.
// Запуск: SMOKE_BASE_URL=https://адрес SMOKE_ORGANIZER_PASSWORD=… node scripts/smoke-registrations.js
// Создаёт 50 временных учётных записей @example.test и одно мероприятие «Смоук-тест»; в production запускать
// только с согласия владельца (мероприятие потом отменить), лимит входа и регистрации (20 за 15 минут с одного IP)
// на стенде нужно поднять через AUTH_RATE_LIMIT.
const { randomBytes } = require('crypto');
const BASE = (process.env.SMOKE_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
const API = `${BASE}/api/v1`;
const ORG_EMAIL = process.env.SMOKE_ORGANIZER_EMAIL || 'organizer@demo.eventhub.local';
const ORG_PASSWORD = process.env.SMOKE_ORGANIZER_PASSWORD;
const USERS = Number(process.env.SMOKE_USERS) || 50;
const CAPACITY = Number(process.env.SMOKE_CAPACITY) || 20;

async function call(method, path, token, body) {
    const res = await fetch(`${API}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
        body: body && JSON.stringify(body)
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, data: json.data ?? json };
}

(async () => {
    if (!ORG_PASSWORD) throw new Error('Задайте SMOKE_ORGANIZER_PASSWORD');
    const org = await call('POST', '/auth/login', null, { email: ORG_EMAIL, password: ORG_PASSWORD });
    if (org.status !== 200) throw new Error(`вход организатора: ${org.status}`);
    const start = new Date(Date.now() + 48 * 3600e3);
    const created = await call('POST', '/events', org.data.token, {
        title: `Смоук-тест ${Date.now().toString(36)}`, description: 'Проверка одновременных записей', type: 'meeting',
        timezone: 'Europe/Minsk', startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 2 * 3600e3).toISOString(),
        capacity: CAPACITY, location: { online: false, city: 'Минск', venue: 'Коворкинг' }
    });
    if (created.status >= 300) throw new Error(`создание: ${created.status}`);
    const event = (await call('POST', `/events/${created.data.id}/publish`, org.data.token)).data;

    const tag = Date.now().toString(36);
    const tokens = [];
    for (let i = 0; i < USERS; i += 1) {
        const r = await call('POST', '/auth/register', null, { name: `Смоук ${i + 1}`, email: `smoke${tag}${i}@example.test`, password: randomBytes(12).toString("base64url").concat("Aa1") });
        if (r.status >= 300) throw new Error(`регистрация пользователя ${i + 1}: ${r.status}`);
        tokens.push(r.data.token);
    }
    const form = (await call('GET', `/events/${event.id}/questions`, tokens[0])).data;
    const t0 = performance.now();
    const results = await Promise.all(tokens.map((t) => call('POST', `/events/${event.id}/registrations`, t, { formVersion: form.formVersion })));
    const ms = Math.round(performance.now() - t0);

    const codes = {};
    for (const r of results) codes[r.status] = (codes[r.status] || 0) + 1;
    const statuses = {};
    for (const r of results) { const s = r.data?.status || `HTTP ${r.status}`; statuses[s] = (statuses[s] || 0) + 1; }
    const after = (await call('GET', `/events/${event.id}`, org.data.token)).data;
    const registered = statuses.registered || 0;
    const ok = registered === CAPACITY && !Object.keys(codes).some((c) => c >= 500) && (codes[409] || 0) === USERS - CAPACITY && after.seatsLeft === 0;
    console.log(JSON.stringify({ base: BASE, users: USERS, capacity: CAPACITY, ms, httpCodes: codes, statuses, seatsLeftAfter: after.seatsLeft, ok }, null, 2));
    console.log(`Мероприятие для отмены: id ${event.id}`);
    process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e.message); process.exit(2); });
