// Описание диаграмм пояснительной записки (см. build.js)
const { diagram, link, clip, center } = require('./build');

// ---------- 1. Диаграмма вариантов использования (UML 2.5) ----------
function useCases() {
    const d = diagram('01-use-case', 'Диаграмма вариантов использования', 1000, 1320);
    d.node({ type: 'frame', x: 170, y: 16, w: 810, h: 1290, label: '*Платформа мероприятий EventHub*', size: 15 });
    const groups = [
        { actor: 'Гость', cases: [
            ['g1', 'Просматривать каталог\nи карточки мероприятий'],
            ['g2', 'Искать и фильтровать мероприятия'],
            ['g3', 'Добавить мероприятие в календарь (.ics)'],
            ['g4', 'Зарегистрироваться в системе'],
            ['g5', 'Войти в систему'],
            ['g6', 'Восстановить пароль']
        ] },
        { actor: 'Участник', cases: [
            ['u1', 'Записаться на мероприятие'],
            ['u2', 'Отменить регистрацию'],
            ['u3', 'Настроить напоминания'],
            ['u4', 'Получить QR-билет'],
            ['u5', 'Общаться в чате мероприятия'],
            ['u6', 'Просматривать уведомления'],
            ['u7', 'Вести список избранного'],
            ['u8', 'Подтвердить вход по QR-коду\nс телефона']
        ] },
        { actor: 'Организатор', cases: [
            ['o1', 'Создавать и редактировать\nмероприятия'],
            ['o2', 'Публиковать и отменять\nмероприятия'],
            ['o3', 'Публиковать объявления\nи материалы'],
            ['o4', 'Отмечать участников по QR-билету'],
            ['o5', 'Просматривать участников\nи статистику мероприятия']
        ] },
        { actor: 'Администратор', cases: [
            ['a1', 'Управлять пользователями'],
            ['a2', 'Управлять категориями'],
            ['a3', 'Просматривать статистику платформы']
        ] }
    ];
    let y = 56;
    const actors = [];
    for (const g of groups) {
        const top = y;
        for (const [id, label] of g.cases) {
            d.node({ id, type: 'ellipse', x: 240, y, w: 330, h: 44, label, size: 13, color: 'blue' });
            y += 52;
        }
        const mid = (top + y - 52 + 44) / 2;
        const a = d.node({ id: g.actor, type: 'actor', x: 50, y: mid - 45, w: 36, h: 66, label: g.actor, size: 14 });
        actors.push(a);
        for (const [id] of g.cases) {
            const e = d.byId[id];
            // линия заканчивается в левой вершине эллипса: не пересекает соседние варианты
            d.edge({ pts: [[a.x + a.w + 6, a.y + 26], [e.x, e.y + e.h / 2]] });
        }
        y += 34;
    }
    // обобщение акторов: Участник → Гость, Организатор → Участник, Администратор → Организатор
    for (let i = 1; i < actors.length; i += 1) {
        const child = actors[i];
        const parent = actors[i - 1];
        const x = child.x + child.w / 2;
        d.edge({ pts: [[x, child.y - 4], [x, parent.y + parent.h + 30]], end: 'triangle' });
    }
    // расширения
    const ext = [
        ['e1', 'Войти по QR-коду', 'g5', 'g6'],
        ['e2', 'Заполнить регистрационную\nформу мероприятия', 'u1', 'u1'],
        ['e3', 'Встать в лист ожидания', 'u1', 'u2'],
        ['e4', 'Настроить регистрационную\nформу', 'o1', 'o2']
    ];
    for (const [id, label, base, row] of ext) {
        const r = d.byId[row];
        const shift = { e1: 14, e2: 0, e3: 30, e4: 14 }[id];
        const e = d.node({ id, type: 'ellipse', x: 640, y: r.y + shift, w: 310, h: 44, label, size: 13, color: 'yellow' });
        const b = d.byId[base];
        const from = clip(e, center(b));
        const to = clip(b, center(e));
        d.edge({ pts: [from, to], end: 'open', dashed: true, label: '«extend»', lpos: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 - 10], size: 12 });
    }
    return d;
}

