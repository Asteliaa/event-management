// Миграции этапа Б на данных этапа А: схема откатывается до состояния этапа А,
// заполняется данными в прежнем формате (несколько билетов в регистрации, свои напоминания без регистрации),
// затем миграции применяются снова и проверяется преобразование
const { QueryTypes } = require('sequelize');
const { useTestDB } = require('./helpers');
const { sequelize } = require('../src/models');
const migrator = require('../src/db/migrator');

// до useTestDB: хуки afterAll выполняются в порядке объявления, соединение закрывается последним
afterAll(async () => {
    // на случай ошибки посередине: схема возвращается к последней версии для остальных тестов
    await migrator.up();
});
useTestDB();

const B1 = '20261112000001-organizer-and-single-seat-registrations.js';
const select = (sql) => sequelize.query(sql, { type: QueryTypes.SELECT });
const q = (sql) => sequelize.query(sql);

const seedStageA = async () => {
    await q(`INSERT INTO users (name, email, password_hash) VALUES
        ('Анна', 'anna@demo.eventhub.local', 'x'), ('Иван', 'ivan@demo.eventhub.local', 'x')`);
    await q(`INSERT INTO users (name, email, password_hash, blocked) VALUES ('Петр', 'petr@demo.eventhub.local', 'x', true)`);
    await q(`INSERT INTO events (title, type, starts_at, capacity, seats_taken) VALUES
        ('Конференция', 'conference', now() + interval '10 days', 10, 4),
        ('Вебинар', 'webinar', now() + interval '5 days', NULL, 0)`);
    // Анна: 3 билета на конференцию; Иван: 1 билет, потом отменил (места освобождены)
    await q(`INSERT INTO registrations (event_id, user_id, tickets, status) VALUES
        (1, 1, 3, 'registered'), (1, 2, 1, 'registered'), (2, 2, 2, 'cancelled')`);
    await q(`INSERT INTO reminders (user_id, event_id, offset_minutes, remind_at, kind, status) VALUES
        (1, 1, 1440, now() + interval '9 days', 'auto', 'pending'),
        (2, 2, 60, now() + interval '5 days' - interval '1 hour', 'custom', 'pending'),
        (2, 1, 60, now() - interval '1 day', 'custom', 'sent')`);
    await q(`UPDATE reminders SET sent_at = now() - interval '1 day', read_at = now() WHERE status = 'sent'`);
};

describe('Миграции этапа Б на данных этапа А', () => {
    it('Б1–Б3: мультибилетные регистрации: одна регистрация – одно место, число билетов сохранено, откат восстанавливает', async () => {
        await migrator.down({ to: B1 });
        await seedStageA();
        await migrator.up();

        expect(await select('SELECT id::int, legacy_tickets, status, cancelled_at IS NOT NULL AS cancelled FROM registrations ORDER BY id'))
            .toEqual([
                { id: 1, legacy_tickets: 3, status: 'registered', cancelled: false },
                { id: 2, legacy_tickets: 1, status: 'registered', cancelled: false },
                { id: 3, legacy_tickets: 2, status: 'cancelled', cancelled: true }
            ]);
        // счетчик: было 4 билета, стало 2 активные регистрации
        expect(await select('SELECT id::int, seats_taken FROM events ORDER BY id'))
            .toEqual([{ id: 1, seats_taken: 2 }, { id: 2, seats_taken: 0 }]);
        // напоминания привязаны к активной регистрации; свое напоминание без регистрации отменено, отправленное сохранено
        expect(await select(`SELECT user_id::int, event_id::int, registration_id::int, status, cancel_reason
                             FROM reminders ORDER BY id`))
            .toEqual([
                { user_id: 1, event_id: 1, registration_id: 1, status: 'pending', cancel_reason: null },
                { user_id: 2, event_id: 2, registration_id: null, status: 'cancelled', cancel_reason: 'no_registration' },
                { user_id: 2, event_id: 1, registration_id: 2, status: 'sent', cancel_reason: null }
            ]);

        // Б2: пояс существующих мероприятий, отметка публикации, история отправленных напоминаний
        expect(await select(`SELECT status, timezone, schedule_version, published_at IS NOT NULL AS published FROM events ORDER BY id`))
            .toEqual([
                { status: 'published', timezone: 'Europe/Minsk', schedule_version: 1, published: true },
                { status: 'published', timezone: 'Europe/Minsk', schedule_version: 1, published: true }
            ]);
        expect(await select(`SELECT user_id::int, type, reminder_id::int, dedup_key, read_at IS NOT NULL AS read FROM notifications`))
            .toEqual([{ user_id: 2, type: 'reminder', reminder_id: 3, dedup_key: 'reminder:3:v1', read: true }]);

        // Б3: все существующие аккаунты активны, блокировка сохранена с отметкой времени
        expect(await select(`SELECT status, blocked, blocked_at IS NOT NULL AS blocked_at, token_version FROM users ORDER BY id`))
            .toEqual([
                { status: 'active', blocked: false, blocked_at: false, token_version: 0 },
                { status: 'active', blocked: false, blocked_at: false, token_version: 0 },
                { status: 'active', blocked: true, blocked_at: true, token_version: 0 }
            ]);

        // откат возвращает прежний формат без потерь
        // (обезличенный аккаунт получает служебный адрес, так как до Б3 email обязателен)
        await q(`UPDATE users SET status = 'deleted', deleted_at = now(), email = NULL, name = 'Удаленный пользователь' WHERE id = 3`);
        await migrator.down({ to: B1 });
        expect(await select('SELECT tickets FROM registrations ORDER BY id')).toEqual([{ tickets: 3 }, { tickets: 1 }, { tickets: 2 }]);
        expect(await select('SELECT seats_taken FROM events ORDER BY id')).toEqual([{ seats_taken: 4 }, { seats_taken: 0 }]);
        expect(await select(`SELECT status, read_at IS NOT NULL AS read FROM reminders ORDER BY id`))
            .toEqual([{ status: 'pending', read: false }, { status: 'pending', read: false }, { status: 'sent', read: true }]);
        expect(await select('SELECT email FROM users WHERE id = 3')).toEqual([{ email: 'deleted-3@invalid.local' }]);
        await migrator.up();
    });
});

