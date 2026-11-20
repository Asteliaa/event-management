# Данные: PostgreSQL и MongoDB

## Распределение данных

| Группа данных | Где хранится | Источник истины | Состояние |
|---|---|---|---|
| Пользователи, роли, состояние аккаунта, токены восстановления | PostgreSQL | PostgreSQL | закоммичено |
| Категории, мероприятия, расписание, места | PostgreSQL | PostgreSQL | закоммичено |
| Регистрации, посещение | PostgreSQL | PostgreSQL | закоммичено |
| Вопросы формы и ответы (К1) | PostgreSQL | PostgreSQL | закоммичено локально |
| Лист ожидания и ответы очереди (К2) | PostgreSQL | PostgreSQL | закоммичено локально |
| Объявления и ссылки на материалы (К3) | PostgreSQL | PostgreSQL | закоммичено локально |
| Напоминания, уведомления, избранное | PostgreSQL | PostgreSQL | закоммичено |
| Права доступа к чату | вычисляются по PostgreSQL | PostgreSQL | закоммичено |
| Сообщения чата | в `9ff5a46` – таблица `messages`; с патчем – MongoDB `chat_messages` | с патчем – MongoDB (автор и мероприятие – PostgreSQL) | патч не закоммичен |

## ER PostgreSQL (обзор)

14 таблиц после 9 миграций (`migrations/`). Ниже – связи и ключевые поля; все поля, ограничения `CHECK` и индексы – в [docs/er.md](../er.md).

```mermaid
erDiagram
    users ||--o{ events : "organizer_id"
    categories |o--o{ events : "category_id"
    users ||--o{ registrations : "user_id"
    events ||--o{ registrations : "event_id"
    registrations ||--o{ reminders : "registration_id"
    users ||--o{ notifications : "user_id"
    events |o--o{ notifications : "event_id"
    reminders |o--o| notifications : "reminder_id"
    events ||--o{ messages : "event_id"
    users |o--o{ messages : "user_id"
    users ||--o{ favorites : "user_id"
    events ||--o{ favorites : "event_id"
    users ||--o{ password_reset_tokens : "user_id"
    events ||--o{ registration_questions : "К1"
    registrations ||--o{ registration_answers : "К1"
    registration_questions ||--o{ registration_answers : "К1"
    events ||--o{ waitlist_entries : "К2"
    users ||--o{ waitlist_entries : "К2"
    registrations |o--o| waitlist_entries : "после продвижения"
    waitlist_entries ||--o{ waitlist_answers : "К2"
    registration_questions ||--o{ waitlist_answers : "К2"
    events ||--o{ announcements : "К3"
    users ||--o{ announcements : "author_id"

    users {
        bigint id PK
        varchar email UK
        text role "user | organizer | admin"
        text status "active | deactivated | deleted"
        boolean blocked
        int token_version
    }
    categories {
        bigint id PK
        varchar slug UK
    }
    events {
        bigint id PK
        text status "draft | published | cancelled"
        text timezone "IANA"
        timestamptz starts_at
        timestamptz ends_at
        int capacity
        int seats_taken
        int schedule_version
        int form_version "К1"
        timestamptz form_locked_at "К1"
        timestamptz created_at
    }
    registrations {
        bigint id PK
        text status "registered | cancelled"
        boolean attended
        text cancelled_by
    }
    reminders {
        bigint id PK
        text kind "auto | custom"
        text status "pending | sent | cancelled | skipped"
        timestamptz remind_at
        int schedule_version
    }
    notifications {
        bigint id PK
        text type
        jsonb payload
        text dedup_key "UK с user_id"
        timestamptz read_at
    }
    messages {
        bigint id PK
        text text "с патчем не пополняется"
    }
    favorites {
        bigint user_id PK
        bigint event_id PK
    }
    password_reset_tokens {
        bigint id PK
        text token_hash UK "SHA-256"
        timestamptz expires_at
    }
    registration_questions {
        bigint id PK
        text kind "text | choice | checkbox"
        jsonb options
        timestamptz locked_at
        timestamptz hidden_at
    }
    registration_answers {
        bigint id PK
        text text_value
        text option_id
        boolean checked
    }
    waitlist_entries {
        bigint id PK
        text status "waiting | promoted | left | closed"
        timestamptz consent_at
        text close_reason
    }
    waitlist_answers {
        bigint id PK
    }
    announcements {
        bigint id PK
        text kind "info | materials"
        text audience "participants | participants_and_waiting"
        jsonb links "до 5 https"
        timestamptz deleted_at
    }
```

Таблицы по происхождению:

| Появились | Таблицы |
|---|---|
| Этап А (перенос с MongoDB) | users, categories, events, registrations, reminders, messages, favorites |
| Этап Б | notifications, password_reset_tokens (+ поля состояний аккаунта и мероприятия, посещение) |
| К1 | registration_questions, registration_answers |
| К2 | waitlist_entries, waitlist_answers |
| К3 | announcements |

Пользователь при удалении не удаляется физически, а обезличивается, поэтому `ON DELETE CASCADE` на `users` историю не стирает.

## MongoDB: коллекция `chat_messages` (в патче)

Связь с PostgreSQL – по id строками, без внешних ключей между базами.

```mermaid
erDiagram
    PG_events ||--o{ chat_messages : "eventId + eventCreatedAt (строка + дата, без FK)"
    PG_users ||--o{ chat_messages : "userId (строка, без FK)"

    chat_messages {
        ObjectId _id PK
        string eventId "events.id"
        Date eventCreatedAt "events.created_at"
        string userId "users.id"
        string author "до 80"
        string text "до 500"
        string clientMsgId "8-64 символа, необязательный"
        Date deletedAt "null или момент обезличивания"
        Date createdAt
    }
```

| Индекс | Назначение |
|---|---|
| `{ eventId: 1, eventCreatedAt: 1, createdAt: -1, _id: -1 }` | история мероприятия: последние 50 сообщений в устойчивом порядке |
| `{ userId: 1, deletedAt: 1 }` | обезличивание сообщений удаленного пользователя |
| `{ eventId: 1, userId: 1, clientMsgId: 1 }`, уникальный, частичный | повтор отправки не создает дубль; повтор с другим текстом – `CLIENT_MSG_ID_REUSED` |

Почему `eventCreatedAt`: после `seed -- --reset` или восстановления старой копии PostgreSQL тот же числовой id может означать другое мероприятие; такие сообщения не показываются и удаляются сверкой.

Что меняет документы:

| Событие в PostgreSQL | Действие в MongoDB | Если MongoDB недоступна |
|---|---|---|
| Удаление аккаунта | `author` → «Удаленный пользователь», `text` → «Сообщение удалено», `clientMsgId` удаляется, ставится `deletedAt` | сверка после восстановления; до нее история показывает автора обезличенным |
| Удаление черновика | сообщения мероприятия удаляются | сверка после восстановления |
| Очистка или восстановление PostgreSQL | сообщения с несуществующей парой `eventId + eventCreatedAt` скрываются и удаляются | то же после восстановления |

Таблица `messages` в PostgreSQL с патчем остается в схеме (не пишется и не читается, при удалении аккаунта обезличивается) до решения о переносе старых данных.

## Количество сущностей и лимит «4–6»

В методичке указано ER на 4–6 сущностей. Сейчас 14 таблиц PostgreSQL и 1 коллекция MongoDB. Решение 11.11: показывать ER полностью, а вопрос о лимите уточнить у преподавателя (см. [08-open-items.md](08-open-items.md)). Если потребуется сокращенная диаграмма, ядро предметной области – users, events, registrations, reminders, notifications, categories.
