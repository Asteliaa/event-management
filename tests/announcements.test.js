// К3. Объявления и ссылки на материалы: права и видимость по ролям и статусам, окно публикации,
// лимиты, проверка ссылок (по компонентам), закрытая ссылка подключения, мягкое удаление (410/404),
// уведомления (только id и тип), событие Socket.IO после фиксации, кэширование и гонки
const request = require('supertest');
const { QueryTypes } = require('sequelize');
const { useTestDB, createUser, createAdmin, createOrganizer, createEvent, inDays } = require('./helpers');
const app = require('../src/app');
const { sequelize, Announcement, Notification, Registration, WaitlistEntry } = require('../src/models');
const notify = require('../src/socket/notify');
const { normalizeHttpsUrl, pageKey, mentionsPage } = require('../src/utils/links');

useTestDB();

const api = '/api/v1';
const auth = (req, user) => (user ? req.set('Authorization', user.auth) : req);
const register = (event, user) => auth(request(app).post(`${api}/events/${event.id}/registrations`), user).send({});
const join = (event, user) => auth(request(app).post(`${api}/events/${event.id}/waitlist`), user).send({ autoPromote: true });
const leave = (entryId, user) => auth(request(app).delete(`${api}/waitlist/${entryId}`), user);
const cancelReg = (id, user) => auth(request(app).delete(`${api}/registrations/${id}`), user).send({});
const cancelEvent = (event, user) => auth(request(app).post(`${api}/events/${event.id}/cancel`), user).send({});
const list = (event, user) => auth(request(app).get(`${api}/events/${event.id}/announcements`), user);
const create = (event, user, body) => auth(request(app).post(`${api}/events/${event.id}/announcements`), user).send(body);
const getOne = (id, user) => auth(request(app).get(`${api}/announcements/${id}`), user);
const patch = (id, user, body) => auth(request(app).patch(`${api}/announcements/${id}`), user).send(body);
const remove = (id, user) => auth(request(app).delete(`${api}/announcements/${id}`), user);
const deleteAccount = (user, admin) => auth(request(app).delete(`${api}/admin/users/${user.id}`), admin);

const select = (sql, replacements = {}) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

const info = (extra = {}) => ({ kind: 'info', title: 'Смена аудитории', body: 'Встречаемся в зале 2.', ...extra });
const forAll = (extra = {}) => info({ audience: 'participants_and_waiting', title: 'Для всех в очереди', ...extra });
const materials = (extra = {}) => ({
    kind: 'materials', title: 'Слайды', body: 'Презентация и запись.',
    links: [{ url: 'https://docs.example.com/slides', label: 'Слайды' }], ...extra
});
const PRIVATE = 'https://zoom.us/j/123456?pwd=secret';

// Заполненное онлайн-мероприятие (вместимость 2): участники p и x, отменивший c, ожидающий w,
// вышедший из очереди l, посторонний g
const setup = async (data = {}) => {
    const organizer = await createOrganizer();
    const event = await createEvent({ organizerId: organizer.id, capacity: 2, location: { online: true, url: PRIVATE }, ...data });
    const [p, c, x, w, l, g] = await Promise.all([createUser(), createUser(), createUser(), createUser(), createUser(), createUser()]);
    p.registrationId = (await register(event, p)).body.id;
    c.registrationId = (await register(event, c)).body.id;
    expect((await cancelReg(c.registrationId, c)).status).toBe(200);
    x.registrationId = (await register(event, x)).body.id;
    w.entryId = (await join(event, w)).body.id;
    l.entryId = (await join(event, l)).body.id;
    expect((await leave(l.entryId, l)).status).toBe(200);
    expect(w.entryId).toBeTruthy();
    return { organizer, event, p, c, x, w, l, g };
};

const notified = async (announcementId) => (await Notification.findAll({
    where: { dedupKey: `announcement:${announcementId}` }, order: [['userId', 'ASC']]
})).map((n) => String(n.userId));