describe('Миграция посещения (завершение функциональных сценариев)', () => {
    const ATT = '20261113000001-attendance-and-cancel-reason.js';
    it('статус attended переносится в отметку посещения, откат возвращает его', async () => {
        await migrator.down({ to: ATT });
        await q(`INSERT INTO users (name, email, password_hash) VALUES ('Анна', 'anna@demo.eventhub.local', 'x')`);
        await q(`INSERT INTO events (title, type, status, timezone, starts_at, ends_at) VALUES
            ('Прошедшее', 'meeting', 'published', 'Europe/Minsk', now() - interval '2 days', now() - interval '1 day')`);
        const [[{ id: userId }]] = await q('SELECT id FROM users');
        const [[{ id: eventId }]] = await q('SELECT id FROM events');
        await q(`INSERT INTO registrations (event_id, user_id, status) VALUES (${eventId}, ${userId}, 'attended')`);

        await migrator.up();
        const [after] = await select('SELECT status, attended, attendance_marked_at IS NOT NULL AS marked FROM registrations');
        expect(after).toEqual({ status: 'registered', attended: true, marked: true });
        await expect(q(`UPDATE registrations SET status = 'attended'`)).rejects.toThrow();

        await migrator.down({ to: ATT });
        const [back] = await select('SELECT status FROM registrations');
        expect(back.status).toBe('attended');
        await q('TRUNCATE registrations, events, users RESTART IDENTITY CASCADE');
        await migrator.up();
    });
});

