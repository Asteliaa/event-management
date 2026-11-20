# Архитектура

## Сейчас в коммите `9ff5a46`: одна база PostgreSQL

```mermaid
flowchart LR
    subgraph Browser["Браузер: React SPA (Vite)"]
        Pages["Страницы и компоненты"]
        Ctx["Контексты: Auth, Socket,<br/>Notification, Theme"]
        Api["api/ (axios, перехватчики)"]
    end

    subgraph Node["Node.js 22: server.js"]
        App["Express app<br/>helmet, cors, json, Swagger"]
        Routes["/api/v1: маршруты → Zod → контроллеры"]
        Svc["Сервисы: auth, account, event,<br/>registration, question, waitlist,<br/>announcement, reminder, notification,<br/>chat, stats, mail"]
        IO["Socket.IO: JWT, комнаты event:id,<br/>user:id, чат, уведомления"]
        Sched["reminderScheduler<br/>раз в 30 с"]
    end

    PG[("PostgreSQL 16<br/>14 таблиц, включая messages")]
    SMTP[["SMTP / Mailpit<br/>письма восстановления пароля"]]

    Pages --> Api -- "HTTP JSON" --> App --> Routes --> Svc
    Ctx -- WebSocket --> IO
    IO --> Svc
    Svc -- "Sequelize, транзакции,<br/>блокировки строк" --> PG
    Sched --> Svc
    Svc -- "после фиксации" --> IO
    Svc --> SMTP
```

## С патчем чата: PostgreSQL + MongoDB (реализовано, не закоммичено)

```mermaid
flowchart LR
    subgraph Browser["Браузер: React SPA"]
        UI["Страницы"]
        Chat["EventChat<br/>clientMsgId, chat:status"]
    end

    subgraph Node["Node.js: Express + Socket.IO"]
        REST["REST API /api/v1"]
        WS["Socket.IO"]
        Svc["Сервисы предметной области"]
        ChatSvc["chat.service<br/>права, история, отправка,<br/>обезличивание, сверка"]
        Jobs["Планировщики:<br/>напоминания 30 с,<br/>сверка чата 10 мин"]
        Health["/health: db + mongo"]
    end

    PG[("PostgreSQL<br/>источник истины:<br/>пользователи, мероприятия,<br/>участие, права")]
    MG[("MongoDB 7<br/>chat_messages")]

    UI -- HTTP --> REST --> Svc
    Chat -- WebSocket --> WS --> ChatSvc
    Svc -- Sequelize --> PG
    ChatSvc -- "права и статус автора,<br/>мероприятия" --> PG
    ChatSvc -- Mongoose --> MG
    Svc -- "после фиксации: удаление<br/>аккаунта или черновика" --> ChatSvc
    Jobs --> PG
    Jobs -- "сверка по PostgreSQL" --> MG
    Health --> PG
    Health -.-> MG
```

Ключевые решения по двум базам (подробно – `docs/architecture.md` в патче):

- MongoDB хранит только сообщения чата: они только добавляются, читаются по одному мероприятию и не участвуют в транзакциях с местами, очередью и уведомлениями. К1–К3 и все остальное остаются в PostgreSQL (решение Русланы 19.11).
- Общей транзакции нет: изменение сначала фиксируется в PostgreSQL, затем применяется к MongoDB; пропущенное выполняет идемпотентная сверка (при подключении к MongoDB, раз в 10 минут, командой `npm run chat:reconcile`).
- Недоступность MongoDB не останавливает приложение: REST, регистрации, очередь, объявления работают, чат показывает «временно недоступен», `/health` отвечает 200 со `status: "degraded"`.
- Без брокеров, отдельных сервисов и outbox-таблицы.

## Слои сервера

```mermaid
flowchart TB
    Req["HTTP-запрос"] --> MW["middleware: helmet, cors, json,<br/>rateLimit, noStore"]
    MW --> R["routes/*.routes.js"]
    R --> Auth["middleware/auth.js<br/>JWT, token_version, роли"]
    Auth --> V["middleware/validate.js<br/>схемы validators/ (Zod)"]
    V --> Ctl["controllers/<br/>разбор запроса, ответ"]
    Ctl --> S["services/<br/>бизнес-правила, транзакции"]
    S --> M["models/ (Sequelize)<br/>+ ChatMessage (Mongoose, патч)"]
    S --> N["socket/notify.js<br/>рассылка после фиксации"]
    Ctl -.ошибка.-> EH["errorHandler<br/>{ error: { status, code, message, details } }"]
```

Состав `src/`: 11 контроллеров, 10 файлов маршрутов, 17 сервисов, 13 моделей Sequelize (+ `ChatMessage` в патче), 7 валидаторов, планировщик напоминаний (+ сверка чата в патче).

## Клиент

```mermaid
flowchart TB
    Main["main.jsx"] --> Prov["Провайдеры: Theme → Auth → Socket → Notification"]
    Prov --> App["App.jsx: React Router 7"]
    App --> Pub["Публичные: главная, каталог,<br/>карточка, о проекте, восстановление пароля"]
    App --> Guest["GuestRoute: вход, регистрация"]
    App --> Prot["ProtectedRoute: уведомления, профиль<br/>(регистрации, очередь, избранное,<br/>напоминания, настройки)"]
    App --> Org["ProtectedRoute (организатор):<br/>мои мероприятия, форма мероприятия"]
    App --> Adm["ProtectedRoute (админ, lazy):<br/>статистика, мероприятия,<br/>категории, пользователи"]
    Pub --> Comp["components/events: EventChat, WaitlistPanel,<br/>AnnouncementsPanel, ReminderPanel, AnswersModal,<br/>ParticipantsModal, QuestionsEditor, TransferModal"]
```

## Развертывание в Docker Compose

```mermaid
flowchart LR
    User(("Пользователь")) -- ":80" --> FE["frontend<br/>nginx + сборка React"]
    User -- ":5000 API" --> BE
    FE -- "/api, /socket.io" --> BE["backend<br/>node scripts/migrate.js up<br/>&& node server.js"]
    subgraph db["сеть db (internal, без выхода наружу)"]
        PG[("postgres:16-alpine<br/>том pg-data")]
        MG[("mongo:7<br/>том chat-mongo-data<br/>(только с патчем)")]
    end
    BE --> PG
    BE -.-> MG
    BE -. "профиль mail" .-> MP["mailpit<br/>127.0.0.1:8025"]
```

- Пароли и секреты берутся только из `.env` (`${VAR:?…}`), в репозитории их нет.
- Том прежней версии на MongoDB (`event-management_mongo-data`) не используется и не удаляется; с патчем для чата создается отдельный том `chat-mongo-data`.
- Облачный вариант описан в `render.yaml` (backend) и `client/netlify.toml` (frontend); провайдер окончательно не выбран, развертывание не выполнялось.
