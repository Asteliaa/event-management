# EventHub — конференции, вебинары и встречи с регистрацией и напоминаниями

Курсовая работа по дисциплине «Интернет-технологии и веб-программирование» (БГУИР), тема №11. Название рабочее.

## Что это

Веб-приложение для проведения мероприятий. Гость смотрит каталог. Участник регистрируется (при нехватке мест встает в лист ожидания), получает напоминания и уведомления, читает объявления и пишет в чат мероприятия, получает QR-билет и добавляет мероприятие в свой календарь (файл .ics). Войти на компьютере можно, отсканировав QR-код телефоном, где вход уже выполнен. Организатор создает, публикует, переносит и отменяет мероприятия, настраивает форму регистрации, отмечает посещение сканером QR-билетов с живым счетчиком пришедших и выгружает участников в CSV. Администратор управляет пользователями, категориями и всеми мероприятиями.

Вне объема: отзывы, оплата. Письма отправляются при восстановлении пароля и как напоминания о мероприятии (отключаются в профиле, см. [docs/email-reminders.md](docs/email-reminders.md)).

## Стек и схема

- **Клиент:** React 19, React Router 7, Context API + useReducer, axios, Socket.IO client, Vite.
- **Сервер:** Node.js 22, Express 4, Socket.IO, Zod, JWT, bcrypt, Swagger UI.
- **Базы:** PostgreSQL 16 (Sequelize 6, миграции Umzug) и MongoDB 7 (Mongoose 9) одновременно; Redis 7 (node-redis, `@socket.io/redis-adapter`, `rate-limit-redis`) – для нескольких экземпляров сервера.
- **QR:** `qrcode` (SVG на сервере), `jsqr` и BarcodeDetector (распознавание в браузере).
- **Инфраструктура:** Docker Compose, nginx, Jest + Supertest, GitHub Actions.

```mermaid
flowchart LR
    C["Клиент<br/>React SPA"] -- "REST /api/v1<br/>Socket.IO" --> S["Сервер<br/>Express + Socket.IO"]
    S -- Sequelize --> P[("PostgreSQL<br/>все данные и права")]
    S -- Mongoose --> M[("MongoDB<br/>сообщения чата")]
    S -- node-redis --> R[("Redis<br/>события между экземплярами,<br/>лимиты, QR-сессии")]
```

| Данные | База |
|---|---|
| Пользователи, роли, мероприятия, регистрации, лист ожидания, вопросы и ответы, напоминания, уведомления, избранное, объявления, токены | PostgreSQL (13 таблиц) |
| Права доступа к чату | вычисляются по PostgreSQL |
| Сообщения чата мероприятий | MongoDB, коллекция `chat_messages` |

Без MongoDB приложение работает, а чат показывает «временно недоступен». Без Redis работает один экземпляр сервера (вход по QR выключен). Роли хранилищ, поведение при отказах и выбор блокировки фоновых задач – [docs/architecture.md](docs/architecture.md); диаграммы – [docs/diagrams/](docs/diagrams/).

## Запуск через Docker

Нужны Docker Desktop (или Docker Engine с Compose).

```bash
git clone https://github.com/Asteliaa/event-management.git
cd event-management
git checkout coursework/mongo-chat
cp .env.example .env              # задать POSTGRES_PASSWORD, MONGO_PASSWORD, JWT_SECRET, TICKET_SECRET, SEED_ADMIN_PASSWORD
docker compose up --build -d      # сначала сервис migrate применяет миграции, затем стартуют два экземпляра backend
docker compose exec backend npm run seed    # демо-данные (только в пустые базы)
```

Приложение: http://localhost, API: http://localhost/api/v1, документация API: http://localhost/api/docs. Наружу опубликован только порт nginx (другой – переменная `FRONTEND_PORT`); заголовок ответа `X-Instance` показывает, какой экземпляр backend ответил. Остановка: `docker compose down` (данные остаются в томах).

