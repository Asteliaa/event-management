# Факты для пояснительной записки MeetGrid

Все цифры сняты 13.12.2026 с ветки `chore/release-1.0` (основа – `develop`, `4752d89`). Журналы лежат в `docs/state/test-runs/` и названы `2026-12-14_final_*` по плану релиза; в строках таблиц указано, из какого журнала взято число. Цифра без ссылки на журнал считана командой, которая приведена рядом.

Среда прогонов: облачный контейнер Linux, Node.js 22.23.5, npm 10.9.9, PostgreSQL 16, MongoDB 7 (Docker), Redis 7. Публичный адрес https://meetgrid.up.railway.app из облака недоступен (прокси), поэтому прогоны локальные; проверка по боевому адресу – `npm run smoke:prod -- <адрес>` (см. [deploy-railway.md](../deploy-railway.md)).

## 1. Тесты и качество

| Что | Результат | Журнал |
|---|---|---|
| Сервер (Jest, `--runInBand`, с PostgreSQL, MongoDB и Redis) | 41 набор, **583 теста**, все прошли | [server-tests](test-runs/2026-12-14_final_server-tests.txt) |
| Покрытие сервера (`src/`) | операторы 95,30 %, ветви 85,82 %, функции 94,83 %, строки 97,18 % | там же |
| Клиент, `node --test` (чистые функции: время, часовые пояса, API-адрес, аналитика и др.; `client/tests/*.test.js`, 8 файлов) | 35 тестов, все прошли | [client-tests](test-runs/2026-12-14_final_client-tests.txt) |
| Клиент, Vitest (компоненты в jsdom; `client/tests/ui/*.test.jsx`, 10 файлов) | 66 тестов, все прошли | там же |
| **Клиент всего** | **101 тест** (35 + 66), `npm --prefix client test` запускает оба набора | там же |
| Покрытие клиента, Vitest | операторы 63,02 %, ветви 57,18 %, функции 58,00 %, строки 65,09 % (считается только по файлам, загруженным тестами) | там же |
| Сквозные тесты Playwright (Chromium) | 33 теста из 33 по файлам: регистрация и билет 1, лист ожидания 1, вход по QR 1, чек-ин организатора 1, чат 1, администратор 1, мобильная версия 5 (360 и 390 px, две темы + проверка meta viewport), помощник Грид 1, журнал входа 1, адаптивность 15 (7 размеров × 2 темы + meta viewport), нижний лист и окна на телефоне 5 | [e2e](test-runs/2026-12-14_final_e2e.txt) |
| ESLint (сервер и клиент, `--max-warnings 0`) | 0 ошибок, 0 предупреждений | `npm run lint`, `npm --prefix client run lint` |
| oxlint (`oxlint@latest` по `src`, `client/src`, `tests`, `e2e`, `scripts`, `migrations`) | 0 предупреждений, 0 ошибок | команда в этой строке |
| axe-core 4.14.1 (WCAG 2.0/2.1/2.2 A и AA, best-practice) | **0 нарушений** на 100 проверках: 25 экранов × светлая и тёмная тема × 1280 и 390 px (гость, участник, организатор, администратор, чат Грида) | [axe](test-runs/2026-12-14_final_axe.txt) |
| Lighthouse 13.8.0 (сборка клиента с gzip, локально) | см. таблицу ниже | [lighthouse](test-runs/2026-12-14_final_lighthouse.txt) |
| `npm audit --omit=dev` | клиент и e2e: 0 уязвимостей; сервер: 1 умеренная (`uuid` < 11.1.1 через `sequelize`, дефект в `v3/v5/v6` с аргументом `buf`; Sequelize его не использует, исправление требует `sequelize@3`, то есть несовместимо) | [audit](test-runs/2026-12-14_final_audit.txt) |
| `npm audit` с dev-зависимостями | сервер: ещё две умеренные (`glob`, `minimatch` в цепочке Jest); в CI порог `--audit-level=high`, он проходит | там же |
| Docker Compose на новых томах | 6 контейнеров здоровы (backend ×2, frontend, postgres, mongo, redis), `/api/v1/ready`: `db up`, `mongo up`, `redis up`, запросы идут на оба экземпляра | [compose](test-runs/2026-12-14_final_compose.txt) |
| Смоук 50 → 20 (50 участников одновременно на 20 мест) | 20 записей `registered`, 30 ответов 409, мест осталось 0, ошибок 5xx нет, 433 мс | [smoke](test-runs/2026-12-14_final_smoke-50-20.txt) |

