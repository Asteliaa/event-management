# Модель данных MeetGrid

Данные хранятся в двух базах: **PostgreSQL** – все основные данные и права доступа (ER-диаграмма ниже), **MongoDB** – сообщения чата мероприятий ([`chat_messages`](#mongodb-коллекция-chat_messages)) и журнал сканов чек-ина ([`checkin_scans`](#mongodb-коллекция-checkin_scans)). Схема компонентов – [architecture.md](architecture.md).

## PostgreSQL

Схема после миграций этапов А и Б, точки «Завершение функциональных сценариев» и контрольных точек К1 «Вопросы регистрационной формы», К2 «Лист ожидания» и К3 «Объявления и ссылки на материалы» (`migrations/`). Всего 13 таблиц. Диаграмма в формате Mermaid отображается на GitHub и в редакторах с поддержкой Mermaid.

```mermaid
erDiagram
    users ||--o{ events : "организует (organizer_id)"
    categories |o--o{ events : "category_id"
    users ||--o{ registrations : "user_id"
    users |o--o{ registrations : "attendance_marked_by"
    events ||--o{ registrations : "event_id"
    registrations ||--o{ reminders : "registration_id"
    users ||--o{ reminders : "user_id"
    events ||--o{ reminders : "event_id"
    users ||--o{ notifications : "user_id"
    events |o--o{ notifications : "event_id"
    registrations |o--o{ notifications : "registration_id"
    reminders |o--o| notifications : "reminder_id"
    users ||--o{ favorites : "user_id"
    users ||--o{ password_reset_tokens : "user_id"
    events ||--o{ favorites : "event_id"
    events ||--o{ registration_questions : "event_id"
    registrations ||--o{ registration_answers : "(registration_id, event_id)"
    registration_questions ||--o{ registration_answers : "(question_id, event_id)"
    events ||--o{ waitlist_entries : "event_id"
    users ||--o{ waitlist_entries : "user_id"
    registrations |o--o| waitlist_entries : "registration_id (после продвижения)"
    waitlist_entries ||--o{ waitlist_answers : "(entry_id, event_id)"
    registration_questions ||--o{ waitlist_answers : "(question_id, event_id)"
    events ||--o{ announcements : "event_id"
    users ||--o{ announcements : "author_id"
    users |o--o{ announcements : "deleted_by"

    users {
        bigint id PK
        varchar name
        varchar email UK "NULL только у удаленных"
        text password_hash
        text role "user | organizer | admin"
        varchar city
        boolean blocked
        timestamptz blocked_at
        text status "active | deactivated | deleted"
        timestamptz deactivated_at
        text deactivated_by "user | admin"
        timestamptz deleted_at
        int token_version
    }
    categories {
        bigint id PK
        varchar name UK
        varchar slug UK
        char color
        varchar description
    }
    events {
        bigint id PK
        varchar title
        text type "conference | webinar | meeting"
        text status "draft | published | cancelled"
        text timezone "IANA"
        bigint category_id FK
        bigint organizer_id FK
        timestamptz starts_at "обязательна вне черновика"
        timestamptz ends_at
        int capacity
        int seats_taken
        boolean registration_open
        timestamptz registration_deadline
        int schedule_version
        int form_version "версия набора вопросов"
        timestamptz form_locked_at "первая регистрация"
        timestamptz published_at
        timestamptz cancelled_at
        varchar cancel_reason
        varchar location_city
        varchar location_venue
        boolean location_online
        text location_url "видна только участникам и организатору"
        text_array tags
    }
    registrations {
        bigint id PK
        bigint event_id FK
        bigint user_id FK
        text status "registered | cancelled"
        boolean attended "посещение отдельно от статуса"
        timestamptz attendance_marked_at
        bigint attendance_marked_by FK
        timestamptz cancelled_at
        text cancelled_by "user | organizer | admin | system"
        varchar cancel_reason
        varchar comment
        smallint legacy_tickets
    }
    reminders {
        bigint id PK
        bigint registration_id FK
        bigint user_id FK
        bigint event_id FK
        int offset_minutes
        timestamptz remind_at
        text kind "auto | custom"
        text status "pending | sent | cancelled | skipped"
        text cancel_reason
        int schedule_version
        timestamptz sent_at
    }
    notifications {
        bigint id PK
        bigint user_id FK
        text type
        bigint event_id FK
        bigint registration_id FK
        bigint reminder_id FK
        jsonb payload
        text dedup_key "уникален вместе с user_id"
        timestamptz read_at
    }
    password_reset_tokens {
        bigint id PK
        bigint user_id FK
        char token_hash UK "SHA-256, сам токен не хранится"
        timestamptz expires_at "30 минут"
        timestamptz used_at
        timestamptz revoked_at
    }
    favorites {
        bigint user_id PK, FK
        bigint event_id PK, FK
    }
    registration_questions {
        bigint id PK
        bigint event_id FK
        smallint position
        text kind "text | choice | checkbox"
        varchar label
        varchar help
        boolean required
        jsonb options "[{id, label}] только у choice"
        timestamptz locked_at "структура зафиксирована"
        timestamptz hidden_at "скрыт окончательно"
    }
    registration_answers {
        bigint id PK
        bigint registration_id FK
        bigint event_id FK
        bigint question_id FK
        varchar text_value
        varchar option_id
        boolean checked "false – тоже значение"
    }
    waitlist_entries {
        bigint id PK "порядок очереди"
        bigint event_id FK
        bigint user_id FK
        text status "waiting | promoted | left | closed"
        timestamptz consent_at "согласие на автоматическую запись"
        int form_version
        bigint registration_id FK "только у promoted"
        text close_reason "deadline | started | event_cancelled | account_deleted"
        timestamptz ended_at
    }
    waitlist_answers {
        bigint id PK
        bigint entry_id FK
        bigint event_id FK
        bigint question_id FK
        varchar text_value
        varchar option_id
        boolean checked
    }
    announcements {
        bigint id PK
        bigint event_id FK "ON DELETE CASCADE"
        bigint author_id FK
        text kind "info | materials"
        text audience "participants | participants_and_waiting"
        varchar title "3–120; пусто у удаленного"
        varchar body "до 2000; пусто у удаленного"
        jsonb links "[{url, label}] до 5; [] у удаленного"
        timestamptz edited_at
        timestamptz deleted_at "мягкое удаление без восстановления"
        bigint deleted_by FK
        timestamptz created_at
    }
```

## Ограничения и индексы, важные для логики

| Таблица | Правило | Как обеспечено |
|---|---|---|
| registrations | Не больше одной активной регистрации пользователя на мероприятие | частичный уникальный индекс `(event_id, user_id) WHERE status <> 'cancelled'` |
| registrations | Отмена всегда с отметкой времени | `CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))` |
| registrations | Статус только registered / cancelled; посещение – только у активной регистрации и с отметкой времени | CHECK `registrations_status_check`, `registrations_attendance_check` |
| events | `0 ≤ seats_taken ≤ capacity` | CHECK; счетчик меняется атомарным UPDATE в транзакции регистрации |
| events | Опубликованное и отмененное мероприятие имеет дату начала; срок регистрации не позже начала; окончание позже начала | CHECK |
| reminders | Ожидающее напоминание привязано к регистрации; одно напоминание на смещение | CHECK `reminders_pending_has_registration`, частичный уникальный индекс `(registration_id, offset_minutes)` |
| notifications | Одно уведомление на событие для пользователя | UNIQUE `(user_id, dedup_key)`; ключи: `reminder:<id>:v<версия>`, `event:<id>:rescheduled:v<версия>`, `event:<id>:location:<время>`, `event:<id>:cancelled`, `registration:<id>:cancelled` |
| registration_questions | У выбора 2–10 вариантов, у остальных вариантов нет; формулировка не короче 3 символов | CHECK `registration_questions_kind_options_check`, `registration_questions_label_check` |
| registration_answers | Ровно одно значение (текст, вариант или флажок; `false` считается значением) | CHECK `registration_answers_one_value` (`num_nonnulls(...) = 1`) |
| registration_answers | Один ответ на вопрос в регистрации | UNIQUE `(registration_id, question_id)` |
| registration_answers | Вопрос и регистрация относятся к одному мероприятию | составные внешние ключи `(registration_id, event_id)` → registrations и `(question_id, event_id)` → registration_questions |
| registration_questions, events | Фиксация формы не зависит от числа ответов | `events.form_locked_at` и `locked_at` ставятся при первой регистрации в той же транзакции (вопрос, добавленный позже, – при создании) и не снимаются |
| waitlist_entries | Не больше одной ожидающей записи пользователя на мероприятие | частичный уникальный индекс `waitlist_entries_one_waiting (event_id, user_id) WHERE status = 'waiting'` |
| waitlist_entries | Завершенная запись имеет отметку времени; причина – только у закрытой; регистрация – только у продвинутой | CHECK `waitlist_entries_ended_check`, `waitlist_entries_reason_check`, `waitlist_entries_registration_check` |
| waitlist_entries | Порядок очереди и быстрый поиск первого | индекс `waitlist_entries_queue_idx (event_id, id) WHERE status = 'waiting'` |
| waitlist_answers | Те же правила, что у registration_answers | CHECK `waitlist_answers_one_value`, UNIQUE `(entry_id, question_id)`, составные внешние ключи `(entry_id, event_id)` и `(question_id, event_id)` |
| events, waitlist_entries | Место после освобождения не перехватывается прямой записью | продвижение в той же транзакции под блокировкой строки мероприятия; условие `NOT EXISTS (подходящий ожидающий)` в UPDATE брони |
| notifications | Уведомления листа ожидания | ключи `waitlist:<id>:promoted`, `waitlist:<id>:closed`; типы `waitlist_promoted`, `waitlist_closed` |
| announcements | Материалы – только для активных участников | CHECK `announcements_materials_audience_check` (`kind <> 'materials' OR audience = 'participants'`) |
| announcements | Действующее объявление заполнено (заголовок от 3 символов, текст, до 5 ссылок, у материалов от 1); у удаленного содержимое стерто | CHECK `announcements_content_check` |
| announcements | Удаление всегда с автором удаления | CHECK `announcements_deleted_check` (`(deleted_at IS NULL) = (deleted_by IS NULL)`) |
| announcements | Список неудаленных новыми сверху; частотный лимит (5 за 24 часа, включая удаленные) | индексы `announcements_event_idx (event_id, created_at DESC, id DESC) WHERE deleted_at IS NULL`, `announcements_event_created_idx (event_id, created_at)` |
| notifications | Уведомление о новом объявлении | тип `announcement`, ключ `announcement:<id>`, payload – только `{ announcement, kind }` |
| users | email обязателен, кроме удаленных; состояние согласовано с отметками времени | CHECK `users_email_unless_deleted`, `users_deleted_at_check`, `users_deactivated_check` |

Пользователь при удалении не удаляется из таблицы, а обезличивается, поэтому внешние ключи с `ON DELETE CASCADE` на `users` историю не стирают.

## MongoDB: коллекция chat_messages

Сообщения чата мероприятий (с перехода на две базы). Связь с PostgreSQL – по id строками, без внешних ключей; права доступа и существование автора и мероприятия проверяются по PostgreSQL. Таблицы `messages` в PostgreSQL нет (удалена миграцией `20261201000001`): чат хранится только в MongoDB.

| Поле | Тип | Обязательное | Описание |
|---|---|---|---|
| `_id` | ObjectId | да | id сообщения (в API – строка из 24 шестнадцатеричных символов) |
| `eventId` | string | да | `events.id` в PostgreSQL |
| `eventCreatedAt` | Date | да | `events.created_at` того же мероприятия: пара `eventId + eventCreatedAt` отличает мероприятие от другого с тем же id после очистки или восстановления PostgreSQL |
| `userId` | string | да | `users.id` автора в PostgreSQL (строка пользователя сохраняется и после удаления аккаунта) |
| `author` | string ≤ 80 | да | имя автора на момент отправки; после удаления аккаунта – «Удаленный пользователь» |
| `text` | string ≤ 500 | да | текст; после удаления аккаунта – «Сообщение удалено» |
| `clientMsgId` | string 8–64 `[A-Za-z0-9_-]` | нет | ключ повторной отправки от клиента; удаляется при обезличивании |
| `deletedAt` | Date \| null | да | момент обезличивания |
| `createdAt` | Date | да | время сохранения на сервере |

Пример документа:

```json
{
  "_id": { "$oid": "673d9f1c2a4b5e0012ab34cd" },
  "eventId": "12",
  "eventCreatedAt": { "$date": "2026-11-20T09:00:00.123Z" },
  "userId": "4",
  "author": "Анна Смирнова",
  "text": "Кто-нибудь идет на поток про облака?",
  "clientMsgId": "6f1c2e0a-5b7d-4c1e-9a3f-2d8e4b6a1c90",
  "deletedAt": null,
  "createdAt": { "$date": "2026-11-20T10:15:00.000Z" }
}
```

| Индекс | Назначение |
|---|---|
| `{ eventId: 1, eventCreatedAt: 1, createdAt: -1, _id: -1 }` | история мероприятия: последние 50 в устойчивом порядке (время, затем `_id`) |
| `{ userId: 1, deletedAt: 1 }` | обезличивание сообщений удаленного пользователя |
| `{ eventId: 1, userId: 1, clientMsgId: 1 }`, уникальный, только для документов с `clientMsgId` | повтор отправки не создает дубль |

Что удаляет или меняет документы:

| Событие (фиксируется в PostgreSQL) | Действие в MongoDB | Если MongoDB недоступна |
|---|---|---|
| Удаление аккаунта | `author`, `text` заменяются, `clientMsgId` удаляется, ставится `deletedAt` | сверка при восстановлении; до нее история показывает такие сообщения обезличенными |
| Удаление черновика (вручную или вместе с аккаунтом организатора) | сообщения мероприятия удаляются | сверка при восстановлении |
| `seed -- --reset`, восстановление PostgreSQL из копии | сообщения с несуществующей парой `eventId + eventCreatedAt` не показываются и удаляются сверкой | то же после восстановления |

## MongoDB: коллекция checkin_scans

Журнал сканов чека-ина: одна запись на каждую попытку отметки, включая повторы и отказы. Записи только добавляются. Источник истины о посещении – `registrations.attended` в PostgreSQL (транзакция чек-ина не менялась); журнал хранит историю попыток и по ней считается статистика вкладки «Вход». Связь с PostgreSQL – по id строками, без внешних ключей.

| Поле | Тип | Обязательное | Описание |
|---|---|---|---|
| `_id` | ObjectId | да | id записи |
| `eventId` | string | да | `events.id` |
| `registrationId` | string \| null | нет | `registrations.id`, если регистрацию удалось определить по подписанному билету (при неверной подписи, истекшем токене и билете другого мероприятия – `null`) |
| `scannedBy` | string | да | `users.id` организатора или администратора, который сканировал |
| `result` | `admitted` \| `already` \| `rejected` | да | впущен, повторная попытка, отказ |
| `reason` | string \| null | нет | код отказа (только при `rejected`): `INVALID_SIGNATURE`, `EXPIRED`, `CANCELLED`, `WRONG_EVENT`, `OUT_OF_WINDOW`, `NOT_FOUND` (подпись верна, регистрации нет) |
| `method` | `camera` \| `manual` | да | QR с камеры или код, введенный вручную |
| `instanceId` | string | да | экземпляр backend, принявший запрос (`X-Instance`) |
| `at` | Date | да | момент попытки |

Персональных данных в записях нет: ни имен, ни email, ни самого токена билета. Поэтому записи хранятся без срока и не удаляются при обезличивании аккаунта.

| Индекс | Назначение |
|---|---|
| `{ eventId: 1, at: -1 }` | график и последние сканы мероприятия |
| `{ registrationId: 1 }` | история попыток по одной регистрации |

Индексы создаются при подключении к MongoDB, как у чата.

## Таблицы PostgreSQL: поля и правила

Схема создается миграциями (`migrations/`), диаграмма связей – выше. Первичные ключи – `bigint` (identity), в API, Socket.IO и клиенте передаются строками (`"42"`). Моменты времени – `timestamptz`, теги – `text[]`.

- **users** – name, email (уникальный, в нижнем регистре; пустой только у удаленных), password_hash, role (user/organizer/admin), city, blocked + blocked_at, status (active/deactivated/deleted), deactivated_at/by, deleted_at, token_version
- **categories** – name (уникальное), slug (уникальный), color, description
- **events** – title, description, type, status (draft/published/cancelled), timezone (IANA), category_id → categories, organizer_id → users, starts_at, ends_at (обязательны для опубликованных), capacity, seats_taken, registration_open, registration_deadline (не позже начала), schedule_version, form_version, form_locked_at, published_at, cancelled_at, cancel_reason, location_city/venue/online/url, tags
- **registrations** – event_id → events, user_id → users, status (registered/cancelled), attended + attendance_marked_at + attendance_marked_by → users (посещение отдельно от статуса), cancelled_at, cancelled_by (user/organizer/admin/system), cancel_reason, comment, legacy_tickets (число билетов до перехода на «одна регистрация – одно место»); у пользователя не больше одной активной регистрации на мероприятие (частичный уникальный индекс), отмененные хранятся в истории
- **reminders** – registration_id → registrations, user_id, event_id, offset_minutes, remind_at, kind (auto/custom), status (pending/sent/cancelled/skipped), cancel_reason, schedule_version, sent_at
- **notifications** – user_id → users, type (reminder, event_rescheduled, event_location_changed, event_cancelled, registration_cancelled, waitlist_promoted, waitlist_closed, announcement), event_id, registration_id, reminder_id, payload (jsonb, без личных данных и ссылки подключения), dedup_key (уникален вместе с user_id), read_at
- **favorites** – user_id → users, event_id → events (составной первичный ключ)
- **registration_questions** – event_id → events, position, kind (text/choice/checkbox), label, help, required, options (jsonb `[{id, label}]`), locked_at, hidden_at
- **registration_answers** – registration_id, event_id, question_id (составные внешние ключи: вопрос и регистрация одного мероприятия), ровно одно из text_value / option_id / checked; уникальна пара (registration_id, question_id)
- **waitlist_entries** – event_id → events, user_id → users, status (waiting/promoted/left/closed), consent_at (согласие на автоматическую запись), form_version, registration_id → registrations (только у promoted), close_reason (deadline/started/event_cancelled/account_deleted), ended_at; порядок очереди – по id; одна ожидающая запись пары (event_id, user_id) – частичный уникальный индекс
- **waitlist_answers** – entry_id, event_id, question_id (составные внешние ключи, как у registration_answers), ровно одно из text_value / option_id / checked; уникальна пара (entry_id, question_id)
- **announcements** – event_id → events (каскадно), author_id → users, kind (info/materials), audience (participants/participants_and_waiting; у materials – только participants), title, body, links (jsonb `[{url, label}]`, до 5; у materials – от 1), edited_at, deleted_at + deleted_by → users; у удаленного title, body и links пусты (CHECK); индексы по (event_id, created_at) – список неудаленных и частотный лимит
- **password_reset_tokens** – user_id → users, token_hash (SHA-256, уникальный), expires_at, used_at, revoked_at – одноразовые токены восстановления пароля

Счетчик `seats_taken` меняется только в транзакциях вместе с регистрацией и отменой. Уведомления пишутся в БД в той же транзакции, что и изменение (отметка «отправлено» у напоминания, перенос, отмена), и рассылаются через Socket.IO после фиксации; повтор исключает ключ `(user_id, dedup_key)`. Пользователи не удаляются физически (обезличивание), поэтому каскадное удаление истории не происходит.
