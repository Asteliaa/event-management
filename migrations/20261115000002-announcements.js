// К3. Объявления и ссылки на материалы.
// - announcements – объявления организатора мероприятия: info (обычное) и materials (материалы: текст и 1–5 ссылок).
//   audience: participants – активные участники; participants_and_waiting – еще ожидающие в листе ожидания (у materials
//   только participants). Тип и аудитория неизменяемы. links – [{ url, label }], url – нормализованный https-адрес.
//   Удаление мягкое и без восстановления: deleted_at + deleted_by, заголовок, текст и ссылки стираются (CHECK).
// - notifications.type: + announcement (payload – только id объявления и тип).
// Существующие данные не меняются; откат удаляет только новое.

const OLD_TYPES = ['reminder', 'event_rescheduled', 'event_location_changed', 'event_cancelled', 'registration_cancelled',
    'waitlist_promoted', 'waitlist_closed'];
const NEW_TYPES = [...OLD_TYPES, 'announcement'];
const list = (types) => types.map((t) => `'${t}'`).join(', ');

const up = async ({ context: queryInterface }) => {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`CREATE TABLE announcements (
        id bigserial PRIMARY KEY,
        event_id bigint NOT NULL REFERENCES events (id) ON DELETE CASCADE,
        author_id bigint NOT NULL REFERENCES users (id),
        kind text NOT NULL CHECK (kind IN ('info', 'materials')),
        audience text NOT NULL CHECK (audience IN ('participants', 'participants_and_waiting')),
        title varchar(120) NOT NULL,
        body varchar(2000) NOT NULL,
        links jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(links) = 'array'),
        edited_at timestamptz,
        deleted_at timestamptz,
        deleted_by bigint REFERENCES users (id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT announcements_materials_audience_check CHECK (kind <> 'materials' OR audience = 'participants'),
        -- действующее объявление заполнено; у удаленного содержимое стерто
        CONSTRAINT announcements_content_check CHECK (
            (deleted_at IS NULL AND char_length(btrim(title)) >= 3 AND char_length(btrim(body)) >= 1
                AND jsonb_array_length(links) <= 5 AND (kind <> 'materials' OR jsonb_array_length(links) >= 1))
            OR (deleted_at IS NOT NULL AND title = '' AND body = '' AND links = '[]'::jsonb)),
        CONSTRAINT announcements_deleted_check CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
    )`);
    await q('CREATE INDEX announcements_event_idx ON announcements (event_id, created_at DESC, id DESC) WHERE deleted_at IS NULL');
    // частотный лимит считает все созданные, включая удаленные
    await q('CREATE INDEX announcements_event_created_idx ON announcements (event_id, created_at)');

    await q('ALTER TABLE notifications DROP CONSTRAINT notifications_type_check');
    await q(`ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (${list(NEW_TYPES)}))`);
};

const down = async ({ context: queryInterface }) => {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`DELETE FROM notifications WHERE type = 'announcement'`);
    await q('ALTER TABLE notifications DROP CONSTRAINT notifications_type_check');
    await q(`ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (${list(OLD_TYPES)}))`);
    await q('DROP TABLE announcements');
};

module.exports = { up, down };
