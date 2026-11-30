# Архитектура EventHub: PostgreSQL и MongoDB

Приложение использует две базы данных одновременно. **PostgreSQL** (реляционная) хранит все основные данные и является единственным источником истины о пользователях, мероприятиях, участии и правах доступа. **MongoDB** (нереляционная, документная) хранит только сообщения чата мероприятий – данные, которые только добавляются, читаются по одному мероприятию и не участвуют в транзакциях с местами, очередью или уведомлениями.

## Схема компонентов

```mermaid
flowchart LR
    subgraph Client["Браузер: React SPA"]
        UI["Страницы и компоненты"]
        Chat["EventChat<br/>clientMsgId, chat:status"]
    end

    subgraph Server["Node.js: Express + Socket.IO"]
        REST["REST API /api/v1<br/>маршруты → Zod → контроллеры"]
        WS["Socket.IO<br/>авторизация JWT, комнаты event:id"]
        Services["Сервисы: мероприятия, регистрации,<br/>лист ожидания, объявления, аккаунт"]
        ChatSvc["chat.service<br/>права, история, отправка,<br/>обезличивание, сверка"]
        Jobs["Планировщики<br/>напоминания, сверка чата"]
        Health["/health<br/>db + mongo"]
    end

    PG[("PostgreSQL<br/>14 таблиц: users, events, registrations,<br/>waitlist, вопросы и ответы, reminders,<br/>notifications, announcements…")]
    MG[("MongoDB<br/>chat_messages")]

    UI -- HTTP --> REST
    Chat -- WebSocket --> WS
    REST --> Services
    WS --> ChatSvc
    Services -- "Sequelize, транзакции" --> PG
    ChatSvc -- "права доступа, статус автора и мероприятия" --> PG
    ChatSvc -- "Mongoose: сообщения" --> MG
    Services -- "после фиксации: удаление аккаунта или черновика" --> ChatSvc
    Jobs --> PG
    Jobs -- "сверка с PostgreSQL" --> MG
    Health --> PG
    Health -.-> MG
```

## Где какие данные

| Группа данных | База | Единственный источник истины |
|---|---|---|
| Пользователи, роли, состояния аккаунта, токены восстановления | PostgreSQL | PostgreSQL |
| Категории, мероприятия, расписание, места | PostgreSQL | PostgreSQL |
| Регистрации, лист ожидания, вопросы и ответы формы (К1–К2) | PostgreSQL | PostgreSQL |
| Напоминания, уведомления, избранное | PostgreSQL | PostgreSQL |
| Объявления и ссылки на материалы (К3) | PostgreSQL | PostgreSQL |
| Права доступа к чату | вычисляются по PostgreSQL | PostgreSQL |
| Сообщения чата | MongoDB, `chat_messages` | MongoDB (автор и мероприятие – PostgreSQL) |

ER PostgreSQL и структура коллекции – [er.md](er.md).

## Отправка сообщения

```mermaid
sequenceDiagram
    participant C as Клиент
    participant S as Socket.IO
    participant P as PostgreSQL
    participant M as MongoDB
    C->>S: chat:message { eventId, text, clientMsgId }
    S->>P: права: мероприятие, участие, роль
    alt MongoDB недоступна
        S-->>C: { ok: false, unavailable: true }
    else доступна
        S->>M: найти по (eventId, userId, clientMsgId)
        alt уже сохранено
            S-->>C: { ok: true, duplicate: true } (без рассылки)
        else новое
            S->>M: insert (уникальный индекс защищает от одновременного повтора)
            S->>P: автор не удален? мероприятие то же?
            alt удалены во время записи
                S->>M: обезличить или удалить
                S-->>C: { ok: false, revoked: true }
            else
                S-->>C: { ok: true, message }
                S-->>C: chat:message остальным в комнате
            end
        end
    end
```

## Согласованность без общей транзакции

1. Изменение, затрагивающее обе базы, сначала фиксируется в PostgreSQL, затем применяется к MongoDB.
2. Ошибка MongoDB не отменяет операцию пользователя: незавершенную часть выполняет сверка (`chat.reconcile`) при каждом подключении к MongoDB, раз в 10 минут и командой `npm run chat:reconcile`. Сверка идемпотентна.
3. Пока сверка не прошла, чтение защищено: история обезличивает авторов, удаленных в PostgreSQL, и не показывает сообщения мероприятий с другим `eventCreatedAt`.
4. Брокеры сообщений, отдельные сервисы и таблица заданий не нужны: состояние, которое надо применить к MongoDB, целиком выводится из PostgreSQL.

## Резервное копирование и восстановление

- PostgreSQL: `pg_dump` / `pg_restore`; MongoDB: `mongodump` / `mongorestore` (базы копируются раздельно, моменты копий не совпадают).
- После восстановления любой из баз: `npm run chat:reconcile`. Если восстановлена более старая копия MongoDB, сверка снова обезличит и удалит то, что уже удалено в PostgreSQL. Если восстановлена более старая копия PostgreSQL, сообщения мероприятий, созданных после нее, не показываются и удаляются (их `eventCreatedAt` не совпадает).
- Сообщения, отправленные после момента копии MongoDB, при ее восстановлении теряются – это ограничение раздельных копий.

## Недоступность MongoDB

| Что | Поведение |
|---|---|
| Запуск сервера | не ждет MongoDB: подключение в фоне, повтор раз в `MONGO_RETRY_MS` |
| REST API, регистрации, лист ожидания, объявления, уведомления | работают |
| Вход в чат | права проверяются, ответ `unavailable: true`, истории нет |
| Отправка | `{ ok: false, unavailable: true }`; клиент выключает поле ввода |
| Клиенты | событие `chat:status { available: false }`, после восстановления `{ available: true }` и повторный вход |
| `/health` | 200, `status: "degraded"`, `mongo: "down"` (503 – только без PostgreSQL) |
| Удаление аккаунта и черновика | выполняется в PostgreSQL; MongoDB – сверкой после восстановления |
| Таблица `messages` PostgreSQL | не используется как запасное хранилище |