// ---------- 2. Физическая архитектура (Docker Compose) ----------
function architecture() {
    const d = diagram('02-architecture', 'Физическая архитектура', 1000, 700);
    const user = d.node({ type: 'box', x: 330, y: 16, w: 340, h: 62, color: 'gray', label: '*Клиент*\nбраузер компьютера или телефона (React SPA)' });
    d.node({ type: 'frame', x: 16, y: 110, w: 968, h: 574, label: '*Сервер: Docker Compose*', size: 14 });
    const nginx = d.node({ type: 'box', x: 330, y: 160, w: 340, h: 76, color: 'green',
        label: '*frontend: nginx 1.27*\nстатика React, прокси /api и /socket.io,\nбалансировка по кругу (round-robin)', size: 13 });
    const b1 = d.node({ type: 'box', x: 190, y: 310, w: 270, h: 76, color: 'blue', label: '*backend, экземпляр 1*\nNode.js 22, Express, Socket.IO\nфоновые задачи', size: 13 });
    const b2 = d.node({ type: 'box', x: 540, y: 310, w: 270, h: 76, color: 'blue', label: '*backend, экземпляр 2*\nNode.js 22, Express, Socket.IO\nфоновые задачи', size: 13 });
    const mig = d.node({ type: 'box', x: 36, y: 310, w: 130, h: 76, color: 'gray', dashed: true, label: '*migrate*\nмиграции,\nразовый запуск', size: 12 });
    const pg = d.node({ type: 'cylinder', x: 50, y: 500, w: 270, h: 116, color: 'yellow', label: '*PostgreSQL 16*\nSQL, порт 5432\nпользователи, мероприятия,\nрегистрации, напоминания;\nadvisory lock фоновых задач', size: 12 });
    const mg = d.node({ type: 'cylinder', x: 365, y: 500, w: 270, h: 116, color: 'orange', label: '*MongoDB 7*\nпорт 27017\nсообщения чата\n(коллекция chat_messages)', size: 12 });
    const rd = d.node({ type: 'cylinder', x: 680, y: 500, w: 270, h: 116, color: 'red', label: '*Redis 7*\nRESP, порт 6379\nPub/Sub адаптера Socket.IO,\nсчетчики лимитов запросов,\nсессии входа по QR-коду', size: 12 });
    d.node({ type: 'text', x: 36, y: 640, w: 900, h: 30, align: 'left', size: 12,
        label: '_Сеть web: frontend и backend; сеть db: backend, migrate и хранилища. Наружу опубликован только порт nginx (80)._' });
    d.edge({ pts: [[500, user.y + user.h], [500, nginx.y]], start: 'block', end: 'block', label: 'HTTPS, WebSocket', lpos: [580, 120] });
    const n1 = [420, nginx.y + nginx.h];
    const n2 = [580, nginx.y + nginx.h];
    d.edge({ pts: [n1, [420, 270], [325, 270], [325, b1.y]], end: 'block' });
    d.edge({ pts: [n2, [580, 270], [675, 270], [675, b2.y]], end: 'block' });
    d.node({ type: 'text', x: 700, y: 256, w: 260, h: 30, size: 12, align: 'left', label: 'HTTP и WebSocket (Socket.IO),\nпоочередно на экземпляры' });
    // каждый экземпляр подключен ко всем трем хранилищам
    [[b1, [250, 325, 400]], [b2, [600, 675, 750]]].forEach(([b, xs], k) => {
        [pg, mg, rd].forEach((db, i) => {
            d.edge({ pts: [[xs[i], b.y + b.h], [db.x + db.w / 2 + (k ? 40 : -40), db.y]], end: 'block' });
        });
    });
    d.edge({ pts: [[mig.x + mig.w / 2, mig.y + mig.h], [mig.x + mig.w / 2, pg.y + 4]], end: 'block', dashed: true });
    return d;
}

// ---------- 3. ER-диаграммы (нотация Crow's Foot) ----------
const ROW = 18;
const entity = (d, id, x, y, w, label, rows) => d.node({
    id, type: 'entity', x, y, w, h: 26 + rows.length * ROW + 4, label, color: 'blue',
    rows: rows.map((r) => { const [key, name, type] = r.split('|'); return { key, name, type }; })
});
// связь: from – сторона «один», to – сторона «много»
function rel(d, a, b, startM, endM, label, { shift = 0, pts, lpos } = {}) {
    const p = pts || link(d.byId[a], d.byId[b], shift);
    const mid = lpos || [(p[0][0] + p.at(-1)[0]) / 2, (p[0][1] + p.at(-1)[1]) / 2];
    d.edge({ pts: p, start: startM, end: endM, label, lpos: mid, size: 11 });
}

