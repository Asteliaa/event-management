# Готовность курсовой

**Единый источник правды о готовности. Дата: 05.12.2026, финальный состав.** Код – `coursework/mongo-chat`: 05.12 в нее слита `coursework/scale` (fast-forward, `c5b8512`), затем добавлены CI, подготовка к Railway и аналитика Plausible. Все строки с датой 01.12 перепроверены 05.12 на `coursework/mongo-chat`: тесты, Compose, наличие файлов. Подробности по функциям – [FEATURES.md](FEATURES.md).

**Функционал заморожен 05.12.2026** (финальный состав: Redis, два экземпляра backend, QR-билеты и чек-ин, календарь, вход по QR-коду). Дальше в код идут только исправления ошибок. Прежняя заморозка – 01.12.2026.

**Источники:** М – «Рекомендации» методички; С – «Структура пояснительной записки»; Т – тема №11; Б – требование преподавателя о двух базах.

**Статусы:** ✅ есть · ⏳ частично · ❌ нет. **(П)** – проверено напрямую, **(В)** – выведено; после буквы дата. Часы – оценка (В), это работа по доведению пункта, без написания самого текста записки (он оценен отдельной строкой).

## Требования к приложению

| Требование | Источник | Статус | Доказательство | Что сделать | Часы |
|---|---|---|---|---|---|
| Клиент на React | М | ✅ (П, 30.11) | `client/package.json`, сборка в [журнале](test-runs/2026-11-30_coursework-mongo-chat_client.txt) | – | 0 |
| Сервер на Node.js/Express | М | ✅ (П, 30.11) | `server.js`, `src/`, [журнал](test-runs/2026-11-30_coursework-mongo-chat_server.txt) | – | 0 |
| База данных PostgreSQL/MongoDB | М | ✅ (П, 05.12) | запуск в Compose, `/api/v1/ready`: `db up`, `mongo up`, `redis up` ([журнал](test-runs/2026-12-05_mongo-chat_nginx_manual.txt)) | – | 0 |
| Две базы одновременно | Б | ✅ (П, 05.12): обе базы работают одновременно. Чат хранится в MongoDB: сообщения только добавляются, пишутся часто и не связаны с другими данными. Права доступа и основные данные остаются в PostgreSQL. Таблица `messages` удалена (`ff775f7`) | тесты `chat-mongo`, миграции, [ручной прогон](test-runs/2026-12-05_coursework-scale_manual.txt), `/api/v1/ready` | – | 0 |
| Аутентификация | М | ✅ (П, 05.12) | JWT, bcrypt, роли; тесты `auth`, `account`, `rateLimit`; Н4 и Н5 исправлены (`e655d1b`, `7dd0c1f`) | – | 0 |
| Не менее 3 функциональных модулей | М | ✅ (П, 05.12) | 9 модулей, [domain-rules.md](../domain-rules.md); CRUD – таблица ниже | – | 0 |
| Развертывание | М (цель работы), С | ⏳ (П, 05.12): код и конфигурация Railway готовы (`railway.json`, `client/railway.json`, шаблон nginx, `deploy:prepare`), CI зеленый; деплой выполняет владелец, публичного адреса пока нет | [deploy-railway.md](../deploy-railway.md), [ci-cd.md](../ci-cd.md), [прогон CI](test-runs/2026-12-05_mongo-chat_ci_github.txt); запасной вариант – `render.yaml`, `netlify.toml` | деплой на Railway, проверка по адресу https://eventhub-app.up.railway.app | 1–2 |
| Конференции, вебинары, встречи | Т | ✅ (П, 05.12) | форматы в каталоге и форме; все три формата в seed витрины (тест `seed-showcase`) | – | 0 |
| Система регистрации | Т | ✅ (П, 05.12) | регистрация, форма, лист ожидания; сценарии | – | 0 |
| Система напоминаний | Т | ✅ (П, 05.12): в приложении и письмом (outbox, Mailpit), настройка в профиле; на публичном стенде письма выключены (нет SMTP), напоминания в приложении работают | тесты `reminders`, `email-reminders`, [ручной прогон](test-runs/2026-12-01_coursework-mongo-chat_manual.txt): уведомление и письмо пришли, после выключения письма нет | – | 0 |

