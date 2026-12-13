# Процессы: состояния и последовательности

Диаграммы описывают поведение кода `6cf94ff`. Коды ошибок и все исключения – в [domain-rules.md](../domain-rules.md) и [api.md](../api.md).

## Мероприятие

Хранимый статус – `draft | published | cancelled`. «Идет» и «завершено» не хранятся, а вычисляются по `starts_at` и `ends_at`.

```mermaid
stateDiagram-v2
    [*] --> draft: создание (организатор, админ)
    draft --> published: публикация (полная проверка дат и формата)
    published --> draft: снятие с публикации<br/>только до начала и если регистраций не было никогда
    draft --> [*]: удаление черновика
    state published {
        [*] --> upcoming
        upcoming --> upcoming: перенос (schedule_version + 1,<br/>пересчет напоминаний, event_rescheduled)
        upcoming --> live: наступило starts_at
        live --> live: продление окончания
        live --> finished: наступило ends_at
    }
    published --> cancelled: отмена (у идущего – с причиной)<br/>регистрации и посещение сохраняются,<br/>напоминания отменяются, очередь закрывается
    cancelled --> [*]
```

## Регистрация и вопросы формы (К1)

```mermaid
sequenceDiagram
    actor U as Участник
    participant C as Клиент
    participant S as Сервер
    participant P as PostgreSQL
    U->>C: открыл карточку
    C->>S: GET /events/:id/questions
    S-->>C: formVersion, вопросы
    U->>C: ответы, «Зарегистрироваться»
    C->>S: POST /events/:id/registrations { formVersion, answers }
    S->>P: BEGIN, мероприятие FOR UPDATE
    alt версия формы изменилась
        S-->>C: 409 FORM_CHANGED + актуальная форма
        C->>U: сохраняет совместимые ответы, просит подтвердить
    else мест нет
        S-->>C: 409 (можно встать в лист ожидания)
    else
        S->>P: registration, seats_taken + 1, ответы,<br/>первая регистрация фиксирует вопросы (form_locked_at),<br/>автоматическое напоминание
        S->>P: COMMIT
        S-->>C: 201
        S--)C: registration:created в комнату мероприятия
    end
```

```mermaid
stateDiagram-v2
    [*] --> registered: запись (одна активная на пользователя и мероприятие)
    registered --> registered: правка ответов до начала,<br/>отметка посещения с начала
    registered --> cancelled: отмена до начала (участник;<br/>организатор или админ – с причиной),<br/>удаление аккаунта
    cancelled --> [*]: остается в истории
    note right of cancelled
        Освобожденное место в той же транзакции
        отдается первому подходящему ожидающему
    end note
```

## Лист ожидания (К2)

```mermaid
stateDiagram-v2
    [*] --> waiting: все места заняты,<br/>согласие autoPromote: true, ответы формы
    waiting --> promoted: место освободилось (отмена, удаление аккаунта,<br/>рост или снятие вместимости, открытие приема,<br/>продление срока, восстановление аккаунта)
    waiting --> left: вышел сам (ответы удаляются)
    waiting --> closed: срок записи, начало,<br/>отмена мероприятия, удаление аккаунта
    waiting --> waiting: пауза (прием закрыт) –<br/>очередь хранится, места не раздаются;<br/>неактивный пропускается, место в очереди сохраняется
    promoted --> [*]: создана регистрация, ответы перенесены,<br/>напоминание, уведомление waitlist_promoted
    left --> [*]
    closed --> [*]: уведомление waitlist_closed
```

```mermaid
sequenceDiagram
    participant A as Отменяющий участник
    participant S as Сервер
    participant P as PostgreSQL
    participant W as Первый ожидающий
    A->>S: DELETE /registrations/:id
    S->>P: BEGIN, блокировки: мероприятие FOR UPDATE → регистрации и очередь
    S->>P: registration.cancelled, seats_taken − 1
    S->>P: первый waiting по id: активен? (иначе пропуск с сохранением места)
    S->>P: новая registration, seats_taken + 1, перенос ответов,<br/>напоминание, notification waitlist_promoted
    S->>P: COMMIT
    S--)W: notification:new (Socket.IO, после фиксации)
```

## Напоминания и уведомления

```mermaid
stateDiagram-v2
    [*] --> pending: автоматическое за сутки при записи<br/>или свое (custom)
    pending --> pending: перенос мероприятия – пересчет remind_at,<br/>новая schedule_version
    pending --> sent: планировщик (раз в 30 с), в одной транзакции<br/>с уведомлением reminder
    pending --> cancelled: отмена регистрации или мероприятия,<br/>удаление пользователем
    pending --> skipped: пользователь заблокирован или удален,<br/>мероприятие уже началось
    note right of pending
        У деактивированного напоминание ждет:
        после восстановления наступившее приходит один раз
        (payload.delayed), если мероприятие не началось
    end note
```