function erCore() {
    const d = diagram('03-er-core', 'ER-диаграмма предметной области (ядро)', 1000, 540);
    entity(d, 'cat', 30, 40, 220, 'Категория', ['PK|id|', '|название|', '|цвет|']);
    entity(d, 'ev', 390, 40, 240, 'Мероприятие', ['PK|id|', 'FK|категория|', 'FK|организатор|', '|название|', '|формат|',
        '|статус|', '|начало, окончание|', '|место или ссылка|', '|вместимость|', '|занято мест|']);
    entity(d, 'us', 760, 40, 220, 'Пользователь', ['PK|id|', '|имя|', '|email|', '|хеш пароля|', '|роль|', '|состояние|']);
    entity(d, 'rem', 30, 360, 220, 'Напоминание', ['PK|id|', 'FK|регистрация|', '|за сколько минут|', '|время отправки|', '|статус|']);
    entity(d, 'reg', 390, 360, 240, 'Регистрация', ['PK|id|', 'FK|мероприятие|', 'FK|участник|', '|статус|', '|посещение (чек-ин)|', '|время отметки|']);
    entity(d, 'wl', 760, 360, 220, 'Лист ожидания', ['PK|id (порядок очереди)|', 'FK|мероприятие|', 'FK|пользователь|', '|статус|', '|согласие на запись|']);
    rel(d, 'cat', 'ev', 'ERzeroToOne', 'ERzeroToMany', 'относится к');
    rel(d, 'us', 'ev', 'ERmandOne', 'ERzeroToMany', 'организует');
    rel(d, 'ev', 'reg', 'ERmandOne', 'ERzeroToMany', 'имеет', { shift: -40 });
    rel(d, 'reg', 'rem', 'ERmandOne', 'ERzeroToMany', 'создает', { lpos: [320, 420] });
    rel(d, 'us', 'wl', 'ERmandOne', 'ERzeroToMany', 'ожидает', { shift: 30 });
    rel(d, 'us', 'reg', 'ERmandOne', 'ERzeroToMany', 'записан', { pts: [[810, 178], [810, 300], [560, 300], [560, 360]], lpos: [690, 300] });
    rel(d, 'ev', 'wl', 'ERmandOne', 'ERzeroToMany', 'имеет очередь', { pts: [[630, 230], [700, 230], [700, 470], [760, 470]], lpos: [700, 390] });
    return d;
}