## CRUD по сущностям (П, 05.12)

Требование М: не менее трех функциональных модулей с операциями создания, чтения, изменения и удаления. Полный CRUD через API и интерфейс есть у семи сущностей; таблица ниже сверена с маршрутами `src/routes/` и тестами `tests/`. Пути – относительно `/api/v1`.

| Сущность | C | R | U | D | Эндпоинты | Экран | Тесты |
|---|---|---|---|---|---|---|---|
| Мероприятия | ✅ | ✅ | ✅ | ✅ удаление черновика; опубликованное – отмена | `POST /events`, `GET /events`, `GET /events/:id`, `GET /events/managed`, `PATCH /events/:id`, `DELETE /events/:id`, `POST /events/:id/publish·unpublish·cancel` | каталог, карточка, «Мои мероприятия», форма мероприятия | `events`, `lifecycle`, `scenarios` |
| Категории | ✅ | ✅ | ✅ | ✅ | `POST /categories`, `GET /categories`, `PATCH /categories/:id`, `DELETE /categories/:id` | админка → «Категории» | `admin` |
| Регистрации | ✅ | ✅ | ✅ ответы формы, статус организатором | ✅ отмена | `POST /events/:id/registrations`, `GET /events/:id/registrations`, `GET /auth/me/registrations`, `PATCH /registrations/:id`, `PUT /registrations/:id/answers`, `DELETE /registrations/:id` | карточка, профиль, список участников | `registrations`, `seats` |
| Вопросы формы | ✅ | ✅ | ✅ и порядок | ✅ | `POST /events/:id/questions`, `GET /events/:id/questions`, `PATCH /events/:id/questions/:questionId`, `PUT /events/:id/questions/order`, `DELETE /events/:id/questions/:questionId` | редактор формы в форме мероприятия | `questions` |
| Лист ожидания | ✅ | ✅ | ✅ ответы формы | ✅ выход | `POST /events/:id/waitlist`, `GET /events/:id/waitlist`, `GET /waitlist/:id`, `GET /auth/me/waitlist`, `PUT /waitlist/:id/answers`, `DELETE /waitlist/:id` | карточка, профиль | `waitlist` |
| Объявления | ✅ | ✅ | ✅ | ✅ | `POST /events/:id/announcements`, `GET /events/:id/announcements`, `GET /announcements/:id`, `PATCH /announcements/:id`, `DELETE /announcements/:id` | карточка (панель объявлений) | `announcements` |
| Напоминания | ✅ | ✅ | ✅ | ✅ | `POST /reminders`, `GET /reminders`, `PATCH /reminders/:id`, `DELETE /reminders/:id` | карточка (панель напоминаний), профиль | `reminders`, `email-reminders` |
| Пользователи | ⏳ только самостоятельная регистрация | ✅ | ✅ | ✅ | `POST /auth/register`, `GET /auth/me`, `GET /admin/users`, `PATCH /auth/me`, `PATCH /admin/users/:id`, `DELETE /auth/me`, `DELETE /admin/users/:id` | регистрация, профиль, админка → «Пользователи» | `auth`, `account`, `admin` |
| Избранное | ✅ | ✅ | – (связь «пользователь – мероприятие», изменять нечего) | ✅ | `PUT /auth/me/favorites/:id`, `GET /auth/me/favorites`, `DELETE /auth/me/favorites/:id` | карточка, профиль | `account` |
| Уведомления | – создает система | ✅ | ✅ отметка «прочитано» | ❌ | `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:id`, `POST /notifications/read-all` | «Уведомления» | `reminders`, `announcements`, `account` |
| Сообщения чата (MongoDB) | ✅ | ✅ | ❌ | ❌ | Socket.IO: `chat:message`, история при `event:join` | карточка (чат) | `chat-mongo`, `socket` |

**Вывод:** требование «не менее 3 модулей CRUD» выполнено с запасом (семь сущностей с полным CRUD).

**Отсутствующие операции (не добавлялись, по заданию только фиксируются):** создание пользователя администратором; удаление уведомлений; изменение и удаление сообщений чата. Отсутствие изменения у избранного – по смыслу сущности, а не пробел.

