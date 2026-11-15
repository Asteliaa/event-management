// К2. Лист ожидания.
// - waitlist_entries – место в очереди на заполненное мероприятие. Порядок – по id (FIFO).
//   status: waiting – ждет; promoted – получил место (registration_id – созданная регистрация);
//   left – вышел сам; closed – очередь закрыта (close_reason: срок записи, начало, отмена мероприятия,
//   удаление аккаунта). Ожидающей может быть только одна запись пары (event_id, user_id) – частичный
//   уникальный индекс; повторная постановка после выхода создает новую строку в конце очереди.
//   consent_at – согласие на автоматическую запись при освобождении места (обязательно).
// - waitlist_answers – ответы на вопросы формы (К1), данные при постановке в очередь. Те же ограничения,
//   что у registration_answers; при продвижении ответы переносятся в registration_answers,
//   при выходе и закрытии очереди удаляются.
// - notifications.type: + waitlist_promoted, waitlist_closed.
// Существующие данные не меняются; откат удаляет только новое.

const OLD_TYPES = ['reminder', 'event_rescheduled', 'event_location_changed', 'event_cancelled', 'registration_cancelled'];
const NEW_TYPES = [...OLD_TYPES, 'waitlist_promoted', 'waitlist_closed'];
const list = (types) => types.map((t) => `'${t}'`).join(', ');

const up = async ({ context: queryInterface }) => {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`CREATE TABLE waitlist_entries (
        id bigserial PRIMARY KEY,
        event_id bigint NOT NULL REFERENCES events (id) ON DELETE CASCADE,
        user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'promoted', 'left', 'closed')),
        consent_at timestamptz NOT NULL,
        form_version integer NOT NULL CHECK (form_version >= 1),
        registration_id bigint REFERENCES registrations (id) ON DELETE SET NULL,
        close_reason text CHECK (close_reason IN ('deadline', 'started', 'event_cancelled', 'account_deleted')),
        ended_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT waitlist_entries_ended_check CHECK ((status = 'waiting') = (ended_at IS NULL)),
        CONSTRAINT waitlist_entries_reason_check CHECK ((status = 'closed') = (close_reason IS NOT NULL)),
        -- регистрация есть только у продвинутой записи (ON DELETE SET NULL – на случай удаления черновика)
        CONSTRAINT waitlist_entries_registration_check CHECK (status = 'promoted' OR registration_id IS NULL),
        -- (id, event_id) – цель составного внешнего ключа из ответов
        CONSTRAINT waitlist_entries_id_event_key UNIQUE (id, event_id)
    )`);
    await q(`CREATE UNIQUE INDEX waitlist_entries_one_waiting ON waitlist_entries (event_id, user_id) WHERE status = 'waiting'`);
    await q(`CREATE INDEX waitlist_entries_queue_idx ON waitlist_entries (event_id, id) WHERE status = 'waiting'`);
    await q('CREATE INDEX waitlist_entries_user_idx ON waitlist_entries (user_id, created_at DESC)');

    await q(`CREATE TABLE waitlist_answers (
        id bigserial PRIMARY KEY,
        entry_id bigint NOT NULL,
        event_id bigint NOT NULL,
        question_id bigint NOT NULL,
        text_value varchar(500),
        option_id varchar(16),
        checked boolean,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT waitlist_answers_entry_fkey FOREIGN KEY (entry_id, event_id)
            REFERENCES waitlist_entries (id, event_id) ON DELETE CASCADE,
        CONSTRAINT waitlist_answers_question_fkey FOREIGN KEY (question_id, event_id)
            REFERENCES registration_questions (id, event_id) ON DELETE CASCADE,
        CONSTRAINT waitlist_answers_unique UNIQUE (entry_id, question_id),
        CONSTRAINT waitlist_answers_one_value CHECK (num_nonnulls(text_value, option_id, checked) = 1),
        CONSTRAINT waitlist_answers_text_check CHECK (text_value IS NULL OR char_length(btrim(text_value)) >= 1)
    )`);
    await q('CREATE INDEX waitlist_answers_question_idx ON waitlist_answers (question_id)');

    await q('ALTER TABLE notifications DROP CONSTRAINT notifications_type_check');
    await q(`ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (${list(NEW_TYPES)}))`);
};

const down = async ({ context: queryInterface }) => {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`DELETE FROM notifications WHERE type IN ('waitlist_promoted', 'waitlist_closed')`);
    await q('ALTER TABLE notifications DROP CONSTRAINT notifications_type_check');
    await q(`ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (${list(OLD_TYPES)}))`);
    await q('DROP TABLE waitlist_answers');
    await q('DROP TABLE waitlist_entries');
};

module.exports = { up, down };