В ходе прогона axe нашёл одно замечание (имя ссылки профиля в боковой панели консоли не содержало видимого текста); исправлено в этом же релизе, повторный прогон – 0 нарушений.

### Lighthouse (оценки 0–100)

| Страница | Режим | Произв. | Доступн. | Реком. | SEO | LCP, мс | CLS | TBT, мс |
|---|---|---|---|---|---|---|---|---|
| Главная | компьютер | 99 | 100 | 96 | 91 | 248 | 0,066 | 0 |
| Главная | телефон | 99 | 100 | 96 | 91 | 909 | 0,043 | 80 |
| Афиша | компьютер | 100 | 100 | 96 | 91 | 696 | 0,000 | 0 |
| Афиша | телефон | 94 | 100 | 96 | 91 | 3132 | 0,000 | 37 |
| Мероприятие | компьютер | 100 | 100 | 96 | 91 | 698 | 0,000 | 0 |
| Мероприятие | телефон | 94 | 100 | 96 | 91 | 3123 | 0,000 | 28 |
| Вход | компьютер | 100 | 100 | 96 | 91 | 680 | 0,000 | 0 |
| Вход | телефон | 97 | 100 | 96 | 91 | 2617 | 0,000 | 61 |

Телефонный режим – встроенная эмуляция Lighthouse (замедление сети и процессора), компьютерный – профиль desktop. Замеры локальные, не по боевому адресу.

## 2. Состав приложения

| Показатель | Значение | Как получено |
|---|---|---|
| Маршрутов HTTP в Express | **80**: 75 эндпоинтов REST API v1 с бизнес-логикой и 5 служебных (`GET /api/openapi.json`, `GET /api/v1/health`, `GET /api/v1/ready`, `GET /health`, `GET /ready`); Swagger UI – `/api/docs` | обход `app._router` |
| Эндпоинтов REST API v1 | **75** по методам: GET 28, POST 23, PATCH 9, PUT 5, DELETE 10 | обход `app._router` |
| Событий Socket.IO | **23** имени: сервер → клиент 21 (`event:created`, `event:updated`, `event:deleted`, `registration:created`, `registration:cancelled`, `announcement:changed`, `notification:new`, `chat:message`, `chat:status`, `chat:typing`, `chat:revoked`, `chat:readonly`, `room:joined`, `room:left`, `user:connected`, `user:disconnected`, `users:online`, `server:instance`, `checkin:new`, `qr:approved`, `qr:rejected`); клиент → сервер 4 (`event:join`, `event:leave`, `chat:message`, `chat:typing`), два из них общие с серверной стороной | `grep` по `src` и `client/src` |
| Таблиц PostgreSQL | 14 в схеме `public`: 13 прикладных (`users`, `categories`, `events`, `registrations`, `registration_questions`, `registration_answers`, `waitlist_entries`, `waitlist_answers`, `announcements`, `reminders`, `notifications`, `favorites`, `password_reset_tokens`) и служебная `sequelize_meta` (журнал миграций) | `psql` в Compose |
| Коллекций MongoDB | 2: `chat_messages` (сообщения чата), `checkin_scans` (журнал сканов билетов) | `mongosh` в Compose |
| Миграций | 11 файлов в `migrations/` (Umzug) | `ls migrations` |
| Демо-данные после `seed` и `seed:showcase` | 110 мероприятий (107 опубликовано, 2 черновика, 1 отменено; 22 конференции, 46 встреч, 42 вебинара), 45 пользователей, 5 категорий, 2618 регистраций, 1 запись в листе ожидания, 8 сообщений чата | `psql`, `mongosh` на чистой базе |
| Сущностей с полным CRUD | 7 (см. [STATUS.md](STATUS.md), раздел «CRUD по сущностям») | STATUS.md |
| Файлов под контролем git | 654 файла, 201 коммит в `develop` на момент съёмки | `git ls-files`, `git rev-list --count HEAD` |

