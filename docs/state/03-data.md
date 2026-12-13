# Данные: PostgreSQL и MongoDB

## Распределение данных

| Группа данных | Где хранится | Источник истины | Состояние |
|---|---|---|---|
| Пользователи, роли, состояние аккаунта, токены восстановления | PostgreSQL | PostgreSQL | закоммичено |
| Категории, мероприятия, расписание, места | PostgreSQL | PostgreSQL | закоммичено |
| Регистрации, посещение | PostgreSQL | PostgreSQL | закоммичено |
| Вопросы формы и ответы (К1) | PostgreSQL | PostgreSQL | закоммичено |
| Лист ожидания и ответы очереди (К2) | PostgreSQL | PostgreSQL | закоммичено |
| Объявления и ссылки на материалы (К3) | PostgreSQL | PostgreSQL | закоммичено |
| Напоминания, уведомления, избранное | PostgreSQL | PostgreSQL | закоммичено |
| Права доступа к чату | вычисляются по PostgreSQL | PostgreSQL | закоммичено |
| Сообщения чата | MongoDB `chat_messages` | MongoDB (автор и мероприятие – PostgreSQL) | закоммичено |
| Журнал сканов чек-ина | MongoDB `checkin_scans` | MongoDB (посещение как факт – PostgreSQL, `registrations.attended`) | в ветке feature/checkin-log |

Столбец «Состояние»: все строки проверены по git 30.11 (П).

## ER PostgreSQL (обзор)

13 таблиц после 11 миграций (`migrations/`). Ниже – связи и ключевые поля; все поля, ограничения `CHECK` и индексы – в [docs/er.md](../er.md).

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
| Этап А (перенос с MongoDB) | users, categories, events, registrations, reminders, favorites |
| Этап Б | notifications, password_reset_tokens (+ поля состояний аккаунта и мероприятия, посещение) |
| К1 | registration_questions, registration_answers |
| К2 | waitlist_entries, waitlist_answers |
| К3 | announcements |

Пользователь при удалении не удаляется физически, а обезличивается, поэтому `ON DELETE CASCADE` на `users` историю не стирает.

## MongoDB: две коллекции

В MongoDB две коллекции: `chat_messages` (сообщения чата) и `checkin_scans` (журнал сканов чек-ина). Обе – потоки событий, а не транзакционные данные: документы добавляются, у них гибкая структура, по ним считаются агрегации по времени. Состояние, которое должно быть согласовано (регистрации, места, отметка посещения), остается в PostgreSQL.

Почему именно MongoDB для журнала сканов:

- запись только добавляется, обновлений и связей с другими таблицами нет, транзакции не нужны;
- в записи набор полей зависит от исхода (у отказа есть `reason`, у впущенного нет), а регистрация определяется не всегда – документ без жесткой схемы хранит это без пустых столбцов;
- статистика – агрегации по времени (`$dateTrunc` по 10-минутным интервалам, `$facet` для счетчиков, причин и последних сканов за один запрос);
- журнал растет быстрее, чем таблица регистраций (каждая попытка, в том числе повторы и отказы), и его потеря не нарушает учет посещения: источник истины – PostgreSQL.

### Коллекция `chat_messages`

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

Таблицы `messages` в PostgreSQL нет: миграция `20261201000001-drop-messages-table.js` удалила ее (`down` создает пустую таблицу прежней схемы). Чат хранится только в MongoDB.

### Коллекция `checkin_scans`

Одна запись на каждую попытку отметки, включая повторы и отказы. Связь с PostgreSQL – по id строками, без внешних ключей.

```mermaid
erDiagram
    PG_events ||--o{ checkin_scans : "eventId (строка, без FK)"
    PG_registrations ||--o{ checkin_scans : "registrationId (строка, если определена)"
    PG_users ||--o{ checkin_scans : "scannedBy (строка, без FK)"

    checkin_scans {
        ObjectId _id PK
        string eventId "events.id"
        string registrationId "registrations.id или null"
        string scannedBy "users.id организатора"
        string result "admitted | already | rejected"
        string reason "код отказа или null"
        string method "camera | manual"
        string instanceId "экземпляр backend"
        Date at
    }
```

| Индекс | Назначение |
|---|---|
| `{ eventId: 1, at: -1 }` | график прихода и последние 20 сканов мероприятия |
| `{ registrationId: 1 }` | история попыток по одной регистрации |

Поля и коды причин – в [er.md](../er.md#mongodb-коллекция-checkin_scans). В записях нет имен, email и токена билета, поэтому срок хранения не ограничен, а при удалении аккаунта с обезличиванием записи остаются без изменений. Имя участника для списка последних сканов подтягивается из PostgreSQL по `registrationId` при запросе статистики и только для организатора мероприятия и администратора.

Что делает коллекция при отказе MongoDB: запись попытки теряется с предупреждением в журнале сервера, чек-ин работает как раньше (подробнее – [architecture.md](../architecture.md#недоступность-mongodb)).

## Количество сущностей

Сейчас 13 таблиц PostgreSQL и 2 коллекции MongoDB (`chat_messages`, `checkin_scans`). Ядро предметной области – users, events, registrations и связанные с ними таблицы; сокращенная диаграмма – в [er.md](../er.md).