Состав: `frontend` (nginx: статика и балансировка по кругу), `backend` × 2, `migrate` (разовый), `postgres`, `mongo`, `redis`; почему клиент Socket.IO подключается только по WebSocket – [docs/architecture.md](docs/architecture.md#несколько-экземпляров-backend-docker-compose). Проверка готовности экземпляра: `GET /api/v1/ready`.

Базы доступны только внутри сети Compose. Консоль PostgreSQL: `docker compose exec postgres psql -U eventhub eventhub`.

## Запуск без Docker

Нужны Node.js 22 (минимум 20.19), PostgreSQL 16 и MongoDB 7. Redis 7 необязателен: без `REDIS_URL` сервер работает одним экземпляром, а вход по QR-коду выключен.

> Используйте отдельные новые базы: миграции и `npm run seed -- --reset` изменяют данные (`--reset` очищает таблицы PostgreSQL и коллекцию `chat_messages`).

```bash
npm install
cp .env.example .env              # DATABASE_URL, MONGO_URI, JWT_SECRET, TICKET_SECRET; REDIS_URL – по желанию
npm run db:migrate                # status – состояние, down – откат последней миграции
npm run seed                      # демо-данные
npm run dev                       # сервер http://localhost:3000
```

Во втором терминале:

```bash
cd client
npm install
cp .env.example .env              # VITE_API_URL=/api/v1
npm run dev                       # клиент http://localhost:5173
```

**Связь клиента и сервера в разработке.** Клиент обращается к относительным адресам `/api/v1` и `/socket.io`, а dev-сервер Vite (`client/vite.config.js`) проксирует их на `http://localhost:3000` (другой адрес – переменная `VITE_PROXY_TARGET`; для Socket.IO включен `ws: true`). Браузер видит один источник, поэтому CORS на сервере не ослаблен: он по-прежнему пропускает только адреса из `CLIENT_URL`. В публичной сборке адрес API задает `VITE_API_URL` (в Docker за nginx – тот же относительный `/api/v1`).

Если своей MongoDB нет: `docker run -d --name eventhub-mongo -p 127.0.0.1:27017:27017 mongo:7`.

### Письма (восстановление пароля и напоминания)

В разработке письма перехватывает Mailpit и показывает на http://localhost:8025, наружу они не уходят. Напоминания о мероприятиях уходят письмом тем же SMTP через отдельный проход планировщика (параметры `EMAIL_REMINDERS_*` в `.env.example`, подробности – [docs/email-reminders.md](docs/email-reminders.md)); без `SMTP_HOST` письма не отправляются.

- С Docker Compose: `SMTP_HOST=mailpit docker compose --profile mail up -d`.
- Без Compose: `docker run --rm -d --name eventhub-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.27.1`, в `.env`: `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `APP_URL=http://localhost:5173`.

## Учетные записи демо-данных

Все данные вымышленные.

| Роль | Email | Пароль |
|---|---|---|
| Администратор | `admin@demo.eventhub.local` | значение `SEED_ADMIN_PASSWORD` (в `.env.example` – `admin12345`) |
| Организатор | `organizer@demo.eventhub.local` | `user12345` |
| Участники | `anna@`, `ivan@`, `olga@demo.eventhub.local` | `user12345` |

## Тесты

Тестам нужны отдельные пустые базы с именами на `_test`: перед прогоном они очищаются.

```bash
docker run --rm -d --name eventhub-test-db -e POSTGRES_USER=eventhub -e POSTGRES_PASSWORD=test_only \
  -e POSTGRES_DB=eventhub_test -p 127.0.0.1:5434:5432 postgres:16-alpine
docker run --rm -d --name eventhub-test-mongo -p 127.0.0.1:27018:27017 mongo:7
docker run --rm -d --name eventhub-test-redis -p 127.0.0.1:6380:6379 redis:7-alpine

TEST_DATABASE_URL=postgres://eventhub:test_only@127.0.0.1:5434/eventhub_test \
TEST_MONGO_URI=mongodb://127.0.0.1:27018/eventhub_chat_test \nTEST_REDIS_URL=redis://127.0.0.1:6380 npm test

docker stop eventhub-test-db eventhub-test-mongo eventhub-test-redis

cd client && npm test && npm run lint && npm run build
```

Без `TEST_REDIS_URL` тесты Redis (адаптер, общие лимиты, вход по QR) пропускаются, остальные идут. В PowerShell переменные задаются отдельно (`$env:TEST_DATABASE_URL = '...'`), затем `npm test`; можно также записать их в `.env`. Журналы прогонов – в [docs/state/test-runs/](docs/state/test-runs/).

### Сквозные тесты и смоук-тест

```bash
# стек запущен (docker compose up или npm start + cd client && npm run dev), демо-данные загружены
cd e2e && npm ci && npx playwright install chromium
E2E_DEMO_PASSWORD=user12345 E2E_ADMIN_PASSWORD='<пароль администратора из seed>' npx playwright test

# 50 одновременных записей на мероприятие с 20 местами
SMOKE_ORGANIZER_PASSWORD=user12345 node scripts/smoke-registrations.js
```

Скриншоты экранов (светлая и тёмная темы, 1280 и 390 пикселей) – в [docs/screenshots/](docs/screenshots/).

## Структура папок

```
server.js            точка входа: PostgreSQL, MongoDB, HTTP + Socket.IO, планировщики
src/
  routes/ → validators/ → controllers/ → services/ → models/    слои сервера
  middleware/        авторизация, валидация, ошибки, ограничение частоты
  db/                подключения к PostgreSQL и MongoDB, запуск миграций
  socket/            Socket.IO: авторизация, комнаты, чат, уведомления
  jobs/              планировщик напоминаний, сверка чата
  config/, utils/
migrations/          миграции схемы PostgreSQL
scripts/             migrate.js, seed.js, chat-reconcile.js
tests/               тесты сервера (Jest)
client/src/          React: api, context, hooks, routes, components, pages, styles, utils
client/tests/        тесты клиента (node --test)
docs/                документация
```

| Документ | О чем |
|---|---|
| [docs/domain-rules.md](docs/domain-rules.md) | модули, роли и права, правила мероприятий, регистраций, объявлений, аккаунта |
| [docs/architecture.md](docs/architecture.md) | компоненты и работа двух баз |
| [docs/er.md](docs/er.md) | ER-диаграмма, таблицы, коллекция MongoDB |
| [docs/api.md](docs/api.md), [docs/openapi.yaml](docs/openapi.yaml) | REST API и события Socket.IO |
| [docs/deploy.md](docs/deploy.md) | развертывание (пока не выполнялось) |
| [docs/state/](docs/state/README.md) | что реализовано, проверено и принято |

## Карта веток

| Ветка | Что в ней |
|---|---|
| `coursework/mongo-chat` | **текущая курсовая** |
| `coursework/scale` | финальный состав до слияния в `coursework/mongo-chat`: Redis, два экземпляра, QR-билеты, календарь, вход по QR, материалы записки |
| `coursework/postgres` | снимок на контрольной точке К3: только PostgreSQL |
| `docs/coursework-state` | устаревшая документация на 20.11; актуальная – `docs/state/` в текущей ветке |
| `lab21` … `lab28` | лабораторные ЛР1–ЛР8, из которых выросла курсовая |
| `pz21` | практическое задание |
| `main` | указатель по лабораторным; курсовая в него не слита |
| `claude/project-thread-*` | исторические версии (MongoDB, эксперименты с дизайном) |