## Что нужно показать в записке: глава 2

| Пункт | Что требуется (С) | Статус кода | Доказательство | Что сделать | Часы |
|---|---|---|---|---|---|
| 2.1 | Таблица сравнения и обоснование стека | ⏳ (П, 05.12): стек есть, таблицы сравнения нет; требования к ней – [structure.md](../requirements/structure.md) | README «Стек и схема» | написать в записке, добавить обоснование двух БД | 0 |
| 2.2.1 | Папки `models`, `routes`, `controllers`, `middleware`, `package.json` | ✅ (П, 05.12) | `src/` | – | 0 |
| 2.2.2 | Ключевая модель Sequelize/Mongoose с комментариями | ✅ (П, 05.12) | `src/models/Event.js`, `Registration.js`, `ChatMessage.js` | выбрать листинг | 0 |
| 2.2.3 | Контроллер с CRUD и валидацией | ✅ (П, 05.12) | `src/controllers/event.controller.js`, `src/validators/event.js` | – | 0 |
| 2.2.4 | Схема JWT, middleware, защищенный маршрут | ✅ (П, 05.12): код и схема | `src/middleware/auth.js`, `src/routes/`, [05-jwt.png](../diagrams/05-jwt.png) | – | 0 |
| 2.2.5 | Ошибки и безопасность: helmet, cors, валидация, bcrypt | ✅ (П, 05.12) | `src/app.js`, `src/middleware/errorHandler.js`, Zod | – | 0 |
| 2.3.1 | Папки `components`, `pages`, `context` | ✅ (П, 05.12) | `client/src/` | – | 0 |
| 2.3.2 | React Router, защищенные и публичные маршруты | ✅ (П, 05.12) | `client/src/App.jsx`, `routes/ProtectedRoute.jsx` | – | 0 |
| 2.3.3 | Хуки `useState`, `useEffect`, Context/`useReducer` | ✅ (П, 05.12) | `context/AuthContext.jsx`, `NotificationContext.jsx` | – | 0 |
| 2.3.4 | Запросы к API, загрузка и ошибки | ✅ (П, 05.12) | `client/src/api/`, `hooks/useFetch.js` | – | 0 |
| 2.3.5 | Адаптивность, подход к стилизации, Flexbox/Grid | ✅ (П, 05.12): обычный CSS с токенами, стили с 01.12 не менялись (`git log client/src/styles`); 375 px проверены 3 экрана (01.12) | `client/src/styles/` | дизайн (этап 4), проверить остальные экраны | 20–30 |
| 2.4.1 | Прокси в режиме разработки и CORS | ✅ (П, 05.12): прокси Vite для `/api` и Socket.IO, CORS на сервере не ослаблен | `client/vite.config.js`, тест `apiConfig`, README, проверка dev-сервера (ответы `/api` и рукопожатие WebSocket через прокси) | – | 0 |
| 2.4.2 | Dockerfile, `docker-compose.yml` для всего стека | ✅ (П, 05.12): стек поднят на новых томах после перевода nginx на шаблон, два экземпляра backend, WebSocket, отказ экземпляра | `Dockerfile`, `client/Dockerfile`, `docker-compose.yml`, [журнал](test-runs/2026-12-05_mongo-chat_nginx_manual.txt) | чистая сборка без кеша (этап 5) | 0,5 |
| 2.4.3 | Описание деплоя | ⏳ (П, 05.12): инструкции для Railway (основной) и Render + Netlify (запасной), CI/CD описан; развертывание еще не выполнено | [deploy-railway.md](../deploy-railway.md), [ci-cd.md](../ci-cd.md), [deploy.md](../deploy.md), `render.yaml`, `client/netlify.toml` | выполнить развертывание | 2–3 |
| 2.4.4 | Модульные тесты (Jest) или ручные сценарии | ✅ (П, 05.12) | сервер 389 тестов (29 наборов, с Redis), клиент 33; CI на GitHub выполняет все; [журналы](test-runs/); ручные сценарии в [FEATURES.md](FEATURES.md) | – | 0 |

## Остальные части записки

