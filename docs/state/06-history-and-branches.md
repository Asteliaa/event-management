# История, ветки и связь с лабораторными

## Ветки и коммиты курсовой

```mermaid
%%{init: {'gitGraph': {'mainBranchName': 'lab21-lab28'}}}%%
gitGraph
    commit id: "0fcbbc4 начало"
    commit id: "c4b75c0 ЛР1"
    commit id: "c52c897 ЛР2"
    commit id: "0424d1b ЛР3"
    commit id: "8d5573a ЛР4"
    commit id: "615cdfa ЛР5"
    commit id: "6cff279 ЛР6 MongoDB"
    commit id: "57bd89c ЛР7 Socket.IO"
    commit id: "e818f85 ЛР8 Docker"
    commit id: "cdc0f54 lab28"
    branch abn01m
    commit id: "cbc6364 слои и API v1"
    commit id: "1f5bc54 React-клиент, CI"
    commit id: "0630591 дизайн-система"
    branch coursework-postgres
    commit id: "163aa06 А: PostgreSQL"
    commit id: "d783adc А: напоминания"
    commit id: "d2d6750 Б1"
    commit id: "483d035 Б2"
    commit id: "23a870b Б3"
    commit id: "815df43 Б4"
    commit id: "40966eb сценарии"
    commit id: "96e51c7 пароль"
    commit id: "08fd2c8 К1" type: HIGHLIGHT
    commit id: "1c1f2d1 К2" type: HIGHLIGHT
    commit id: "9ff5a46 К3" type: HIGHLIGHT
    branch docs-state
    commit id: "a8105b8 документация (устарела)" type: REVERSE
    checkout coursework-postgres
    branch mongo-chat
    commit id: "6cf94ff чат в MongoDB" type: HIGHLIGHT
    commit id: "docs/state, README"
```

Обозначения: `lab21-lab28` – общая линия истории учебных работ (это не ветка `main`), `abn01m` – ветка `claude/project-thread-abn01m`, `coursework-postgres` – `coursework/postgres`, `mongo-chat` – `coursework/mongo-chat`, `docs-state` – `docs/coursework-state`. Выделены контрольные точки К1–К3 и коммит чата.

| Ветка | Где (П, 30.11) | HEAD | Назначение |
|---|---|---|---|
| `coursework/mongo-chat` | локально и GitHub | на GitHub `6cf94ff`; локально новее | **рабочая ветка курсовой**: PostgreSQL + MongoDB |
| `coursework/postgres` | локально и GitHub | `9ff5a46` | снимок на К3 (только PostgreSQL), не развивается |
| `docs/coursework-state` | локально и GitHub | `a8105b8` и позже | устаревшая документация на 20.11, оставлена для истории |
| `claude/project-thread-abn01m` | GitHub | `0630591` | прежняя курсовая целиком на MongoDB (историческая) |
| `claude/project-thread-g3p1en` | GitHub | `8d92b72` | архив дизайн-экспериментов (не использовать) |
| `lab21`…`lab28`, `pz21` | локально и GitHub | – | учебные работы; курсовая их не меняет |

## Хронология

| Дата | Что сделано |
|---|---|
| 09.09–06.11.2026 | ЛР1–ЛР8 в одной линии истории (ветки `lab21`–`lab28`) |
| 06.11 | Курсовая на MongoDB: слоистый сервер, REST API v1, React-клиент, CI (`abn01m`) |
| 11.11 | Решения по аудиту; этап А – перенос сервера на PostgreSQL + Sequelize |
| 13.11 | Этап Б (Б1–Б4, сценарии по времени, восстановление пароля); `coursework/postgres` опубликована на GitHub |
| 14.11 | Выбран этап В (состав 1); К1 «Вопросы регистрационной формы» закрыта; дизайн поставлен на паузу |
| 15.11 | К2 «Лист ожидания» и К3 «Объявления и ссылки на материалы» закрыты; К4 – спецификация |
| 19.11 | Требование: PostgreSQL и MongoDB одновременно. Решение: в MongoDB только сообщения чата. К4 и дальше остановлены |
| 20.11 | Чат в MongoDB реализован и проверен в облаке (патч); первая версия этой документации |
| 29.11 | Сквозная проверка bundle и патчей по коммитам, подсчет SHA256 |
| 01.12 | Этап 3: Н1–Н6, удаление таблицы `messages`, email-напоминания; функционал заморожен |
| 30.11 | Патч чата закоммичен (`6cf94ff`), три ветки отправлены на GitHub, документация перенесена в рабочую ветку |

## Связь с лабораторными работами

| Работа | Тема | Что из нее в курсовой |
|---|---|---|
| ЛР1 | Express, REST API | маршрутизация, REST API v1, единый формат ошибок, ответ 400 на некорректный JSON |
| ЛР2 | PostgreSQL + Sequelize | модели и миграции; курсовая вернулась к PostgreSQL на этапе А (Umzug) |
| ЛР3 | JWT, bcrypt, защита маршрутов | аутентификация, роли, `token_version`, восстановление пароля (доп. механизм) |
| ЛР4 | React, состояние | клиент на React, хуки |
| ЛР5 | React + REST API | axios-клиент, контексты, защищенные маршруты |
| ЛР6 | MongoDB + Mongoose | опыт Mongoose используется в коллекции `chat_messages`; код ЛР6 сохранен в `lab26` |
| ЛР7 | Socket.IO | чат, комнаты, авторизация сокетов, уведомления в реальном времени |
| ЛР8 | Docker, Compose | `Dockerfile`, nginx, `docker-compose.yml`, секреты из `.env` |

Учебные ветки не сливаются в курсовую и не меняются под нее; курсовая продолжает общую линию истории после `lab28`.

## Материалы в файлах проекта

| Папка | Содержимое |
|---|---|
| `kursovaya/stage-a/`, `kursovaya/stage-b/` | bundle и материалы этапов А и Б |
| `kursovaya/k1/`, `k2/`, `k3/` | bundle коммитов точек, патчи, скриншоты и журналы сценариев |
| `kursovaya/mongo-chat/` | `mongo-chat.patch` (31 файл, +1522/−114, соответствует коду `6cf94ff`), сценарий и скриншоты двух пользователей и отказа MongoDB, схемы PNG |
| `kursovaya/frontend-concepts/` | концепции интерфейса А/Б/В (не утверждены) |
| `kursovaya/recs-prototype/` | черновик рекомендаций (судьба не решена) |
| `kursovaya/_archive-design-experiments/` | отклоненные эксперименты (не использовать) |
| `kursovaya/ОПИСАНИЕ_курсового_проекта.md` | исторический снимок версии на MongoDB от 08.11 |