describe('публикация и видимость', () => {
    it('владелец публикует: 201, нормализованные ссылки с сервером, без кэширования', async () => {
        const { organizer, event } = await setup();
        const res = await create(event, organizer, materials({ links: [
            { url: 'https://Docs.Example.COM:443/slides?x=1#p2', label: ' Слайды ' },
            { url: 'https://пример.рф/запись', label: 'Запись' }
        ] }));
        expect(res.status).toBe(201);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toMatchObject({ kind: 'materials', audience: 'participants', title: 'Слайды' });
        expect(res.body.links).toEqual([
            { url: 'https://docs.example.com/slides?x=1#p2', label: 'Слайды', host: 'docs.example.com' },
            { url: 'https://xn--e1afmkfd.xn--p1ai/%D0%B7%D0%B0%D0%BF%D0%B8%D1%81%D1%8C', label: 'Запись', host: 'xn--e1afmkfd.xn--p1ai' }
        ]);
        expect(res.body.editedAt).toBeUndefined();
        expect(res.body.author).toBeUndefined();
    });

    it('видимость по ролям: участник и организатор – все, ожидающий – только для ожидающих, остальные – 403/404', async () => {
        const { organizer, event, p, c, x, w, l, g } = await setup();
        const admin = await createAdmin();
        const a1 = (await create(event, organizer, info())).body;
        const a2 = (await create(event, organizer, forAll())).body;
        const a3 = (await create(event, organizer, materials())).body;
        const ids = (res) => res.body.map((a) => a.id);
        for (const user of [organizer, admin, p, x]) {
            const res = await list(event, user);
            expect(res.status).toBe(200);
            expect(res.headers['cache-control']).toBe('no-store');
            expect(ids(res)).toEqual([a3.id, a2.id, a1.id]);
        }
        expect(ids(await list(event, w))).toEqual([a2.id]);
        for (const user of [c, l, g]) expect((await list(event, user)).status).toBe(403);
        expect((await list(event, null)).status).toBe(401);
        // одно объявление: недоступное – 404, как будто его нет
        expect((await getOne(a2.id, w)).status).toBe(200);
        for (const [id, user] of [[a1.id, w], [a3.id, w], [a1.id, c], [a1.id, l], [a1.id, g]]) {
            expect((await getOne(id, user)).status).toBe(404);
        }
        expect((await getOne(a3.id, p)).body.links).toHaveLength(1);
    });

    it('после продвижения из очереди ожидающий видит все; отменивший регистрацию – ничего', async () => {
        const { organizer, event, p, w } = await setup();
        await create(event, organizer, info());
        await create(event, organizer, materials());
        expect((await list(event, w)).body).toHaveLength(0);
        expect((await cancelReg(p.registrationId, p)).status).toBe(200);
        expect((await WaitlistEntry.findByPk(w.entryId)).status).toBe('promoted');
        expect((await list(event, w)).body).toHaveLength(2);
        expect((await list(event, p)).status).toBe(403);
    });

    it('черновик: посторонний получает 404; объявления не публикуются до публикации', async () => {
        const organizer = await createOrganizer();
        const event = await createEvent({ organizerId: organizer.id, status: 'draft' });
        expect((await list(event, await createUser())).status).toBe(404);
        const res = await create(event, organizer, info());
        expect([res.status, res.body.error.code]).toEqual([409, 'EVENT_NOT_PUBLISHED']);
    });

    it('права: участник, ожидающий и чужой организатор не публикуют; участник не меняет – 403, посторонний – 404', async () => {
        const { organizer, event, p, w, g } = await setup();
        const stranger = await createOrganizer();
        for (const user of [p, w, stranger]) expect((await create(event, user, info())).status).toBe(403);
        const a = (await create(event, organizer, info())).body;
        expect((await patch(a.id, p, { title: 'Взлом объявления' })).status).toBe(403);
        expect((await remove(a.id, p)).status).toBe(403);
        for (const user of [w, g, stranger]) {
            expect((await patch(a.id, user, { title: 'Взлом объявления' })).status).toBe(404);
            expect((await remove(a.id, user)).status).toBe(404);
        }
        // администратор – может
        const admin = await createAdmin();
        expect((await patch(a.id, admin, { body: 'Исправлено администратором' })).status).toBe(200);
        expect((await Announcement.findByPk(a.id)).deletedAt).toBeNull();
    });
});