| Пункт | Что требуется (С) | Статус | Доказательство | Что сделать | Часы |
|---|---|---|---|---|---|
| Титул, задание | по СТП и шаблону | ❌ (В, 05.12) | – | делает Руслана; нужен шаблон задания | – |
| 1.1 | Анализ, FR пользовательскими историями, NFR | ❌ (В, 05.12): есть описание ролей и правил | [domain-rules.md](../domain-rules.md) | составить истории и NFR | 2 |
| 1.2 Use Case | Диаграмма вариантов использования | ✅ (П, 05.12): UML 2.5 | [01-use-case.png](../diagrams/01-use-case.png), исходник draw.io | – | 0 |
| 1.2 архитектура | «Клиент – сервер – БД» с технологиями, Nginx | ✅ (П, 05.12) | [architecture.md](../architecture.md), [02-architecture.md](02-architecture.md), [02-architecture.png](../diagrams/02-architecture.png) | перенести в записку | 0,5 |
| 1.2 REST API | Таблица: метод, URL, описание, пример запроса и ответа | ✅ (П, 05.12): таблица и 30 фактических запросов и ответов (12 с некорректными данными) | [api.md](../api.md), [openapi.yaml](../openapi.yaml), [приложение Б](../appendix-b/README.md) | перенести в записку | 0,5 |
| 1.3 | ER-диаграмма, описание таблиц и коллекций | ✅ (П, 05.12): ER ядра и полной схемы (13 таблиц и коллекция) в нотации Crow's Foot | [er.md](../er.md), [03-er-core.png](../diagrams/03-er-core.png), [04-er-full.png](../diagrams/04-er-full.png) | описание таблиц – в записку | 0,5 |
| 3.1 | Руководство: окружение, запуск, 2–3 сценария, 3–4 скриншота | ⏳ (П, 05.12): запуск описан, сценарии защиты – [defense.md](../defense.md), данные для скриншотов – `npm run seed:showcase` | README | сценарии и скриншоты после дизайна | 3 |
| 3.2 | Таблица контрольных примеров и вывод | ⏳ (П, 05.12): есть журналы сценариев и приложение Б, не в формате таблицы | [журнал](test-runs/2026-12-01_coursework-mongo-chat_manual.txt) | этап 5 | 3 |
| Введение, заключение, источники (15–20), приложения | по структуре | ❌ (В, 05.12) | – | этап 7 | в строке ниже |
| Текст записки по СТП БГУИР 2024 | М, С | ❌ (В, 05.12): пишется после дизайна | – | после дизайна | 20–30 |

В методичке два разных объема: «Рекомендации» – 25–30 страниц, «Структура ПЗ» – 20–30 без приложений (П, 05.12). 25–30 страниц без приложений удовлетворяют обоим (В).

## Кандидаты на доработку

| № | Что | Часы | Решение | Состояние |
|---|---|---|---|---|
| 1 | Удалить таблицу `messages` из PostgreSQL | 2–3 | делать | ✅ сделано, `ff775f7` |
| 2 | Email-напоминания (outbox в `notifications`) | 6–8 | делать | ✅ сделано, `96bf5f1`, [спецификация](../email-reminders.md) |
| 3 | Н1: страница «О проекте» | 1 | делать | ✅ сделано, `18d58ef` |
| 4 | Н3: время в профиле и листе ожидания | 1 | делать | ✅ сделано, `07162a9` (одна функция `formatEventMoment` на всех экранах) |
| 5 | Н4: демо-пароли на странице входа | 0,5 | делать | ✅ сделано, `e655d1b` (флаг `VITE_SHOW_DEMO_ACCOUNTS`) |
| 6 | Н2: текст на главной | 0,2 | делать | ✅ сделано, `063cd86` |
| 7 | Н5: успешные входы в лимите | 0,5–1 | делать | ✅ сделано, `7dd0c1f` (считаются неудачные попытки пары «IP + email») |
| 8 | Н6: прокси Vite | 1 | делать | ✅ сделано, `0ce4713` |
| 9 | Н7: таблица пользователей на 1024 px | 0,5 | этап дизайна | ⏳ не начато |
| 10 | Н8, Н9: тихий редирект, регистрация на свое мероприятие | 1–1,5 | вне объема курсовой | – |
| 11 | Н10: предупреждения lint | 2 | вне объема курсовой | – |
| 12 | К4 «Программа мероприятия» | 14–20 | вне объема курсовой | – |
| 13 | К5 «Приватная обратная связь» | 12–16 | вне объема курсовой | – |
| 14 | К6: поиск и пагинация участников, массовая отметка | 6–9 | вне объема курсовой | – |
| 15 | Журнал действий по мероприятию в MongoDB через outbox из PostgreSQL | 4–6 | после этапа 3, решение владельца | ⏳ ждет решения |