describe('Миграция листа ожидания (К2)', () => {
    const K2 = '20261115000001-waitlist.js';
    it('применяется на существующих данных без изменений, ограничения действуют, откат удаляет только новое', async () => {
        await migrator.down({ to: K2 });
        expect(await select(`SELECT to_regclass('waitlist_entries') AS t`)).toEqual([{ t: null }]);
        await q(`INSERT INTO users (name, email, password_hash) VALUES ('Анна', 'anna@demo.eventhub.local', 'x'), ('Иван', 'ivan@demo.eventhub.local', 'x')`);
        await q(`INSERT INTO events (title, type, status, timezone, starts_at, ends_at, capacity, seats_taken) VALUES
            ('Семинар', 'meeting', 'published', 'Europe/Minsk', now() + interval '5 days', now() + interval '6 days', 1, 1)`);
        await q(`INSERT INTO registrations (event_id, user_id) VALUES (1, 1)`);
        await q(`INSERT INTO notifications (user_id, type, dedup_key) VALUES (1, 'reminder', 'r:1')`);
        await expect(q(`INSERT INTO notifications (user_id, type, dedup_key) VALUES (1, 'waitlist_promoted', 'w:1')`)).rejects.toThrow();

        await migrator.up();
        expect(await select('SELECT count(*)::int AS n FROM registrations')).toEqual([{ n: 1 }]);
        expect(await select('SELECT seats_taken FROM events')).toEqual([{ seats_taken: 1 }]);
        await q(`INSERT INTO waitlist_entries (event_id, user_id, consent_at, form_version) VALUES (1, 2, now(), 1)`);
        // вторая ожидающая запись той же пары, согласие без даты, promoted без регистрации – отклоняются
        await expect(q(`INSERT INTO waitlist_entries (event_id, user_id, consent_at, form_version) VALUES (1, 2, now(), 1)`)).rejects.toThrow();
        await expect(q(`INSERT INTO waitlist_entries (event_id, user_id, form_version) VALUES (1, 1, 1)`)).rejects.toThrow();
        await expect(q(`UPDATE waitlist_entries SET status = 'closed', ended_at = now()`)).rejects.toThrow();
        await expect(q(`UPDATE waitlist_entries SET status = 'left'`)).rejects.toThrow();
        await q(`INSERT INTO notifications (user_id, type, dedup_key) VALUES (2, 'waitlist_promoted', 'w:1')`);

        await migrator.down({ to: K2 });
        expect(await select(`SELECT to_regclass('waitlist_entries') AS t`)).toEqual([{ t: null }]);
        expect(await select('SELECT type FROM notifications')).toEqual([{ type: 'reminder' }]);
        expect(await select('SELECT count(*)::int AS n FROM registrations')).toEqual([{ n: 1 }]);
        await q('TRUNCATE notifications, registrations, events, users RESTART IDENTITY CASCADE');
        await migrator.up();
    });
});

describe('Миграция объявлений (К3)', () => {
    const K3 = '20261115000002-announcements.js';
    it('применяется на данных К2 без изменений, ограничения действуют, откат удаляет только новое', async () => {
        await migrator.down({ to: K3 });
        expect(await select(`SELECT to_regclass('announcements') AS t`)).toEqual([{ t: null }]);
        await q(`INSERT INTO users (name, email, password_hash) VALUES ('Анна', 'anna@demo.eventhub.local', 'x'), ('Иван', 'ivan@demo.eventhub.local', 'x')`);
        await q(`INSERT INTO events (title, type, status, timezone, starts_at, ends_at, capacity, seats_taken) VALUES
            ('Семинар', 'meeting', 'published', 'Europe/Minsk', now() + interval '5 days', now() + interval '6 days', 1, 1)`);
        await q(`INSERT INTO registrations (event_id, user_id) VALUES (1, 1)`);
        await q(`INSERT INTO waitlist_entries (event_id, user_id, consent_at, form_version) VALUES (1, 2, now(), 1)`);
        await q(`INSERT INTO notifications (user_id, type, dedup_key) VALUES (2, 'waitlist_promoted', 'w:1')`);
        await expect(q(`INSERT INTO notifications (user_id, type, dedup_key) VALUES (1, 'announcement', 'announcement:1')`)).rejects.toThrow();

        await migrator.up();
        expect(await select('SELECT count(*)::int AS n FROM waitlist_entries')).toEqual([{ n: 1 }]);
        await q(`INSERT INTO announcements (event_id, author_id, kind, audience, title, body) VALUES (1, 1, 'info', 'participants', 'Заголовок', 'Текст')`);
        // материалы без ссылок, материалы для ожидающих, удаленное с содержимым, удаление без автора – отклоняются
        await expect(q(`INSERT INTO announcements (event_id, author_id, kind, audience, title, body) VALUES (1, 1, 'materials', 'participants', 'Слайды', 'Текст')`)).rejects.toThrow();
        await expect(q(`INSERT INTO announcements (event_id, author_id, kind, audience, title, body, links) VALUES (1, 1, 'materials', 'participants_and_waiting', 'Слайды', 'Текст', '[{"url":"https://a.example.com","label":"A"}]')`)).rejects.toThrow();
        await expect(q(`UPDATE announcements SET deleted_at = now(), deleted_by = 1`)).rejects.toThrow();
        await expect(q(`UPDATE announcements SET deleted_at = now(), title = '', body = ''`)).rejects.toThrow();
        await q(`INSERT INTO notifications (user_id, type, event_id, payload, dedup_key) VALUES (1, 'announcement', 1, '{"announcement":"1","kind":"info"}', 'announcement:1')`);

        await migrator.down({ to: K3 });
        expect(await select(`SELECT to_regclass('announcements') AS t`)).toEqual([{ t: null }]);
        expect(await select('SELECT type FROM notifications')).toEqual([{ type: 'waitlist_promoted' }]);
        expect(await select('SELECT count(*)::int AS n FROM waitlist_entries')).toEqual([{ n: 1 }]);
        await q('TRUNCATE notifications, waitlist_entries, registrations, events, users RESTART IDENTITY CASCADE');
        await migrator.up();
    });
});