describe('окно публикации и отмена мероприятия', () => {
    const shift = (event, days) => sequelize.query(
        `UPDATE events SET starts_at = now() + make_interval(days => :days) - interval '2 hours',
                           ends_at = now() + make_interval(days => :days) WHERE id = :id`,
        { replacements: { id: event.id, days } }
    );

    it('до 30 дней после окончания – можно; позже – ANNOUNCEMENT_WINDOW_CLOSED, чтение остается', async () => {
        const { organizer, event, p } = await setup();
        await shift(event, -29);
        const a = await create(event, organizer, materials());
        expect(a.status).toBe(201);
        await shift(event, -31);
        const late = await create(event, organizer, info());
        expect([late.status, late.body.error.code]).toEqual([409, 'ANNOUNCEMENT_WINDOW_CLOSED']);
        expect((await patch(a.body.id, organizer, { body: 'Новое' })).body.error.code).toBe('ANNOUNCEMENT_WINDOW_CLOSED');
        expect((await list(event, p)).body).toHaveLength(1);
        // удалить можно и после окна
        expect((await remove(a.body.id, organizer)).status).toBe(204);
    });

    it('отмененное мероприятие: публикация и правка – EVENT_CANCELLED, участники продолжают читать', async () => {
        const { organizer, event, p, w } = await setup();
        const a = (await create(event, organizer, forAll())).body;
        expect((await cancelEvent(event, organizer)).status).toBe(200);
        expect((await create(event, organizer, info())).body.error.code).toBe('EVENT_CANCELLED');
        expect((await patch(a.id, organizer, { body: 'Новое' })).body.error.code).toBe('EVENT_CANCELLED');
        expect((await list(event, p)).body).toHaveLength(1);
        // очередь закрыта при отмене – ожидающий больше не видит
        expect((await list(event, w)).status).toBe(403);
    });
});

describe('лимиты', () => {
    it('не больше 5 созданий за 24 часа, удаленные считаются; retryAfter – когда освободится', async () => {
        const { organizer, event } = await setup();
        const created = [];
        for (let i = 0; i < 5; i += 1) created.push((await create(event, organizer, info({ title: `Объявление ${i}` }))).body);
        expect((await remove(created[0].id, organizer)).status).toBe(204);
        const res = await create(event, organizer, info());
        expect([res.status, res.body.error.code]).toEqual([409, 'ANNOUNCEMENT_RATE_LIMIT']);
        const first = await Announcement.findByPk(created[0].id);
        expect(new Date(res.body.error.retryAfter).getTime()).toBe(first.createdAt.getTime() + 864e5);
        // старше суток – не считаются
        await sequelize.query(`UPDATE announcements SET created_at = now() - interval '25 hours' WHERE id = :id`, { replacements: { id: created[0].id } });
        expect((await create(event, organizer, info())).status).toBe(201);
    });

    it('не больше 100 неудаленных у мероприятия: ANNOUNCEMENTS_LIMIT; после удаления – снова можно', async () => {
        const { organizer, event } = await setup();
        await sequelize.query(
            `INSERT INTO announcements (event_id, author_id, kind, audience, title, body, created_at, updated_at)
             SELECT :eventId, :authorId, 'info', 'participants', 'Старое ' || g, 'Текст', now() - interval '2 days', now()
             FROM generate_series(1, 100) g`,
            { replacements: { eventId: event.id, authorId: organizer.id } }
        );
        const res = await create(event, organizer, info());
        expect([res.status, res.body.error.code]).toEqual([409, 'ANNOUNCEMENTS_LIMIT']);
        expect((await remove('1', organizer)).status).toBe(204);
        expect((await create(event, organizer, info())).status).toBe(201);
    });
});