function erFull() {
    const d = diagram('04-er-full', 'ER-диаграмма базы данных PostgreSQL (полная схема)', 1560, 1130);
    const W = 250;
    entity(d, 'prt', 20, 20, W, 'password_reset_tokens', ['PK|id|bigint', 'FK|user_id|bigint', 'UK|token_hash|char(64)', '|expires_at|timestamptz', '|used_at|timestamptz', '|revoked_at|timestamptz']);
    entity(d, 'users', 20, 250, W, 'users', ['PK|id|bigint', '|name|varchar', 'UK|email|varchar', '|password_hash|text', '|role|text', '|city|varchar',
        '|blocked|boolean', '|blocked_at|timestamptz', '|status|text', '|deactivated_at|timestamptz', '|deactivated_by|text', '|deleted_at|timestamptz',
        '|token_version|int', '|email_reminders|boolean']);
    entity(d, 'fav', 340, 20, W, 'favorites', ['PK, FK|user_id|bigint', 'PK, FK|event_id|bigint']);
    entity(d, 'notif', 340, 140, W, 'notifications', ['PK|id|bigint', 'FK|user_id|bigint', '|type|text', 'FK|event_id|bigint', 'FK|registration_id|bigint',
        'FK|reminder_id|bigint', '|payload|jsonb', '|dedup_key|text', '|read_at|timestamptz', '|email_sent_at|timestamptz', '|email_attempts|int',
        '|email_last_error|text', '|email_last_attempt_at|timestamptz']);
    entity(d, 'rem', 340, 440, W, 'reminders', ['PK|id|bigint', 'FK|registration_id|bigint', 'FK|user_id|bigint', 'FK|event_id|bigint', '|offset_minutes|int',
        '|remind_at|timestamptz', '|kind|text', '|status|text', '|cancel_reason|text', '|schedule_version|int', '|sent_at|timestamptz']);
    entity(d, 'ann', 340, 790, W, 'announcements', ['PK|id|bigint', 'FK|event_id|bigint', 'FK|author_id|bigint', '|kind|text', '|audience|text', '|title|varchar',
        '|body|varchar', '|links|jsonb', '|edited_at|timestamptz', '|deleted_at|timestamptz', 'FK|deleted_by|bigint', '|created_at|timestamptz']);
    entity(d, 'ev', 660, 20, W, 'events', ['PK|id|bigint', '|title|varchar', '|description|text', '|type|text', '|status|text', '|timezone|text', 'FK|category_id|bigint',
        'FK|organizer_id|bigint', '|starts_at|timestamptz', '|ends_at|timestamptz', '|capacity|int', '|seats_taken|int', '|registration_open|boolean',
        '|registration_deadline|timestamptz', '|schedule_version|int', '|form_version|int', '|form_locked_at|timestamptz', '|published_at|timestamptz',
        '|cancelled_at|timestamptz', '|cancel_reason|varchar', '|location_city|varchar', '|location_venue|varchar', '|location_online|boolean',
        '|location_url|text', '|tags|text[]']);
    entity(d, 'reg', 660, 560, W, 'registrations', ['PK|id|bigint', 'FK|event_id|bigint', 'FK|user_id|bigint', '|status|text', '|attended|boolean',
        '|attendance_marked_at|timestamptz', 'FK|attendance_marked_by|bigint', '|cancelled_at|timestamptz', '|cancelled_by|text', '|cancel_reason|varchar',
        '|comment|varchar', '|legacy_tickets|smallint']);
    entity(d, 'cat', 1290, 20, W, 'categories', ['PK|id|bigint', 'UK|name|varchar', 'UK|slug|varchar', '|color|char(7)', '|description|varchar']);
    entity(d, 'q', 1290, 180, W, 'registration_questions', ['PK|id|bigint', 'FK|event_id|bigint', '|position|smallint', '|kind|text', '|label|varchar', '|help|varchar',
        '|required|boolean', '|options|jsonb', '|locked_at|timestamptz', '|hidden_at|timestamptz']);
    entity(d, 'ans', 980, 600, W, 'registration_answers', ['PK|id|bigint', 'FK|registration_id|bigint', 'FK|event_id|bigint', 'FK|question_id|bigint',
        '|text_value|varchar', '|option_id|varchar', '|checked|boolean']);
    entity(d, 'wl', 980, 180, W, 'waitlist_entries', ['PK|id|bigint', 'FK|event_id|bigint', 'FK|user_id|bigint', '|status|text', '|consent_at|timestamptz',
        '|form_version|int', 'FK|registration_id|bigint', '|close_reason|text', '|ended_at|timestamptz']);
    entity(d, 'wla', 1290, 600, W, 'waitlist_answers', ['PK|id|bigint', 'FK|entry_id|bigint', 'FK|event_id|bigint', 'FK|question_id|bigint',
        '|text_value|varchar', '|option_id|varchar', '|checked|boolean']);
    const one = 'ERmandOne';
    const opt = 'ERzeroToOne';
    const many = 'ERzeroToMany';
    rel(d, 'users', 'prt', one, many);
    rel(d, 'users', 'fav', one, many, null, { pts: [[270, 260], [290, 260], [290, 51], [340, 51]] });
    rel(d, 'ev', 'fav', one, many);
    rel(d, 'users', 'notif', one, many);
    rel(d, 'ev', 'notif', opt, many);
    rel(d, 'cat', 'ev', opt, many);
    rel(d, 'ev', 'q', one, many, null, { pts: [[910, 150], [1415, 150], [1415, 180]] });
    rel(d, 'ev', 'reg', one, many);
    rel(d, 'reg', 'ans', one, many);
    rel(d, 'q', 'ans', one, many);
    rel(d, 'ev', 'rem', one, many);
    rel(d, 'reg', 'rem', one, many);
    rel(d, 'reg', 'notif', opt, many, null, { pts: [[660, 580], [625, 580], [625, 390], [590, 390]] });
    rel(d, 'rem', 'notif', opt, opt);
    rel(d, 'users', 'rem', one, many);
    rel(d, 'users', 'reg', one, many, 'user_id', { pts: [[200, 532], [200, 1100], [740, 1100], [740, 806]], lpos: [470, 1100] });
    rel(d, 'users', 'reg', opt, many, 'attendance_marked_by', { pts: [[230, 532], [230, 1070], [710, 1070], [710, 806]], lpos: [470, 1070] });
    rel(d, 'users', 'ann', one, many, 'author_id', { pts: [[120, 532], [120, 940], [340, 940]], lpos: [230, 940] });
    rel(d, 'users', 'ann', opt, many, 'deleted_by', { pts: [[90, 532], [90, 990], [340, 990]], lpos: [230, 990] });
    rel(d, 'ev', 'ann', one, many, null, { pts: [[660, 490], [605, 490], [605, 860], [590, 860]] });
    rel(d, 'users', 'ev', one, many, 'organizer_id', { pts: [[270, 275], [310, 275], [310, 120], [660, 120]], lpos: [470, 120] });
    rel(d, 'ev', 'wl', one, many);
    rel(d, 'users', 'wl', one, many, 'user_id', { pts: [[20, 300], [8, 300], [8, 8], [1105, 8], [1105, 180]], lpos: [760, 8] });
    rel(d, 'reg', 'wl', opt, opt, null, { pts: [[890, 560], [890, 540], [1020, 540], [1020, 372]] });
    rel(d, 'wl', 'wla', one, many);
    rel(d, 'q', 'wla', one, many);
    return d;
}

