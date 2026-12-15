# MeetGrid — конференции, вебинары и встречи с регистрацией и напоминаниями

[![CI](https://github.com/Asteliaa/event-management/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/Asteliaa/event-management/actions/workflows/ci.yml)

MeetGrid – веб-сервис для организации мероприятий. Организатор публикует конференции, вебинары и встречи, участники записываются на них, получают напоминания и приходят по QR-билету.

**Версия 1.0.0** (релиз курсовой работы). Публичный адрес: https://meetgrid.up.railway.app. Что вошло в релиз – [CHANGELOG.md](CHANGELOG.md), итоговые проверки и цифры – [docs/state/coursework-facts.md](docs/state/coursework-facts.md).

## Возможности

- Каталог мероприятий с фильтрами: гость смотрит афишу без входа.
- Регистрация с вопросами формы; при нехватке мест участник встает в лист ожидания.
- Напоминания и уведомления в приложении и по почте, объявления организатора, чат мероприятия в реальном времени.
- QR-билет, чек-ин организатором со сканера, добавление мероприятия в календарь (файл .ics), вход на компьютере по QR-коду с телефона.
- Помощник Грид: чат подбора мероприятий обычным текстом, карточки берутся только из базы; без ключа ИИ работает запасной режим на правилах ([docs/assistant.md](docs/assistant.md)).
- Три роли: участник, организатор, администратор; кабинет организатора и консоль администратора.
- Светлая и тёмная темы, адаптивный интерфейс.

Вне объема: отзывы, оплата. Письма отправляются при восстановлении пароля и как напоминания о мероприятии (отключаются в профиле, см. [docs/email-reminders.md](docs/email-reminders.md)).

## Стек

- **Клиент:** React 19, React Router 7, Vite, axios, Socket.IO client.
- **Помощник Грид:** любой OpenAI-совместимый провайдер (по умолчанию Groq), необязателен.
- **Сервер:** Node.js 22, Express 4, Socket.IO, Zod, JWT, bcrypt, helmet, Swagger UI.
- **Базы:** PostgreSQL 16 (Sequelize 6, миграции Umzug), MongoDB 7 (Mongoose, только чат), Redis 7.
- **Инфраструктура:** Docker Compose, nginx, GitHub Actions, Jest + Supertest, Playwright.

## Архитектура

Клиент – одностраничное приложение на React, оно обращается к серверу по REST (`/api/v1`) и Socket.IO. Сервер на Express разделен на слои: маршруты, валидация, контроллеры, сервисы, модели. Все данные и права доступа хранятся в PostgreSQL, сообщения чата – в MongoDB, а Redis связывает несколько экземпляров сервера (события Socket.IO, общие лимиты запросов, сессии входа по QR).

Без MongoDB приложение работает, а чат показывает «временно недоступен»; без Redis работает один экземпляр сервера. Помощник Грид – модуль `src/assistant` на сервере: модель переводит запрос в фильтры, мероприятия ищет обычный поиск по PostgreSQL, кеш и лимиты лежат в Redis. Роли хранилищ, поведение при отказах и выбор блокировки фоновых задач – в [docs/architecture.md](docs/architecture.md); диаграммы – в [docs/diagrams/](docs/diagrams/).

## Запуск через Docker Compose

Нужны Docker Desktop (или Docker Engine с Compose).

```bash
git clone https://github.com/Asteliaa/event-management.git
cd event-management
cp .env.example .env              # задать POSTGRES_PASSWORD, MONGO_PASSWORD, JWT_SECRET, TICKET_SECRET, SEED_ADMIN_PASSWORD, SEED_DEMO_PASSWORD
docker compose up --build -d      # сначала сервис migrate применяет миграции, затем стартуют два экземпляра backend
docker compose exec backend npm run seed    # демо-данные (только в пустые базы)
```

Приложение: http://localhost, API: http://localhost/api/v1, документация API: http://localhost/api/docs. Наружу опубликован только порт nginx (другой – переменная `FRONTEND_PORT`); заголовок ответа `X-Instance` показывает, какой экземпляр backend ответил. Остановка: `docker compose down` (данные остаются в томах).

Состав: `frontend` (nginx: статика и балансировка по кругу), `backend` × 2, `migrate` (разовый), `postgres`, `mongo`, `redis`; почему клиент Socket.IO подключается только по WebSocket – [docs/architecture.md](docs/architecture.md#несколько-экземпляров-backend-docker-compose). Проверка готовности экземпляра: `GET /api/v1/ready`.

Базы доступны только внутри сети Compose. Консоль PostgreSQL: `docker compose exec postgres psql -U eventhub eventhub`. Имена пользователя и баз `eventhub`, `eventhub_chat` – технические, они остались от прежнего названия проекта и пользователю нигде не показываются.

## Запуск без Docker

Нужны Node.js 22 (минимум 20.19), PostgreSQL 16 и MongoDB 7. Redis 7 необязателен: без `REDIS_URL` сервер работает одним экземпляром, а вход по QR-коду выключен.

> Используйте отдельные новые базы: миграции и `npm run seed -- --reset` изменяют данные (`--reset` очищает таблицы PostgreSQL и коллекцию `chat_messages`).

```bash
npm install
cp .env.example .env              # DATABASE_URL, MONGO_URI, JWT_SECRET, TICKET_SECRET; REDIS_URL – по желанию
npm run db:migrate                # status – состояние, down – откат последней миграции
npm run seed                      # демо-данные
npm run dev                       # сервер http://localhost:5000
```

Во втором терминале:

```bash
cd client
npm install
cp .env.example .env              # VITE_API_URL=/api/v1
npm run dev                       # клиент http://localhost:5173
```

**Связь клиента и сервера в разработке.** Клиент обращается к относительным адресам `/api/v1` и `/socket.io`, а dev-сервер Vite (`client/vite.config.js`) проксирует их на `http://localhost:5000` (другой адрес – переменная `VITE_PROXY_TARGET`; для Socket.IO включен `ws: true`). Браузер видит один источник, поэтому CORS на сервере не ослаблен: он по-прежнему пропускает только адреса из `CLIENT_URL`. В публичной сборке адрес API задает `VITE_API_URL` (в Docker за nginx – тот же относительный `/api/v1`).

Если своей MongoDB нет: `docker run -d --name meetgrid-mongo -p 127.0.0.1:27017:27017 mongo:7`.

### Письма (восстановление пароля и напоминания)

В разработке письма перехватывает Mailpit и показывает на http://localhost:8025, наружу они не уходят. Напоминания о мероприятиях уходят письмом тем же SMTP через отдельный проход планировщика (параметры `EMAIL_REMINDERS_*` в `.env.example`, подробности – [docs/email-reminders.md](docs/email-reminders.md)); без `SMTP_HOST` письма не отправляются.

- С Docker Compose: `SMTP_HOST=mailpit docker compose --profile mail up -d`.
- Без Compose: `docker run --rm -d --name meetgrid-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.27.1`, в `.env`: `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `APP_URL=http://localhost:5173`.

## Демо-роли

После `npm run seed` создаются вымышленные учетные записи. Пароли не хранятся в репозитории: они задаются переменными окружения `SEED_ADMIN_PASSWORD` (администратор) и `SEED_DEMO_PASSWORD` (организатор и участники) при запуске seed. В production обе переменные обязательны.

| Роль | Email |
|---|---|
| Администратор | `admin@demo.meetgrid.local` |
| Организатор | `organizer@demo.meetgrid.local` |
| Участники | `anna@`, `ivan@`, `olga@demo.meetgrid.local` |

## Тесты

Тестам нужны отдельные пустые базы с именами на `_test`: перед прогоном они очищаются.

```bash
docker run --rm -d --name meetgrid-test-db -e POSTGRES_USER=eventhub -e POSTGRES_PASSWORD=test_only \
  -e POSTGRES_DB=eventhub_test -p 127.0.0.1:5434:5432 postgres:16-alpine
docker run --rm -d --name meetgrid-test-mongo -p 127.0.0.1:27018:27017 mongo:7
docker run --rm -d --name meetgrid-test-redis -p 127.0.0.1:6380:6379 redis:7-alpine

TEST_DATABASE_URL=postgres://eventhub:test_only@127.0.0.1:5434/eventhub_test \
TEST_MONGO_URI=mongodb://127.0.0.1:27018/eventhub_chat_test \
TEST_REDIS_URL=redis://127.0.0.1:6380 npm test

docker stop meetgrid-test-db meetgrid-test-mongo meetgrid-test-redis

npm run test:client      # тесты клиента
npm run build            # сборка клиента
```

Без `TEST_REDIS_URL` тесты Redis (адаптер, общие лимиты, вход по QR) пропускаются, остальные идут. В PowerShell переменные задаются отдельно (`$env:TEST_DATABASE_URL = '...'`), затем `npm test`; можно также записать их в `.env`.

### Оценка помощника

```bash
npm run assistant:eval   # эталон из 40 запросов: режим правил; режим модели – при заданном AI_API_KEY
```

Тесты помощника идут в обычном `npm test` без ключа и сети (клиент модели подменяется). Результаты и ограничения – в [docs/assistant.md](docs/assistant.md).

### Сквозные тесты и смоук-тест

```bash
# стек запущен (docker compose up или npm start + cd client && npm run dev), демо-данные загружены
cd e2e && npm ci && npx playwright install chromium && cd ..
E2E_DEMO_PASSWORD='<SEED_DEMO_PASSWORD>' E2E_ADMIN_PASSWORD='<SEED_ADMIN_PASSWORD>' npm run e2e

# 50 одновременных записей на мероприятие с 20 местами (создаёт данные, только на своём стенде)
SMOKE_ORGANIZER_PASSWORD='<SEED_DEMO_PASSWORD>' node scripts/smoke-registrations.js

# проверка развёрнутого сайта: только чтение (GET), пароли не нужны
npm run smoke:prod -- https://meetgrid.up.railway.app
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
  assistant/         помощник Грид: правила, запрос к модели, поиск, кеш
  config/, utils/
migrations/          миграции схемы PostgreSQL
scripts/             migrate.js, seed.js, deploy-prepare.js, smoke-prod.js и др.
tests/               тесты сервера (Jest)
client/src/          React: api, context, hooks, routes, components, pages, styles, utils
client/tests/        тесты клиента (node --test, Vitest)
e2e/                 сквозные тесты (Playwright)
docs/                документация
```

| Документ | О чем |
|---|---|
| [docs/domain-rules.md](docs/domain-rules.md) | модули, роли и права, правила мероприятий, регистраций, объявлений, аккаунта |
| [docs/assistant.md](docs/assistant.md) | помощник Грид: как устроен, провайдер и переменные, лимиты, оценка качества |
| [docs/architecture.md](docs/architecture.md) | компоненты и работа двух баз |
| [docs/er.md](docs/er.md) | ER-диаграмма, таблицы, коллекция MongoDB |
| [docs/api.md](docs/api.md), [docs/openapi.yaml](docs/openapi.yaml) | REST API и события Socket.IO |
| [docs/deploy.md](docs/deploy.md), [docs/deploy-railway.md](docs/deploy-railway.md) | развертывание |
| [docs/ci-cd.md](docs/ci-cd.md) | CI и деплой |
| [CHANGELOG.md](CHANGELOG.md) | что вошло в версию 1.0.0 |
| [docs/state/coursework-facts.md](docs/state/coursework-facts.md) | цифры для пояснительной записки: тесты, покрытие, axe, Lighthouse, состав |
| [docs/state/](docs/state/README.md) | что реализовано и проверено |

## Ветки

Интеграционная ветка – `develop`. Каждый этап ведется в своей ветке от свежего `develop` и вливается в нее через pull request с merge-коммитом. Подробнее – [docs/state/06-history-and-branches.md](docs/state/06-history-and-branches.md).

## Лабораторные работы

Учебные лабораторные работы по дисциплине лежат в отдельных ветках и наращивают друг друга; инструкция запуска – в README нужной ветки.

| Работа | Ветка | Что сделано |
|---|---|---|
| ЛР1 | [`lab21`](../../tree/lab21) | REST API на Express, данные в памяти |
| ЛР2 | [`lab22`](../../tree/lab22) | PostgreSQL, Sequelize, миграции и сиды |
| ЛР3 | [`lab23`](../../tree/lab23) | JWT, bcrypt, роли, автотесты |
| ЛР4 | [`lab24`](../../tree/lab24) | React-клиент, состояние и `localStorage` |
| ЛР5 | [`lab25`](../../tree/lab25) | Клиент работает с API: axios, оптимистичные обновления, поиск |
| ЛР6 | [`lab26`](../../tree/lab26) | MongoDB и Mongoose, вложенные регистрации |
| ЛР7 | [`lab27`](../../tree/lab27) | Socket.IO: чат мероприятий, уведомления |
| ЛР8 | [`lab28`](../../tree/lab28) | Docker и Docker Compose |