describe('проверка содержимого и ссылок', () => {
    const rejected = [
        ['http://example.com/a', 'только адреса https'],
        ['javascript:alert(1)', 'только адреса https'],
        ['//example.com/a', 'только адреса https'],
        ['example.com/a', 'только адреса https'],
        ['https://user:pass@example.com/', 'имя пользователя'],
        ['https://example.com@evil.com/', 'имя пользователя'],
        ['https://example.com:8443/', 'порт'],
        ['https://127.0.0.1/', 'IP-адрес'],
        ['https://0x7f.1/', 'доменное имя'],
        ['https://[::1]/', 'IP-адрес'],
        ['https://localhost/', 'полное доменное имя'],
        ['https://intranet/', 'полное доменное имя'],
        ['https://exa mple.com/', 'Неоднозначный адрес'],
        ['https://example.com\\@evil.com', 'Неоднозначный адрес'],
        ['https://ex%61mple.com/', 'Неоднозначный адрес сервера'],
        ['https://exam​ple.com/', 'Неоднозначный адрес'],
        ['https://example.com/‮gnp.exe', 'Неоднозначный адрес'],
        ['https://-bad-.example.com/', 'Некорректное доменное имя'],
        [`https://example.com/${'a'.repeat(500)}`, 'не длиннее 500'],
        ['', 'Укажите адрес']
    ];
    it.each(rejected)('отклоняется %j', (url, message) => {
        const result = normalizeHttpsUrl(url);
        expect(result.error).toContain(message);
    });

    it('нормализация: регистр, IDN, порт 443 и точка в конце', () => {
        expect(normalizeHttpsUrl(' HTTPS://Example.COM.:443/A?b=1 ')).toEqual({ href: 'https://example.com/A?b=1', host: 'example.com' });
        expect(normalizeHttpsUrl('https://пример.рф').host).toBe('xn--e1afmkfd.xn--p1ai');
        expect(pageKey('https://www.Zoom.us/j/123/?pwd=1#x')).toBe('zoom.us/j/123');
        expect(mentionsPage('Ссылка: zoom.us/j/123, до встречи', 'zoom.us/j/123')).toBe(true);
        expect(mentionsPage('Ссылка: zoom.us/j/1234', 'zoom.us/j/123')).toBe(false);
    });

    it('ошибки по полям: адреса, дубликаты, подписи, символы, материалы без ссылок и для ожидающих, лимит ссылок', async () => {
        const { organizer, event } = await setup();
        const fields = async (body) => {
            const res = await create(event, organizer, body);
            expect(res.status).toBe(422);
            return res.body.error.details.map((d) => d.field);
        };
        expect(await fields(info({ links: [
            { url: 'http://a.example.com', label: 'A' },
            { url: 'https://b.example.com/x', label: 'B' },
            { url: 'https://B.example.com/x', label: 'B2' },
            { url: 'https://c.example.com', label: 'C‮' }
        ] }))).toEqual(['body.links.0.url', 'body.links.2.url', 'body.links.3.label']);
        expect(await fields(info({ title: 'Две\nстроки' }))).toEqual(['body.title']);
        expect(await fields(info({ body: 'Текст‏ со скрытым символом' }))).toEqual(['body.body']);
        expect(await fields(materials({ links: [] }))).toEqual(['body.links']);
        expect(await fields(materials({ audience: 'participants_and_waiting' }))).toEqual(['body.audience']);
        const six = Array.from({ length: 6 }, (_, i) => ({ url: `https://s${i}.example.com`, label: `L${i}` }));
        expect(await fields(info({ links: six }))).toEqual(['body.links']);
        expect(await fields({ kind: 'urgent', title: 'Срочно!', body: 'x' })).toEqual(['body.kind']);
        expect(await fields(info({ title: 'ab' }))).toEqual(['body.title']);
        expect(await fields(info({ extra: 1 }))).toEqual(['body']);
        expect(await Announcement.count()).toBe(0);
    });

    it('закрытая ссылка подключения не попадает к ожидающим: проверка по нормализованной странице в каждом поле', async () => {
        const { organizer, event } = await setup();
        const check = async (body, field) => {
            const res = await create(event, organizer, forAll(body));
            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('PRIVATE_LINK_FORBIDDEN');
            expect(res.body.error.details.map((d) => d.field)).toEqual([field]);
        };
        await check({ links: [{ url: 'https://WWW.zoom.us/j/123456/?pwd=other', label: 'Вход' }] }, 'body.links.0.url');
        await check({ body: 'Подключайтесь: zoom.us/j/123456.' }, 'body.body');
        await check({ title: 'Вход https://zoom.us/j/123456' }, 'body.title');
        await check({ links: [{ url: 'https://docs.example.com', label: 'zoom.us/j/123456' }] }, 'body.links.0.label');
        // другая страница того же сервера – можно; для участников – можно и закрытую
        expect((await create(event, organizer, forAll({ body: 'Запись будет на zoom.us/rec/777' }))).status).toBe(201);
        expect((await create(event, organizer, info({ links: [{ url: PRIVATE, label: 'Вход' }] }))).status).toBe(201);
    });

    it('тип и аудитория не меняются; правка без изменений не ставит отметку editedAt', async () => {
        const { organizer, event } = await setup();
        const a = (await create(event, organizer, info())).body;
        let res = await patch(a.id, organizer, { kind: 'materials', audience: 'participants_and_waiting', title: 'Новый заголовок' });
        expect(res.status).toBe(422);
        expect(res.body.error.details.map((d) => d.field)).toEqual(['body.kind', 'body.audience']);
        res = await patch(a.id, organizer, { title: a.title, audience: 'participants' });
        expect([res.status, res.body.editedAt]).toEqual([200, undefined]);
        res = await patch(a.id, organizer, { body: 'Встречаемся в зале 3.' });
        expect(res.body.editedAt).toBeTruthy();
        expect((await patch(a.id, organizer, {})).status).toBe(422);
        // правка для ожидающих тоже проверяет закрытую ссылку
        const b = (await create(event, organizer, forAll())).body;
        expect((await patch(b.id, organizer, { body: PRIVATE })).body.error.code).toBe('PRIVATE_LINK_FORBIDDEN');
    });
});