```mermaid
sequenceDiagram
    participant J as reminderScheduler
    participant P as PostgreSQL
    participant IO as Socket.IO
    participant U as Пользователь
    loop каждые 30 с
        J->>P: BEGIN, наступившие pending FOR UPDATE SKIP LOCKED
        J->>P: проверка: регистрация активна, мероприятие не отменено,<br/>не началось, версия расписания та же, пользователь активен
        J->>P: reminder.sent + notification (dedup_key) | skipped
        J->>P: COMMIT
        J--)IO: notification:new
        IO--)U: колокольчик, история уведомлений
        J->>P: тот же проход: закрыть листы ожидания с истекшим сроком или наступившим началом
    end
```

### Письмо-напоминание (outbox)

Письмо – вторичный канал: уведомление `reminder` уже записано и доставлено в приложение. Отдельный проход отправляет письмо вне транзакции, спецификация – [email-reminders.md](../email-reminders.md).

```mermaid
sequenceDiagram
    participant J as emailReminders (раз в 30 с)
    participant P as PostgreSQL
    participant M as SMTP (Mailpit в разработке)
    loop каждый проход
        J->>P: BEGIN, подходящие notifications.reminder<br/>FOR UPDATE OF n SKIP LOCKED
        Note over J,P: email_sent_at пусто, email_attempts < лимита, прошел интервал,<br/>email_reminders = true, пользователь active,<br/>мероприятие published и не началось, регистрация активна
        J->>P: email_attempts + 1, email_last_attempt_at = now()
        J->>P: COMMIT (строки заняты на интервал между попытками)
        loop каждое письмо, вне транзакции
            J->>M: название, время в поясе мероприятия, ссылка на карточку
            alt отправлено
                J->>P: email_sent_at = now(), email_last_error = NULL
            else ошибка SMTP
                J->>P: email_last_error = код ошибки<br/>(повтор после интервала, пока попыток меньше лимита)
            end
        end
    end
```

Socket.IO только ускоряет доставку: источник – таблица `notifications` (история с пагинацией и отметками прочтения). Типы: `reminder`, `event_rescheduled`, `event_location_changed`, `event_cancelled`, `registration_cancelled`, `waitlist_promoted`, `waitlist_closed`, `announcement`.

## Объявления (К3)

```mermaid
stateDiagram-v2
    [*] --> active: публикация (опубликованное мероприятие,<br/>до 30 дней после окончания, лимит 5 за 24 ч, до 100)
    active --> active: правка title, body, links<br/>(kind и audience неизменны)
    active --> deleted: мягкое удаление,<br/>содержимое стирается (CHECK)
    deleted --> [*]: 410 тем, у кого был доступ; остальным 404
```

```mermaid
sequenceDiagram
    actor O as Организатор
    participant S as Сервер
    participant P as PostgreSQL
    participant R as Аудитория
    O->>S: POST /events/:id/announcements { kind, audience, title, body, links }
    S->>S: Zod, проверка https-ссылок по компонентам (без DNS),<br/>для листа ожидания – запрет закрытой ссылки подключения
    S->>P: BEGIN, мероприятие FOR UPDATE, лимиты
    S->>P: announcement + notifications получателям (кроме автора)
    S->>P: COMMIT
    S--)R: announcement:changed { eventId } и notification:new
    R->>S: GET /events/:id/announcements (видимость по текущему статусу)
```

## Аккаунт

```mermaid
stateDiagram-v2
    [*] --> active: регистрация
    active --> blocked: администратор (обратимо, флаг blocked)
    blocked --> active: разблокировка
    active --> deactivated: сам (с паролем) или администратор
    deactivated --> active: вход с паролем (если сам)<br/>или администратор
    active --> deleted: сам (с паролем) или администратор
    deactivated --> deleted
    deleted --> [*]: обезличивание: имя, email, город, пароль,<br/>тексты сообщений, ответы формы;<br/>будущие регистрации отменяются
```

При каждом переходе, а также при смене роли и пароля растет `token_version`: прежние JWT и открытые соединения Socket.IO перестают действовать. Восстановление пароля: токен 256 бит, хранится SHA-256, 30 минут, одноразовый, ссылка во фрагменте `#token=`.

## Чат мероприятия

Сообщения хранятся в MongoDB, права проверяются по PostgreSQL:

```mermaid
sequenceDiagram
    participant C as Клиент
    participant S as Socket.IO
    participant P as PostgreSQL
    participant M as MongoDB
    C->>S: chat:message { eventId, text, clientMsgId }
    S->>P: права: мероприятие, участие, роль (chatAccess)
    alt MongoDB недоступна
        S-->>C: { ok: false, unavailable: true }, поле ввода выключается
    else доступна
        S->>M: поиск по (eventId, userId, clientMsgId)
        alt уже сохранено
            S-->>C: { ok: true, duplicate: true } без повторной рассылки
        else новое
            S->>M: insert (уникальный индекс против одновременного повтора)
            S->>P: автор не удален? мероприятие то же (created_at)?
            alt удалены во время записи
                S->>M: обезличить или удалить
                S-->>C: { ok: false, revoked: true }
            else
                S-->>C: { ok: true, message }
                S--)C: chat:message остальным в комнате event:id
            end
        end
    end
```

Права на чат: активная регистрация (участник), владелец мероприятия, администратор; после отмены или завершения мероприятия – только чтение (`chat:readonly`), при потере доступа – `chat:revoked`.
