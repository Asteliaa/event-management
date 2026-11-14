// К1. Вопросы регистрационной формы.
// - registration_questions – вопросы мероприятия: короткий текст, выбор одного варианта, флажок подтверждения.
//   options – варианты выбора [{ id, label }] со стабильными id. hidden_at – вопрос скрыт (окончательно):
//   его больше не задают, прежние ответы остаются. locked_at – структура вопроса зафиксирована
//   (первой регистрацией мероприятия; вопрос, добавленный после нее, – сразу при создании;
//   не снимается при отменах и очистке ответов).
// - registration_answers – ответы участника: ровно одно значение (текст, id варианта или флажок, false – тоже значение).
// - events.form_version – версия набора вопросов: растет при любом изменении, запись проверяет ее в транзакции.
// - events.form_locked_at – первая регистрация мероприятия: после нее новые вопросы только необязательные.
// Существующие данные не меняются; откат удаляет только новое.

const up = async ({ context: queryInterface }) => {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`ALTER TABLE events
        ADD COLUMN form_version integer NOT NULL DEFAULT 1 CHECK (form_version >= 1),
        ADD COLUMN form_locked_at timestamptz`);
    // у мероприятий, где уже есть регистрации, форма считается зафиксированной с первой из них
    await q(`UPDATE events e SET form_locked_at = r.first
             FROM (SELECT event_id, min(created_at) AS first FROM registrations GROUP BY event_id) r
             WHERE r.event_id = e.id`);

    await q(`CREATE TABLE registration_questions (
        id bigserial PRIMARY KEY,
        event_id bigint NOT NULL REFERENCES events (id) ON DELETE CASCADE,
        position smallint NOT NULL DEFAULT 0,
        kind text NOT NULL CHECK (kind IN ('text', 'choice', 'checkbox')),
        label varchar(200) NOT NULL CHECK (char_length(btrim(label)) >= 3),
        help varchar(300) NOT NULL DEFAULT '',
        required boolean NOT NULL DEFAULT false,
        options jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(options) = 'array'),
        locked_at timestamptz,
        hidden_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT registration_questions_kind_options_check CHECK (
            (kind = 'choice' AND jsonb_array_length(options) BETWEEN 2 AND 10)
            OR (kind <> 'choice' AND jsonb_array_length(options) = 0)),
        -- (id, event_id) – цель составного внешнего ключа из ответов
        CONSTRAINT registration_questions_id_event_key UNIQUE (id, event_id)
    )`);
    await q('CREATE INDEX registration_questions_event_idx ON registration_questions (event_id, position, id)');

    // (id, event_id) регистрации – чтобы ответ нельзя было привязать к вопросу другого мероприятия
    await q('ALTER TABLE registrations ADD CONSTRAINT registrations_id_event_key UNIQUE (id, event_id)');

    await q(`CREATE TABLE registration_answers (
        id bigserial PRIMARY KEY,
        registration_id bigint NOT NULL,
        event_id bigint NOT NULL,
        question_id bigint NOT NULL,
        text_value varchar(500),
        option_id varchar(16),
        checked boolean,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT registration_answers_registration_fkey FOREIGN KEY (registration_id, event_id)
            REFERENCES registrations (id, event_id) ON DELETE CASCADE,
        CONSTRAINT registration_answers_question_fkey FOREIGN KEY (question_id, event_id)
            REFERENCES registration_questions (id, event_id) ON DELETE CASCADE,
        CONSTRAINT registration_answers_unique UNIQUE (registration_id, question_id),
        CONSTRAINT registration_answers_one_value CHECK (num_nonnulls(text_value, option_id, checked) = 1),
        CONSTRAINT registration_answers_text_check CHECK (text_value IS NULL OR char_length(btrim(text_value)) >= 1)
    )`);
    await q('CREATE INDEX registration_answers_question_idx ON registration_answers (question_id)');
};

const down = async ({ context: queryInterface }) => {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q('DROP TABLE registration_answers');
    await q('ALTER TABLE registrations DROP CONSTRAINT registrations_id_event_key');
    await q('DROP TABLE registration_questions');
    await q('ALTER TABLE events DROP COLUMN form_locked_at, DROP COLUMN form_version');
};

module.exports = { up, down };