describe('уведомления и Socket.IO', () => {
    afterEach(() => jest.restoreAllMocks());

    it('получатели – аудитория в момент публикации, кроме автора; payload – только id и тип', async () => {
        const { organizer, event, p, x, w } = await setup();
        const a1 = (await create(event, organizer, info())).body;
        const a2 = (await create(event, organizer, forAll())).body;
        expect(await notified(a1.id)).toEqual([String(p.id), String(x.id)].sort());
        expect(await notified(a2.id)).toEqual([String(p.id), String(x.id), String(w.id)].sort());
        const rows = await Notification.findAll({ where: { type: 'announcement' } });
        for (const n of rows) expect(Object.keys(n.payload).sort()).toEqual(['announcement', 'kind']);
        const res = await auth(request(app).get(`${api}/notifications`), w);
        const item = res.body.data.find((n) => n.type === 'announcement');
        expect(item.payload).toEqual({ announcement: a2.id, kind: 'info' });
        expect(JSON.stringify(res.body)).not.toContain('Для всех в очереди');
    });

    it('последовательно: отменивший до публикации не уведомлен, продвинутый из очереди – уведомлен как участник', async () => {
        const { organizer, event, p, x, w } = await setup();
        expect((await cancelReg(p.registrationId, p)).status).toBe(200);
        const a = (await create(event, organizer, info())).body;
        expect(await notified(a.id)).toEqual([String(x.id), String(w.id)].sort());
    });

    it('события отправляются после фиксации и без содержимого', async () => {
        const { organizer, event, w } = await setup();
        const sent = [];
        jest.spyOn(notify, 'toRooms').mockImplementation((rooms, name, payload) => {
            // строка видна вне транзакции – значит, фиксация уже произошла
            sent.push({ rooms, name, payload, committed: Announcement.count() });
        });
        const a = (await create(event, organizer, forAll({ body: 'Секретный текст объявления' }))).body;
        await patch(a.id, organizer, { body: 'Новый секретный текст' });
        await remove(a.id, organizer);
        expect(sent.map((s) => s.name)).toEqual(['notification:new', 'notification:new', 'notification:new', 'announcement:changed', 'announcement:changed', 'announcement:changed']);
        for (const s of sent) {
            expect(await s.committed).toBe(1);
            expect(JSON.stringify(s.payload)).not.toMatch(/секретный|Для всех/i);
        }
        const changed = sent.filter((s) => s.name === 'announcement:changed');
        expect(changed[0].payload).toEqual({ eventId: String(event.id) });
        expect(changed[0].rooms).toEqual(expect.arrayContaining([notify.rooms.event(String(event.id)), notify.rooms.user(String(w.id))]));
    });
});

