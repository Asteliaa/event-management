// Чат хранится только в MongoDB (коллекция chat_messages), прежняя таблица messages в PostgreSQL больше не нужна.
// up удаляет таблицу вместе с данными (новые сообщения в нее не писались с перехода на две базы).
// down создает таблицу заново со схемой, которая была до этой миграции (начальная схема + deleted_at), без данных.

const up = async ({ context: queryInterface }) => {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS messages');
};

const down = async ({ context: queryInterface }) => {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`
        CREATE TABLE messages (
            id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            event_id   bigint       NOT NULL REFERENCES events (id) ON DELETE CASCADE,
            -- при удалении пользователя его сообщения остаются в истории (с сохраненным именем автора)
            user_id    bigint       REFERENCES users (id) ON DELETE SET NULL,
            author     varchar(80)  NOT NULL,
            text       varchar(500) NOT NULL CHECK (length(btrim(text)) > 0),
            created_at timestamptz  NOT NULL DEFAULT now(),
            deleted_at timestamptz
        )`);
    await q('CREATE INDEX messages_event_created_idx ON messages (event_id, created_at DESC, id DESC)');
};

module.exports = { up, down };