// ---------- 4. Схема аутентификации JWT ----------
function jwtScheme() {
    const d = diagram('05-jwt', 'Схема аутентификации JWT', 1000, 840);
    d.node({ type: 'text', x: 20, y: 10, w: 440, h: 30, label: '*Выдача токена*', size: 15 });
    d.node({ type: 'text', x: 520, y: 10, w: 460, h: 30, label: '*Проверка токена в каждом запросе*', size: 15 });
    const L = 60;
    const a1 = d.node({ type: 'box', x: L, y: 50, w: 360, h: 56, color: 'gray', label: 'Клиент: POST /api/v1/auth/login\n{ email, password }', size: 13 });
    const a2 = d.node({ type: 'box', x: L, y: 140, w: 360, h: 56, color: 'blue', label: 'Сервер: поиск пользователя по email,\nbcrypt.compare(пароль, password_hash)', size: 13 });
    const q1 = d.node({ type: 'rhombus', x: L + 70, y: 226, w: 220, h: 100, color: 'yellow', label: 'Пароль верен,\nучетная запись\nактивна?', size: 13 });
    const e1 = d.node({ type: 'box', x: L - 50, y: 246, w: 80, h: 60, color: 'red', label: '401 или\n403', size: 13 });
    const a3 = d.node({ type: 'box', x: L, y: 360, w: 360, h: 74, color: 'green', label: 'jwt.sign({ id, role, tv }, JWT_SECRET,\n{ expiresIn: \'7d\' }), алгоритм HS256;\nответ { token, user }', size: 13 });
    const a4 = d.node({ type: 'box', x: L, y: 470, w: 360, h: 56, color: 'gray', label: 'Клиент сохраняет токен в localStorage\nи добавляет его к каждому запросу', size: 13 });
    const tok = d.node({ type: 'box', x: 20, y: 580, w: 440, h: 230, color: 'white', rounded: false, size: 13, label:
        '*Структура токена (три части через точку)*\n\nheader: { "alg": "HS256", "typ": "JWT" }\npayload: { "id": "4", "role": "user", "tv": 0,\n                "iat": …, "exp": iat + 7 суток }\nsignature: HMAC-SHA256(header.payload, JWT_SECRET)\n\n_tv – версия токенов пользователя: растет при смене_\n_пароля, роли, блокировке и деактивации,_\n_поэтому ранее выданные токены перестают действовать_' });
    const v = (from, to) => d.edge({ pts: [[from.x + from.w / 2, from.y + from.h], [to.x + to.w / 2, to.y]], end: 'block' });
    v(a1, a2);
    v(a2, q1);
    d.edge({ pts: [[q1.x + q1.w / 2, q1.y + q1.h], [q1.x + q1.w / 2, a3.y]], end: 'block', label: 'да', lpos: [L + 200, 344], lbg: false });
    d.edge({ pts: [[q1.x, q1.y + q1.h / 2], [e1.x + e1.w, q1.y + q1.h / 2]], end: 'block', label: 'нет', lpos: [L + 50, q1.y + q1.h / 2 - 12], lbg: false });
    v(a3, a4);
    const R = 530;
    const b1 = d.node({ type: 'box', x: R, y: 50, w: 400, h: 74, color: 'gray', label: 'Запрос с заголовком\nAuthorization: Bearer <JWT>\n(Socket.IO: auth.token при подключении)', size: 13 });
    d.edge({ pts: [[a4.x + a4.w, a4.y + a4.h / 2], [490, a4.y + a4.h / 2], [490, 87], [R, 87]], end: 'block' });
    const q2 = d.node({ type: 'rhombus', x: R + 80, y: 150, w: 240, h: 96, color: 'yellow', label: 'Подпись верна\nи срок не истек?', size: 13 });
    const b2 = d.node({ type: 'box', x: R, y: 276, w: 400, h: 50, color: 'blue', label: 'Загрузка пользователя из PostgreSQL по id', size: 13 });
    const q3 = d.node({ type: 'rhombus', x: R + 80, y: 350, w: 240, h: 96, color: 'yellow', label: 'Не удален и\ntv = token_version?', size: 13 });
    const q4 = d.node({ type: 'rhombus', x: R + 80, y: 476, w: 240, h: 96, color: 'yellow', label: 'Не заблокирован\nи активен?', size: 13 });
    const b3 = d.node({ type: 'box', x: R, y: 604, w: 400, h: 60, color: 'green', label: 'req.user = { id, email, name, role };\nrequireRole(…) проверяет роль маршрута', size: 13 });
    const b4 = d.node({ type: 'box', x: R, y: 700, w: 400, h: 44, color: 'green', label: 'Обработчик маршрута', size: 13 });
    const r1 = d.node({ type: 'box', x: 885, y: 168, w: 105, h: 60, color: 'red', label: '401\nневерный\nтокен', size: 12 });
    const r2 = d.node({ type: 'box', x: 885, y: 368, w: 105, h: 60, color: 'red', label: '401 сеанс\nзавершен', size: 12 });
    const r3 = d.node({ type: 'box', x: 885, y: 494, w: 105, h: 60, color: 'red', label: '403', size: 12 });
    v(b1, q2);
    const yes = (q, to) => d.edge({ pts: [[q.x + q.w / 2, q.y + q.h], [q.x + q.w / 2, to.y]], end: 'block', label: 'да', lpos: [q.x + q.w / 2 + 18, (q.y + q.h + to.y) / 2], lbg: false });
    const no = (q, r) => d.edge({ pts: [[q.x + q.w, q.y + q.h / 2], [r.x, q.y + q.h / 2]], end: 'block', label: 'нет', lpos: [(q.x + q.w + r.x) / 2, q.y + q.h / 2 - 12], lbg: false });
    yes(q2, b2);
    no(q2, r1);
    v(b2, q3);
    yes(q3, q4);
    no(q3, r2);
    no(q4, r3);
    yes(q4, b3);
    v(b3, b4);
    d.node({ type: 'text', x: R, y: 760, w: 400, h: 60, size: 12, align: 'left',
        label: '_Пользователь читается из базы при каждом запросе: смена роли_\n_и блокировка действуют сразу, без ожидания истечения токена._' });
    void tok;
    return d;
}