describe('мягкое удаление', () => {
    it('содержимое стерто, в списке нет; 410 – тем, у кого был доступ (и по уведомлению), 404 – остальным', async () => {
        const { organizer, event, p, w, l, g } = await setup();
        const a = (await create(event, organizer, forAll({ title: 'Удаляемое объявление', body: 'Удаляемый текст' }))).body;
        const hidden = (await create(event, organizer, info())).body;
        expect((await remove(a.id, organizer)).status).toBe(204);
        expect((await remove(a.id, organizer)).status).toBe(204);
        const [row] = await select('SELECT title, body, links, deleted_at, deleted_by FROM announcements WHERE id = :id', { id: a.id });
        expect(row).toMatchObject({ title: '', body: '', links: [], deleted_by: String(organizer.id) });
        expect((await list(event, p)).body.map((x) => x.id)).toEqual([hidden.id]);

        for (const user of [organizer, p, w]) {
            const res = await getOne(a.id, user);
            expect([res.status, res.body.error.code]).toEqual([410, 'ANNOUNCEMENT_DELETED']);
            expect(res.body.error.announcement).toEqual({ id: a.id, deleted: true });
        }
        // ожидающий вышел из очереди – доступ был (уведомление осталось): 410; не имевшие доступа – 404
        expect((await leave(w.entryId, w)).status).toBe(200);
        expect((await getOne(a.id, w)).status).toBe(410);
        for (const user of [l, g]) expect((await getOne(a.id, user)).status).toBe(404);
        // удаленное не правится
        expect((await patch(a.id, organizer, { title: 'Воскрешение' })).body.error.code).toBe('ANNOUNCEMENT_DELETED');

        // текст не остался ни в одной таблице, в выгрузке участников и статистике
        const dump = await select(`SELECT (SELECT coalesce(string_agg(t::text, ' '), '') FROM announcements t) AS a,
                                          (SELECT coalesce(string_agg(n::text, ' '), '') FROM notifications n) AS n`);
        expect(JSON.stringify(dump)).not.toMatch(/Удаляем/);
        const csv = await auth(request(app).get(`${api}/events/${event.id}/registrations?format=csv`), organizer);
        const stats = await auth(request(app).get(`${api}/events/${event.id}/stats`), organizer);
        expect([csv.status, stats.status]).toEqual([200, 200]);
        expect(csv.text + JSON.stringify(stats.body)).not.toMatch(/Удаляем|Смена аудитории/);
    });

    it('ограничение базы: у удаленного не может остаться содержимое, у действующего – быть пустым', async () => {
        const { organizer, event } = await setup();
        const a = (await create(event, organizer, info())).body;
        await expect(sequelize.query(`UPDATE announcements SET deleted_at = now(), deleted_by = :u WHERE id = :id`,
            { replacements: { id: a.id, u: organizer.id } })).rejects.toThrow();
        await expect(sequelize.query(`UPDATE announcements SET body = ' ' WHERE id = :id`, { replacements: { id: a.id } })).rejects.toThrow();
    });
});