describe('Миграция удаления таблицы messages', () => {
    const M = '20261201000001-drop-messages-table.js';
    const exists = async () => (await select(`SELECT to_regclass('public.messages') IS NOT NULL AS e`))[0].e;

    it('up удаляет таблицу, down создает ее заново со старой схемой без данных, повторный up удаляет', async () => {
        expect(await exists()).toBe(false);

        await migrator.down({ to: M });
        expect(await exists()).toBe(true);
        expect(await select(`SELECT column_name, is_nullable FROM information_schema.columns
                             WHERE table_name = 'messages' ORDER BY ordinal_position`))
            .toEqual([
                { column_name: 'id', is_nullable: 'NO' },
                { column_name: 'event_id', is_nullable: 'NO' },
                { column_name: 'user_id', is_nullable: 'YES' },
                { column_name: 'author', is_nullable: 'NO' },
                { column_name: 'text', is_nullable: 'NO' },
                { column_name: 'created_at', is_nullable: 'NO' },
                { column_name: 'deleted_at', is_nullable: 'YES' }
            ]);
        expect(await select('SELECT count(*)::int AS n FROM messages')).toEqual([{ n: 0 }]);
        expect(await select(`SELECT indexname FROM pg_indexes WHERE tablename = 'messages' ORDER BY indexname`))
            .toEqual([{ indexname: 'messages_event_created_idx' }, { indexname: 'messages_pkey' }]);
        // ограничения прежней схемы действуют: пустой текст и несуществующее мероприятие отклоняются
        await q(`INSERT INTO users (name, email, password_hash) VALUES ('Анна', 'anna@demo.eventhub.local', 'x')`);
        await q(`INSERT INTO events (title, type, status, timezone, starts_at, ends_at) VALUES
            ('Событие', 'meeting', 'published', 'Europe/Minsk', now() + interval '5 days', now() + interval '6 days')`);
        await q(`INSERT INTO messages (event_id, user_id, author, text) VALUES (1, 1, 'Анна', 'Привет')`);
        await expect(q(`INSERT INTO messages (event_id, author, text) VALUES (1, 'Анна', '   ')`)).rejects.toThrow();
        await expect(q(`INSERT INTO messages (event_id, author, text) VALUES (999, 'Анна', 'Привет')`)).rejects.toThrow();
        await q('TRUNCATE events, users RESTART IDENTITY CASCADE');

        await migrator.up();
        expect(await exists()).toBe(false);
    });
});

describe('Миграция email-напоминаний', () => {
    const E = '20261201000002-email-reminders.js';
    const columns = async (table) => (await select(`SELECT column_name FROM information_schema.columns WHERE table_name = '${table}'`)).map((c) => c.column_name);

    it('up добавляет поля outbox и настройку, существующие данные сохраняются; down удаляет только новое', async () => {
        const notif = ['email_sent_at', 'email_attempts', 'email_last_error', 'email_last_attempt_at'];
        expect(await columns('notifications')).toEqual(expect.arrayContaining(notif));
        expect(await columns('users')).toContain('email_reminders');

        await migrator.down({ to: E });
        expect(await columns('notifications')).not.toEqual(expect.arrayContaining(['email_sent_at']));
        expect(await columns('users')).not.toContain('email_reminders');
        expect(await select(`SELECT to_regclass('public.notifications_email_pending_idx') AS i`)).toEqual([{ i: null }]);
        await q(`INSERT INTO users (name, email, password_hash) VALUES ('Анна', 'anna@demo.eventhub.local', 'x')`);
        await q(`INSERT INTO notifications (user_id, type, dedup_key) VALUES (1, 'reminder', 'r:1')`);

        await migrator.up();
        // существующие пользователи получают настройку «да», у уведомлений нет попыток и отметки отправки
        expect(await select('SELECT email_reminders FROM users')).toEqual([{ email_reminders: true }]);
        expect(await select('SELECT email_sent_at, email_attempts, email_last_error, email_last_attempt_at FROM notifications'))
            .toEqual([{ email_sent_at: null, email_attempts: 0, email_last_error: null, email_last_attempt_at: null }]);
        await expect(q(`UPDATE notifications SET email_attempts = -1`)).rejects.toThrow();
        expect(await select(`SELECT indexname FROM pg_indexes WHERE indexname = 'notifications_email_pending_idx'`)).toHaveLength(1);

        await q('TRUNCATE notifications, users RESTART IDENTITY CASCADE');
    });
});