// ---------- 5. Последовательность чек-ина по QR-билету ----------
function checkIn() {
    const d = diagram('06-check-in-sequence', 'Диаграмма последовательности: чек-ин по QR-билету', 1130, 960);
    const names = ['Участник\n(телефон)', 'Сканер\nорганизатора', 'Backend,\nэкземпляр A', 'PostgreSQL', 'Redis', 'Backend,\nэкземпляр B', 'Другой сканер\nорганизатора'];
    const colors = ['gray', 'gray', 'blue', 'yellow', 'red', 'blue', 'gray'];
    const X = names.map((_, i) => 80 + i * 160);
    names.forEach((label, i) => d.node({ type: 'lifeline', x: X[i] - 65, y: 16, w: 130, h: 930, label, color: colors[i] }));
    const act = (i, y1, y2) => d.node({ type: 'activation', x: X[i] - 6, y: y1, w: 12, h: y2 - y1 });
    act(2, 92, 196);
    act(2, 262, 900);
    act(3, 112, 150);
    act(3, 420, 460);
    act(3, 700, 740);
    act(5, 790, 850);
    const msg = (from, to, y, label, ret = false) => {
        const dir = Math.sign(X[to] - X[from]);
        d.edge({ pts: [[X[from] + dir * 6, y], [X[to] - dir * 6, y]], end: ret ? 'open' : 'block', dashed: ret,
            label, lpos: [(X[from] + X[to]) / 2, y - 11], size: 11, lbg: false });
    };
    msg(0, 2, 96, '1: GET /registrations/:id/ticket');
    msg(2, 3, 116, '2: регистрация и мероприятие');
    msg(3, 2, 146, 'строки', true);
    msg(2, 0, 190, '3: 200 { token: EH1.…, qr: SVG }', true);
    d.node({ type: 'text', x: X[2] + 14, y: 196, w: 210, h: 30, size: 11, align: 'left', label: '_токен подписан HMAC-SHA256,_\n_без личных данных_' });
    msg(0, 1, 246, '4: QR-код с экрана (камера)');
    msg(1, 2, 266, '5: POST /events/:id/check-in { token }');
    d.node({ type: 'text', x: X[2] + 14, y: 278, w: 200, h: 34, size: 11, align: 'left', bg: true, label: '6: проверка подписи, срока\nи мероприятия билета' });
    d.node({ type: 'fragment', x: 150, y: 320, w: 300, h: 64, label: 'alt' });
    d.node({ type: 'text', x: 200, y: 324, w: 250, h: 18, size: 11, align: 'left', label: '[подпись, срок или мероприятие неверны]' });
    msg(2, 1, 370, '422 TICKET_INVALID / EXPIRED / WRONG_EVENT', true);
    msg(2, 3, 424, '7: BEGIN; SELECT … FOR UPDATE');
    msg(3, 2, 456, 'регистрация', true);
    d.node({ type: 'fragment', x: 150, y: 480, w: 960, h: 440, label: 'alt' });
    d.node({ type: 'text', x: 200, y: 484, w: 420, h: 18, size: 11, align: 'left', label: '[регистрация отменена или окно отметки закрыто]' });
    msg(2, 1, 530, '409 REGISTRATION_CANCELLED / CHECKIN_NOT_OPEN', true);
    d.node({ type: 'hline', x: 150, y: 545, w: 960, h: 10 });
    d.node({ type: 'text', x: 160, y: 558, w: 300, h: 18, size: 11, align: 'left', label: '[участник уже отмечен]' });
    msg(2, 1, 604, '200 { status: alreadyCheckedIn, checkedInAt }', true);
    d.node({ type: 'hline', x: 150, y: 625, w: 960, h: 10 });
    d.node({ type: 'text', x: 160, y: 638, w: 300, h: 18, size: 11, align: 'left', label: '[иначе]' });
    msg(2, 3, 704, '8: UPDATE attended = true; COMMIT');
    msg(3, 2, 736, 'OK', true);
    msg(2, 4, 776, '9: PUBLISH checkin:new');
    msg(4, 5, 796, '10: сообщение канала');
    msg(5, 6, 836, '11: checkin:new { arrived, registered }');
    msg(2, 1, 880, '12: 200 { status: checkedIn, participant, arrived }', true);
    d.node({ type: 'text', x: 470, y: 846, w: 330, h: 18, size: 11, align: 'left', label: '_сканеры экземпляра A получают checkin:new напрямую_' });
    return d;
}

module.exports = [useCases, architecture, erCore, erFull, jwtScheme, checkIn];