## 3. Строки кода по частям (cloc, без пустых строк и комментариев)

| Часть | Файлов | Строк кода |
|---|---|---|
| Сервер `src/` (JavaScript) | 112 | 6455 |
| Клиент `client/src/` (JSX 5261, CSS 1138, JavaScript 643) | 89 | 7042 |
| Тесты сервера `tests/` (JavaScript 6849) | 44 | 6849 |
| Тесты клиента `client/tests/` | 20 | 1057 |
| Сквозные тесты `e2e/` (JavaScript) | 13 | 704 |
| Скрипты `scripts/` | 9 | 1091 |
| Миграции `migrations/` | 11 | 525 |

Файлы JSON (`package-lock.json`, `tests/assistant/eval.json`) в строки кода не включены.

## 4. Версии основных пакетов

Сервер (`package.json`, установлено): Express 4.22.3, Sequelize 6.37.8, `pg` 8.23.1, Mongoose 9.13.4, Socket.IO 4.8.4, `redis` 6.4.0, `@socket.io/redis-adapter` ^8.3.0, `rate-limit-redis` ^6.0.2, Zod ^4.6.7, `jsonwebtoken` ^9.0.3, bcrypt ^6.0.0, Helmet ^8.3.0, `qrcode` ^1.5.4, Nodemailer ^10.2.1, Umzug ^3.8.3. Тесты: Jest ^30.5.2, Supertest ^7.3.1. Линтер: ESLint ^9.39.5 с neostandard ^0.14.1.

Клиент: React 19.3.1, React Router 7.18.5, Vite 8.3.6, Vitest ^5.1.2, Testing Library, Axios ^1.21.0, `jsqr` ^1.4.0, `lucide-react` ^1.70.0, `socket.io-client` ^4.8.4. Сквозные тесты: `@playwright/test` ^1.63.0.

Среда: Node.js 22 (`.nvmrc`), образы `node:22-alpine`, `nginx:1.27-alpine`, `postgres:16-alpine`, `mongo:7`, `redis:7-alpine`.

## 5. Деревья каталогов (глубина 2)

```
.                      client/                 docs/
├── client/            ├── nginx/              ├── adr/
├── docs/              ├── public/             ├── appendix-b/
├── e2e/               ├── src/                ├── diagrams/
├── migrations/        ├── tests/              ├── screenshots/
├── scripts/           ├── Dockerfile          ├── state/
├── src/               ├── index.html          ├── api.md, architecture.md, assistant.md …
├── tests/             └── vite.config.js      └── openapi.yaml
├── Dockerfile
├── docker-compose.yml
├── railway.json
├── server.js
└── package.json

src/                                   client/src/
├── app.js                             ├── App.jsx, main.jsx
├── assistant/  (помощник Грид)        ├── analytics/
├── config/                            ├── api/
├── controllers/                       ├── components/
├── db/                                ├── context/
├── jobs/                              ├── hooks/
├── middleware/                        ├── pages/
├── models/                            ├── routes/
├── routes/                            ├── styles/
├── services/                          └── utils/
├── socket/
├── utils/
└── validators/
```

## 6. Переменные окружения (имена, без значений)