Из требований методички не выполнено только развертывание: код и конфигурация готовы, деплой на Railway выполняет владелец. Остальное в коде есть. Пробелы по записке – материалы для записки (таблицы выше).

Осталось (оценка, В): деплой и проверка по адресу – 1–2 ч; материалы для записки – около 5 ч; дизайн – 20–30 ч; сквозная проверка – 4–6 ч; записка – 20–30 ч.

## Подготовка к развертыванию (05.12.2026, `coursework/mongo-chat`)

| Что | Журнал |
|---|---|
| CI: прогон на GitHub (сервер 370 тестов с Redis, клиент, gitleaks, npm audit) | [ci_github](test-runs/2026-12-05_mongo-chat_ci_github.txt) |
| Перевод nginx на шаблон, ручная проверка Compose | [nginx_manual](test-runs/2026-12-05_mongo-chat_nginx_manual.txt) |
| Тесты после пунктов (сервер 370 → 389, клиент 27 → 33) | `2026-12-05_mongo-chat_*` в [test-runs](test-runs/) |
| `deploy:prepare` в Compose: первый и повторный запуск, отказ с демо-паролем администратора | [deploy-prepare](test-runs/2026-12-05_mongo-chat_deploy-prepare_server.txt) |

## Журналы заморозки (05.12.2026, `coursework/scale`)

| Что | Журнал |
|---|---|
| Тесты сервера (370, 25 наборов, с Redis) и клиента (27), lint, сборка – итоговый прогон | [server](test-runs/2026-12-05_coursework-scale_final_server.txt), [client](test-runs/2026-12-05_coursework-scale_final_client.txt) |
| Прогоны после пунктов 1–8 (сервер 328 → 370, клиент 27) | `2026-12-05_coursework-scale_p1…p8_*.txt` в [test-runs](test-runs/) |
| Цикл миграций `up` → `down` (все) → `up` на чистой базе: 11 миграций, 13 таблиц | [migrations](test-runs/2026-12-05_coursework-scale_migrations.txt) |
| Ручной прогон в Docker Compose (два экземпляра backend, nginx, Redis) на новых томах | [manual](test-runs/2026-12-05_coursework-scale_manual.txt) |
| Повторный полный прогон после перезаписи истории коммитов 9–11 (`eae2308`): сервер 370 (25 наборов, с Redis), клиент 27, lint и сборка | [server](test-runs/2026-12-05_coursework-scale_rewrite_server.txt), [client](test-runs/2026-12-05_coursework-scale_rewrite_client.txt) |

## Журналы заморозки (01.12.2026)

| Что | Журнал |
|---|---|
| Тесты сервера (318) и клиента (27), lint, сборка | [server](test-runs/2026-12-01_coursework-mongo-chat_server.txt), [client](test-runs/2026-12-01_coursework-mongo-chat_client.txt) |
| Цикл миграций `up` → `down` → `up` на чистой базе | [migrations](test-runs/2026-12-01_coursework-mongo-chat_migrations.txt) |
| Ручной прогон в Docker Compose на новых томах (11 шагов) | [manual](test-runs/2026-12-01_coursework-mongo-chat_manual.txt) |

## Вопросы преподавателю (сформулированы, не отправлены)

Преподаватель требует использовать обе базы, поэтому вопросы о достаточности MongoDB и о размере ER-диаграммы не задаются.

1. «Обязательно ли, чтобы приложение было развернуто по публичному адресу, или достаточно запуска через Docker Compose и описания развертывания?»