describe('гонки', () => {
    it('публикация и одновременная отмена мероприятия: либо опубликовано до отмены, либо EVENT_CANCELLED', async () => {
        for (let i = 0; i < 5; i += 1) {
            const { organizer, event } = await setup();
            const [created, cancelled] = await Promise.all([create(event, organizer, info()), cancelEvent(event, organizer)]);
            expect(cancelled.status).toBe(200);
            if (created.status === 201) expect(await notified(created.body.id)).toHaveLength(2);
            else {
                expect(created.body.error.code).toBe('EVENT_CANCELLED');
                expect(await Announcement.count({ where: { eventId: event.id } })).toBe(0);
            }
        }
    });

    it('публикация для ожидающих и одновременная отмена регистрации с продвижением: каждый уведомлен один раз', async () => {
        for (let i = 0; i < 5; i += 1) {
            const { organizer, event, p, x, w } = await setup();
            const [created, cancelled] = await Promise.all([create(event, organizer, forAll()), cancelReg(p.registrationId, p)]);
            expect([created.status, cancelled.status]).toEqual([201, 200]);
            expect((await WaitlistEntry.findByPk(w.entryId)).status).toBe('promoted');
            const users = await notified(created.body.id);
            // w – в аудитории в любом порядке (ожидающий или уже участник); p – только если публикация была раньше отмены
            expect(users.filter((u) => u === String(w.id))).toHaveLength(1);
            expect(users).toContain(String(x.id));
            expect(users.length).toBeGreaterThanOrEqual(2);
            expect(users.length).toBeLessThanOrEqual(3);
        }
    });

    it('публикация для участников и одновременное продвижение: получатели – участники в момент фиксации', async () => {
        for (let i = 0; i < 5; i += 1) {
            const { organizer, event, p, w } = await setup();
            const [created] = await Promise.all([create(event, organizer, info()), cancelReg(p.registrationId, p)]);
            const users = await notified(created.body.id);
            const wActive = await Registration.count({ where: { eventId: event.id, userId: w.id, status: 'registered' } });
            expect(wActive).toBe(1);
            // ровно один из p и w (место одно): p – если публикация раньше, w – если позже
            expect(users.filter((u) => u === String(p.id) || u === String(w.id))).toHaveLength(1);
        }
    });

    it('шесть одновременных публикаций: пять созданы, одна – ANNOUNCEMENT_RATE_LIMIT', async () => {
        const { organizer, event } = await setup();
        const res = await Promise.all(Array.from({ length: 6 }, (_, i) => create(event, organizer, info({ title: `Параллельное ${i}` }))));
        expect(res.map((r) => r.status).sort()).toEqual([201, 201, 201, 201, 201, 409]);
        expect(res.find((r) => r.status === 409).body.error.code).toBe('ANNOUNCEMENT_RATE_LIMIT');
        expect(await Announcement.count({ where: { eventId: event.id } })).toBe(5);
    });

    it('правка и одновременное удаление: итог всегда удалено и стерто; правка – 200 до удаления или 409', async () => {
        for (let i = 0; i < 5; i += 1) {
            const { organizer, event } = await setup();
            const a = (await create(event, organizer, info())).body;
            const [edited, removed] = await Promise.all([patch(a.id, organizer, { body: 'Последняя правка' }), remove(a.id, organizer)]);
            expect(removed.status).toBe(204);
            if (edited.status !== 200) expect([edited.status, edited.body.error.code]).toEqual([409, 'ANNOUNCEMENT_DELETED']);
            const [row] = await select('SELECT title, body, links, deleted_at FROM announcements WHERE id = :id', { id: a.id });
            expect([row.title, row.body, row.links, Boolean(row.deleted_at)]).toEqual(['', '', [], true]);
        }
    });

    it('правка и удаление одновременно с отменой регистрации, продвижением и удалением аккаунта: без взаимной блокировки', async () => {
        const admin = await createAdmin();
        for (let i = 0; i < 5; i += 1) {
            const { organizer, event, p, x, w } = await setup();
            const a = (await create(event, organizer, forAll())).body;
            const b = (await create(event, organizer, info())).body;
            const res = await Promise.all([
                patch(a.id, organizer, { body: 'Правка во время гонки' }),
                remove(b.id, organizer),
                cancelReg(p.registrationId, p),
                deleteAccount(x, admin),
                create(event, organizer, forAll({ title: 'Новое во время гонки' }))
            ]);
            expect(res.map((r) => r.status)).toEqual([200, 204, 200, 204, 201]);
            expect((await WaitlistEntry.findByPk(w.entryId)).status).toBe('promoted');
            // у удаленного аккаунта не осталось уведомлений
            expect(await Notification.count({ where: { userId: x.id } })).toBe(0);
            const [seats] = await select(`SELECT seats_taken, (SELECT count(*)::int FROM registrations r WHERE r.event_id = e.id AND r.status <> 'cancelled') AS active FROM events e WHERE e.id = :id`, { id: event.id });
            expect(seats.seats_taken).toBe(seats.active);
        }
    });

    it('публикация и одновременное удаление аккаунта ожидающего: уведомления удаленному не остаются', async () => {
        const admin = await createAdmin();
        for (let i = 0; i < 5; i += 1) {
            const { organizer, event, w } = await setup();
            const [created, deleted] = await Promise.all([create(event, organizer, forAll()), deleteAccount(w, admin)]);
            expect([created.status, deleted.status]).toEqual([201, 204]);
            expect(await Notification.count({ where: { userId: w.id } })).toBe(0);
        }
    });
});