Сервер (читаются из `process.env`): `NODE_ENV`, `PORT`, `HOST`, `INSTANCE_ID`, `RAILWAY_REPLICA_ID`, `LOG_LEVEL`, `TRUST_PROXY`, `SHUTDOWN_TIMEOUT_MS`; `DATABASE_URL`, `DB_SSL`, `DB_LOGGING`; `MONGO_URI`, `MONGO_TIMEOUT_MS`, `MONGO_RETRY_MS`; `REDIS_URL`, `REDIS_CONNECT_TIMEOUT_MS`, `REDIS_RETRY_MAX_MS`; `JWT_SECRET`, `JWT_EXPIRES_IN`, `TICKET_SECRET`; `CLIENT_URL`, `APP_URL`; `API_RATE_LIMIT`, `AUTH_RATE_LIMIT`, `AUTH_RATE_WINDOW_MS`, `RESET_RATE_LIMIT_EMAIL`, `RESET_RATE_LIMIT_IP`, `TEST_RATE_LIMIT`; `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`; `REMINDER_INTERVAL_MS`, `EMAIL_REMINDERS_INTERVAL_MS`, `EMAIL_REMINDERS_BATCH`, `EMAIL_REMINDERS_MAX_ATTEMPTS`, `EMAIL_REMINDERS_RETRY_MS`, `EMAIL_REMINDERS_MAX_AGE_MS`; `CHAT_RECONCILE_INTERVAL_MS`; `QR_LOGIN_TTL_SEC`; `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`, `AI_JSON_MODE`, `ASSISTANT_RATE_PER_MIN`, `ASSISTANT_RATE_PER_DAY`; начальные данные: `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_DEMO_PASSWORD`, `SEED_ON_DEPLOY`; смоук: `SMOKE_BASE_URL`, `SMOKE_ORGANIZER_EMAIL`, `SMOKE_ORGANIZER_PASSWORD`, `SMOKE_USERS`, `SMOKE_CAPACITY`.

Клиент (сборка Vite): `VITE_API_URL`, `VITE_SHOW_DEMO_ACCOUNTS`, `VITE_PLAUSIBLE_DOMAIN`. Сервис `web` на Railway: `BACKEND_UPSTREAM`. Compose: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `MONGO_USER`, `MONGO_PASSWORD`, `MONGO_DB`, `FRONTEND_PORT`. Тесты: `TEST_DATABASE_URL`, `TEST_MONGO_URI`, `TEST_REDIS_URL`.

Полный список с назначением – `.env.example` и [deploy-railway.md](../deploy-railway.md).

## 7. Помощник Грид: оценка (шаг «понять запрос»)

Источник: `npm run assistant:eval`, 40 случаев, дата фиксирована (среда, 9 декабря 2026), журнал [assistant_eval](test-runs/2026-12-14_final_assistant_eval.txt).

**Режим модели не запускался: ключ `AI_API_KEY` владелец добавляет на Railway сам, в облаке его нет.** Ниже только режим правил (запасной, без модели).

| Группа | Случаев | Точность действия | Точность фильтров |
|---|---|---|---|
| простые | 15 | 15/15 (100 %) | 15/15 (100 %) |
| синонимы и опечатки | 10 | 10/10 (100 %) | 8/10 (80 %) |
| размытые | 8 | 5/8 (63 %) | – |
| многоходовые | 4 | 4/4 (100 %) | 4/4 (100 %) |
| не по теме | 3 | 1/3 (33 %) | – |
| **Всего** | **40** | **35/40 (88 %)** | **27/29 (93 %)** |

Не совпало 7 случаев: «помоги выбрать», «мне скучно, придумай что-нибудь», «не могу определиться» (правила ищут вместо уточнения), «напиши мне реферат по истории», «расскажи анекдот» (не распознаны как не по теме), два запроса с лишним словом поиска («как найти работу», «хочу узнать про искусственный интеллект»). Средняя задержка правил около 0,5 мс. Сравнение с моделью в записку не вставлять, пока оно не снято с ключом (прежний журнал от 09.12: [2026-12-09_assistant_eval.txt](test-runs/2026-12-09_assistant_eval.txt) тоже без ключа).
