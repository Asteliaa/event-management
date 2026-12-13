# Развертывание на Railway (тариф Hobby)

Публичный адрес: **https://meetgrid.up.railway.app**. Ветка деплоя: `develop`.
Общие сведения о базах, переменных и демо-данных – в [deploy.md](deploy.md).

## Схема

Все сервисы находятся в одном проекте Railway.

| Сервис | Источник | Публичный адрес | Конфигурация |
|---|---|---|---|
| **web** | `client/Dockerfile`: nginx отдает статику и проксирует `/api` и `/socket.io` на backend по приватной сети | meetgrid.up.railway.app | `client/railway.json` |
| **backend** | корневой `Dockerfile`, 2 реплики | нет, только приватная сеть | `railway.json` |
| **Postgres** | шаблон Railway PostgreSQL | нет | – |
| **MongoDB** | шаблон Railway MongoDB, только сообщения чата | нет | – |
| **Redis** | шаблон Railway Redis: адаптер Socket.IO, общие лимиты, вход по QR | нет | – |

Что делает конфигурация в репозитории:

- **railway.json (backend).** Сборка по `Dockerfile`. Перед запуском новой версии выполняется `npm run deploy:prepare`: миграции, а при `SEED_ON_DEPLOY=true` демо-данные и мероприятия витрины. Демо-данные загружаются только в пустые базы, существующие данные не меняются. Проверка готовности – `GET /health`, а не `/ready`: если Redis или MongoDB недоступны, деплой не должен срываться. Перезапуск при сбое (ON_FAILURE, до 5 раз). `drainingSeconds: 20`: старая версия получает SIGTERM и 20 с на корректное завершение, это больше `SHUTDOWN_TIMEOUT_MS` (10 с). `numReplicas: 2`.
- **client/railway.json (web).** Сборка по `client/Dockerfile`, проверка `GET /nginx-health`, перезапуск при сбое.
- **nginx** (`client/nginx/default.conf.template`). Адрес backend берется из `BACKEND_UPSTREAM`. Resolver nginx берется из `/etc/resolv.conf` с `ipv6=on`: приватная сеть Railway выдает адреса IPv6. Имя заново разрешается раз в 10 с. Запросы распределяются между репликами по кругу, WebSocket проксируется с заголовками `Upgrade` и `Connection`.
- **backend.** Слушает `PORT` на адресе `::` (IPv6 и IPv4). Заголовок `X-Instance` берется из `RAILWAY_REPLICA_ID`, поэтому видно, какая реплика ответила.

### Реплики на тарифе Hobby

По документации Railway (05.12.2026, [Plans](https://docs.railway.com/reference/pricing/plans), [Scaling](https://docs.railway.com/reference/scaling)) на тарифе Hobby доступно до **6 реплик** сервиса. Ограничение 48 vCPU и 48 ГБ RAM считается вместе с репликами. Поэтому backend работает в **2 репликах** (`numReplicas: 2` в `railway.json`), а клиент Socket.IO подключается только транспортом `websocket`: long-polling требовал бы липких сессий. События чата и уведомления между репликами передает адаптер Redis.

### Почта на публичном стенде выключена

`SMTP_HOST` не задается. Письма восстановления пароля и напоминания по email не отправляются: проход планировщика email-напоминаний без SMTP ничего не делает, уведомления остаются в outbox. Напоминания внутри приложения (колокольчик, страница «Уведомления», Socket.IO) работают как обычно. Если почту понадобится включить, достаточно задать у backend `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` и `MAIL_FROM` ([email-reminders.md](email-reminders.md)).

## Шаги владельца

### 1. Лимиты расходов

Railway → меню рабочего пространства → **Usage** → **Set Usage Limits**:

- **Compute Usage** → **Hard limit**: `$15`. При достижении лимита Railway останавливает все сервисы. Минимальное значение – $10.
- **Agent Usage** → **Hard limit**: поставить минимальное значение, которое примет форма. В задании указано $0, но по документации Railway (Usage Limits) у тарифа Hobby для Agent Usage по умолчанию действует hard limit $5, и снять его нельзя. Если $0 не сохраняется, оставьте минимальное допустимое. Встроенным агентом Railway не пользуемся, поэтому расходов по этой строке не будет.

### 2. Проект и сервисы

1. **New Project** → **Deploy from GitHub repo** → `Asteliaa/event-management`. Если Railway попросит доступ к репозиторию, разрешите его в GitHub (Configure GitHub App).
2. Railway создаст сервис из репозитория. Откройте его → **Settings**:
   - **Service Name**: `backend`. От этого имени зависят ссылки `${{backend.…}}` в переменных web;
   - **Source** → **Branch**: `develop`;
   - **Root Directory** оставить пустым (корень репозитория);
   - файл `railway.json` в корне Railway подхватит сам. В разделе **Deploy** должны быть видны Pre-deploy Command `npm run deploy:prepare`, Healthcheck Path `/health` и Replicas 2.
3. Второй сервис из того же репозитория: на холсте проекта **+ Create** (или **+ New**) → **GitHub Repo** → `Asteliaa/event-management` → **Settings**:
   - **Service Name**: `web`;
   - **Source** → **Branch**: `develop`;
   - **Source** → **Root Directory**: `client`;
   - **Config-as-code** → **Railway Config File**: `/client/railway.json`. Путь к файлу конфигурации отсчитывается от корня репозитория, а не от Root Directory. Если поле уже заполнено этим путем, ничего не менять.
4. Базы данных: **+ Create** → **Database** → **Add PostgreSQL**, затем так же **Add MongoDB** и **Add Redis**. Имена сервисов оставить по умолчанию: `Postgres`, `MongoDB`, `Redis`. Если имена другие, поменяйте их в ссылках ниже.

### 3. Переменные backend

backend → **Variables** → **New Variable** (или **RAW Editor**, чтобы вставить сразу все):

```
DATABASE_URL=${{Postgres.DATABASE_URL}}
MONGO_URI=${{MongoDB.MONGO_URL}}/eventhub_chat?authSource=admin
REDIS_URL=${{Redis.REDIS_URL}}
JWT_SECRET=${{secret(64)}}
TICKET_SECRET=${{secret(64)}}
SEED_ON_DEPLOY=true
NODE_ENV=production
PORT=5000
CLIENT_URL=https://meetgrid.up.railway.app
APP_URL=https://meetgrid.up.railway.app
TRUST_PROXY=2
```

Пароли начальных учетных записей задайте в тех же переменных, одним из двух способов:

- `SEED_ADMIN_PASSWORD=${{secret(32)}}` и `SEED_DEMO_PASSWORD=${{secret(32)}}`: Railway сгенерирует значения, прочитать их можно в **Variables** сервиса;
- либо введите свои значения (не короче 12 символов) вручную.

Пароль администратора понадобится для входа в консоль, поэтому после сохранения откройте переменную и запишите значение в менеджер паролей. В чат, репозиторий и журналы пароли не попадают. Без обеих переменных seed в production завершается с ошибкой и деплой не пройдет.

Чем инструкция отличается от задания (имена сверены с `src/config/index.js` и шаблонами Railway):

| Переменная | Что изменено | Почему |
|---|---|---|
| `MONGO_URI` | к `${{MongoDB.MONGO_URL}}` добавлено `/eventhub_chat?authSource=admin` | шаблон MongoDB отдает адрес без имени базы, и без добавки сообщения чата попали бы в базу `test`. Пользователь шаблона создан в базе `admin` |
| `PORT=5000` | добавлена | web ссылается на `${{backend.PORT}}`. Railway подставляет PORT в контейнер сам, но в документации не сказано, что ссылка на незаданную переменную разрешается. Явное значение делает ссылку надежной. 5000 – тот же порт, что в Compose |
| `APP_URL` | добавлена | адрес для ссылок в письмах и файлах .ics; без нее берется `CLIENT_URL`, то есть тот же адрес |
| `JWT_SECRET`, `TICKET_SECRET` | без изменений, но проверить | `${{secret(64)}}` в документации Railway описан как функция шаблонов. После сохранения откройте переменную: значение должно быть случайной строкой из 64 символов, а не текстом `${{secret(64)}}`. Если подстановки нет, сгенерируйте значение на своем компьютере: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` и вставьте вывод в Railway, нигде его не сохраняя. Секреты у JWT и билетов должны быть разными |
| `TRUST_PROXY` | добавлена, `2` | перед backend два прокси: граница сети Railway и nginx сервиса web. Без этого backend увидит адрес Railway вместо адреса посетителя, и общий лимит запросов (ниже) станет общим для всех сразу. В Compose нужен 1 (значение по умолчанию): там только nginx |
| `API_RATE_LIMIT` | необязательная, по умолчанию `300` | общий лимит запросов к `/api/v1` с одного IP за 15 минут. Строгие лимиты входа (`AUTH_RATE_LIMIT`) и регистрации действуют отдельно и дополнительно. Для показа или нагрузочной проверки с одного адреса значение можно поднять (например, `3000`). Счетчики хранятся в Redis и общие для обеих реплик, при недоступном Redis ведутся в памяти реплики |
| `DB_SSL` | не задается | backend подключается к Postgres по приватной сети Railway без TLS |
| `NODE_ENV=production` | без изменений | в `Dockerfile` уже задан, переменная нужна, чтобы seed проверял пароль администратора |

#### Помощник Грид (необязательно)

Без этих переменных помощник работает в запасном режиме на правилах, сайт от них не зависит. Чтобы включить языковую модель, добавьте в backend:

| Переменная | Значение | Примечание |
|---|---|---|
| `AI_API_KEY` | ключ провайдера | вводит только владелец в Variables сервиса backend; в репозиторий, чат и журналы не попадает. Пустой = запасной режим |
| `AI_BASE_URL` | `https://api.groq.com/openai/v1` | любой OpenAI-совместимый провайдер; по умолчанию как в `.env.example` |
| `AI_MODEL` | `openai/gpt-oss-120b` | название модели у провайдера |
| `AI_JSON_MODE` | `true` | передавать `response_format` JSON; при ответе 400 запрос один раз повторяется без него |
| `ASSISTANT_RATE_PER_MIN`, `ASSISTANT_RATE_PER_DAY` | `10`, `100` | лимиты сообщений помощнику; необязательны |

После сохранения переменных Railway перезапустит backend. Проверка: открыть чат на главной и задать вопрос; в ответе приходит `source: "llm"` (в панели есть подпись, что ответ мог быть составлен моделью), без ключа или при сбое модели – `source: "rules"`. Затем один раз выполните `npm run assistant:eval` с теми же значениями и сохраните результат режима модели: сейчас он не измерен ([assistant.md](assistant.md#оценка-качества)). Бесплатный тариф Groq: 30 запросов в минуту и 1000 в сутки, один ход чата тратит два запроса. Подробности, смена провайдера и приватность – в [assistant.md](assistant.md). Цена бесплатного тарифа 0 zł, платные тарифы смотрите у провайдера.

### 4. Переменные web

web → **Variables**:

```
BACKEND_UPSTREAM=${{backend.RAILWAY_PRIVATE_DOMAIN}}:${{backend.PORT}}
VITE_PLAUSIBLE_DOMAIN=meetgrid.up.railway.app
```

`VITE_PLAUSIBLE_DOMAIN` нужна на этапе сборки: Vite встраивает ее в JavaScript-бандл. Railway передает переменные сервиса в `docker build` только как объявленные `ARG`. В `client/Dockerfile` объявлены `ARG VITE_PLAUSIBLE_DOMAIN`, `ARG VITE_API_URL` (по умолчанию `/api/v1`) и `ARG VITE_SHOW_DEMO_ACCOUNTS` (по умолчанию `false`), поэтому задавать в Railway нужно только `VITE_PLAUSIBLE_DOMAIN`. После изменения VITE-переменной нужна новая сборка: **Deployments** → **Redeploy**. Socket.IO подключается к тому же адресу, что и страница: `/socket.io` проксирует nginx.

`BACKEND_UPSTREAM` читается при запуске nginx, сборка для нее не нужна. `PORT` для web не задавайте: Railway выдает его сам, и nginx слушает этот порт.

### 5. Домен

web → **Settings** → **Networking** → **Public Networking** → **Generate Domain**. Затем нажмите карандаш рядом с созданным адресом и введите `meetgrid`, чтобы получилось `meetgrid.up.railway.app`. Порт Railway определит сам (тот, что слушает nginx). Если он спросит порт, укажите значение переменной `PORT` сервиса web.

Если интерфейс не дает поменять поддомен у сгенерированного адреса, удалите адрес и добавьте его через **+ Custom Domain** с именем `meetgrid.up.railway.app`. Если и это не принимается, сообщите полученный адрес: его нужно будет поменять в Plausible, `CLIENT_URL`, `APP_URL` и `VITE_PLAUSIBLE_DOMAIN`.

У backend и у баз **Generate Domain** не нажимать: публичного адреса у них нет.

### 6. Wait for CI (непрерывная поставка)

Токены Railway в GitHub Actions не нужны: деплой выполняет сам Railway по ветке `develop`. backend → **Settings** → **Source** → включить **Wait for CI**. То же у web. Теперь после push в `develop` деплой ждет, пока GitHub Actions выполнит все задачи workflow `CI` ([ci-cd.md](ci-cd.md)). Если проверки красные, деплой пропускается и в работе остается прежняя версия.

### 7. Первый деплой

Порядок: 1) в GitHub `develop` стоит веткой по умолчанию и у последнего коммита зеленый CI; 2) созданы базы, backend и web, заданы переменные backend (включая оба пароля seed) и web; 3) у обоих сервисов ветка `develop` и включен Wait for CI; 4) создан домен; 5) применены изменения и дождались деплоя backend, затем web.

1. На холсте проекта нажмите **Deploy** (или **Apply changes**), чтобы применить все переменные.
2. backend → **Deployments** → последний деплой → **View logs**. В журнале pre-deploy должны появиться строки `Миграции применены: …`, `Готово (демо-данные): …` и `Мероприятия для скриншотов: создано 10`, затем `Сервер <id реплики>: …` у двух реплик.
3. web собирается параллельно. После его деплоя откройте https://meetgrid.up.railway.app.
4. Напишите «задеплоено»: я проверю сайт по публичному адресу (часть 4 задания).

### 8. После первого успешного деплоя

backend → **Variables** → `SEED_ON_DEPLOY` = `false` → **Deploy**. Seed и с `true` не тронет существующие данные, но так деплои быстрее, а намерение видно явно.

### 9. Plausible

Сайт `meetgrid.up.railway.app` уже добавлен в Plausible.

1. Plausible → сайт → **Site Settings** → **Goals** → **+ Add goal** → **Custom event** → имя события. Повторить четыре раза, имена вводить точно, с учетом регистра и пробела:
   `View Event`, `Register`, `Open Ticket`, `Check In`.
2. **Site Settings** → **Funnels** → **Add funnel**: имя «Путь участника», шаги в порядке `View Event` → `Register` → `Open Ticket` → `Check In` → **Save**.
3. После первого посещения сайта статус меняется с «ожидания первого просмотра» на обычный дашборд. В **Realtime** видны просмотры и события.

Подробности о собираемых данных – [analytics.md](analytics.md).

### 10. Где что смотреть

| Что | Где |
|---|---|
| Журнал сервиса | сервис → **Deployments** → деплой → **View logs** (вкладки Build, Deploy; у backend и Pre-deploy) |
| Повторить деплой той же версии | сервис → **Deployments** → **⋮** у деплоя → **Redeploy** |
| Откат на предыдущую версию | сервис → **Deployments** → предыдущий успешный деплой → **⋮** → **Rollback** |
| Почему деплой не начался | **Deployments**: статус WAITING – ждет GitHub Actions, SKIPPED – проверки красные ([ci-cd.md](ci-cd.md)) |
| Расходы | **Usage** рабочего пространства |
| Состояние хранилищ | `https://meetgrid.up.railway.app/api/v1/ready` – `db`, `mongo`, `redis`: `up` |
| Какая реплика ответила | заголовок ответа `X-Instance` |

### 11. Резервная копия

Копию храните на своем компьютере **вне папки репозитория** (например, `D:\Backups\meetgrid\`): в дампах есть хеши паролей и данные пользователей.

Вариант А – Railway CLI (`npm i -g @railway/cli`, затем `railway login` и `railway link` в любой папке, выбрать проект):

```powershell
railway connect Postgres
```

Команда открывает `psql` к базе. Для дампа нужна строка подключения: Postgres → **Variables** → `DATABASE_PUBLIC_URL` (появляется после включения публичного доступа, вариант Б).

Вариант Б – публичный TCP-прокси базы:

1. Postgres → **Settings** → **Networking** → **Public Networking** → **TCP Proxy** (порт 5432). То же у MongoDB (порт 27017).
2. Строки подключения: Postgres → **Variables** → `DATABASE_PUBLIC_URL`, MongoDB → **Variables** → `MONGO_PUBLIC_URL`. Скопируйте значение в буфер, не сохраняя в файлы.
3. Дампы (нужны PostgreSQL 16+ и MongoDB Database Tools; удобнее через Docker, тогда на компьютере ничего ставить не нужно):

```powershell
$env:PGURL = Read-Host 'DATABASE_PUBLIC_URL'
docker run --rm -v D:\Backups\eventhub:/backup postgres:16-alpine pg_dump --format=custom --file=/backup/eventhub-pg.dump "$env:PGURL"
$env:MONGOURL = Read-Host 'MONGO_PUBLIC_URL'
docker run --rm -v D:\Backups\eventhub:/backup mongo:7 mongodump --uri="$env:MONGOURL" --db=eventhub_chat --authenticationDatabase=admin --archive=/backup/eventhub-chat.archive
Remove-Item Env:PGURL, Env:MONGOURL
```

4. После снятия копии TCP Proxy можно удалить (корзина рядом с адресом прокси): исходящий трафик через прокси оплачивается.

Восстановление при необходимости: `pg_restore --clean --if-exists --dbname "<строка>" eventhub-pg.dump` и `mongorestore --uri="<строка>" --archive=eventhub-chat.archive --drop`.

## Справочник: все переменные окружения

Имена сверены с `src/config/index.js`, `.env.example`, `docker-compose.yml` и `client/Dockerfile`. Значения секретов здесь не приводятся.

### backend (Railway: сервис `backend`)

| Переменная | Нужна | Значение по умолчанию и назначение |
|---|---|---|
| `NODE_ENV` | да | `production`: включает обязательные пароли seed и строгие проверки |
| `PORT` | да | `5000`; на этот порт ссылается `BACKEND_UPSTREAM` сервиса web |
| `DATABASE_URL` | да | `${{Postgres.DATABASE_URL}}` |
| `MONGO_URI` | да | `${{MongoDB.MONGO_URL}}/eventhub_chat?authSource=admin` (имя базы `eventhub_chat` – внутреннее, менять нельзя без переноса данных) |
| `REDIS_URL` | да | `${{Redis.REDIS_URL}}`; без неё работает один экземпляр, а вход по QR выключен |
| `JWT_SECRET` | да | случайная строка из 64 символов (`${{secret(64)}}`); подписывает токены входа |
| `TICKET_SECRET` | да | отдельная случайная строка из 64 символов; подписывает QR-билеты, не должна совпадать с `JWT_SECRET` |
| `CLIENT_URL` | да | `https://meetgrid.up.railway.app`; разрешённые источники CORS (через запятую) |
| `APP_URL` | да | тот же адрес; ссылки в письмах и файлах `.ics` (без неё берётся первый `CLIENT_URL`) |
| `TRUST_PROXY` | да | `2` (граница Railway и nginx сервиса web); по умолчанию `1` |
| `SEED_ON_DEPLOY` | на первый деплой | `true` – при деплое загрузить демо-данные; порядок – в следующем разделе |
| `SEED_ADMIN_PASSWORD` | вместе с `SEED_ON_DEPLOY=true` | пароль администратора, не короче 12 символов |
| `SEED_DEMO_PASSWORD` | вместе с `SEED_ON_DEPLOY=true` | пароль организатора и участников, не короче 12 символов |
| `SEED_ADMIN_EMAIL` | нет | `admin@demo.meetgrid.local`; почта администратора |
| `HOST` | нет | `::` (IPv6 и IPv4); нужно для приватной сети Railway |
| `INSTANCE_ID`, `RAILWAY_REPLICA_ID` | нет | имя экземпляра для заголовка `X-Instance`; на Railway `RAILWAY_REPLICA_ID` подставляется сам |
| `LOG_LEVEL` | нет | `debug`, `info`, `warn`, `error`; по умолчанию `info` |
| `SHUTDOWN_TIMEOUT_MS` | нет | `10000`; ожидание корректной остановки |
| `JWT_EXPIRES_IN` | нет | `7d`; срок действия токена |
| `QR_LOGIN_TTL_SEC` | нет | `60`; время жизни QR-кода входа |
| `DB_SSL`, `DB_LOGGING` | нет | `false`; TLS к PostgreSQL (на приватной сети Railway не нужен), журнал SQL |
| `MONGO_TIMEOUT_MS`, `MONGO_RETRY_MS` | нет | `3000`, `5000` |
| `REDIS_CONNECT_TIMEOUT_MS`, `REDIS_RETRY_MAX_MS` | нет | `3000`, `3000` |
| `API_RATE_LIMIT` | нет | `300` запросов к `/api/v1` с IP за 15 минут |
| `AUTH_RATE_LIMIT`, `AUTH_RATE_WINDOW_MS` | нет | `20` неудачных попыток входа и регистраций за `900000` мс |
| `RESET_RATE_LIMIT_IP`, `RESET_RATE_LIMIT_EMAIL` | нет | `10` и `3` запросов восстановления пароля |
| `REMINDER_INTERVAL_MS` | нет | `30000`; проход планировщика напоминаний в приложении |
| `EMAIL_REMINDERS_INTERVAL_MS`, `EMAIL_REMINDERS_BATCH`, `EMAIL_REMINDERS_MAX_ATTEMPTS`, `EMAIL_REMINDERS_RETRY_MS`, `EMAIL_REMINDERS_MAX_AGE_MS` | нет | `30000`, `50`, `5`, `120000`, `86400000`; письма-напоминания ([email-reminders.md](email-reminders.md)) |
| `CHAT_RECONCILE_INTERVAL_MS` | нет | `600000`; сверка сообщений чата |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | нет | почта; без `SMTP_HOST` письма не отправляются |
| `AI_API_KEY` | нет | ключ провайдера помощника Грид; вводит владелец, пустой – режим правил |
| `AI_BASE_URL`, `AI_MODEL`, `AI_JSON_MODE` | нет | `https://api.groq.com/openai/v1`, `openai/gpt-oss-120b`, `true` |
| `ASSISTANT_RATE_PER_MIN`, `ASSISTANT_RATE_PER_DAY` | нет | `10` и `100` сообщений |

### web (Railway: сервис `web`)

| Переменная | Нужна | Назначение |
|---|---|---|
| `BACKEND_UPSTREAM` | да | `${{backend.RAILWAY_PRIVATE_DOMAIN}}:${{backend.PORT}}`; читается nginx при запуске |
| `VITE_PLAUSIBLE_DOMAIN` | нет | `meetgrid.up.railway.app`; встраивается при сборке, после изменения нужен Redeploy |
| `VITE_API_URL` | нет | `/api/v1` (так в `client/Dockerfile`); менять не нужно |
| `VITE_SHOW_DEMO_ACCOUNTS` | нет | `false` в публичной сборке; не включать |
| `PORT` | нет | выдаёт Railway, не задавать |

### Только для Docker Compose и тестов (на Railway не нужны)

`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `MONGO_USER`, `MONGO_PASSWORD`, `MONGO_DB`, `FRONTEND_PORT` (файл `.env`, см. README); `TEST_DATABASE_URL`, `TEST_MONGO_URI`, `TEST_REDIS_URL`, `TEST_RATE_LIMIT` (тесты); `SMOKE_BASE_URL`, `SMOKE_ORGANIZER_EMAIL`, `SMOKE_ORGANIZER_PASSWORD`, `SMOKE_USERS`, `SMOKE_CAPACITY` (скрипт `scripts/smoke-registrations.js`, на боевом адресе без согласия владельца не запускать: он создаёт записи).

## Порядок SEED_*

1. **До первого деплоя** задайте у backend `SEED_ADMIN_PASSWORD` и `SEED_DEMO_PASSWORD` (оба не короче 12 символов, не совпадают с паролями для разработки; значения можно сгенерировать `${{secret(32)}}`). Если хотя бы одной нет, а `NODE_ENV=production`, seed завершается ошибкой, pre-deploy падает, и Railway не переключает трафик на новую версию.
2. **Затем** задайте `SEED_ON_DEPLOY=true`. Pre-deploy (`npm run deploy:prepare`) сначала применяет миграции, потом выполняет `seed` (только в пустые базы: при существующих данных не меняет ничего), потом `seed:showcase` (добавляет только отсутствующие мероприятия витрины). Итог в пустой базе: 110 мероприятий, 45 пользователей.
3. **После первого успешного деплоя** переключите `SEED_ON_DEPLOY` в `false` (или удалите переменную). Пароли `SEED_*` можно оставить: они нужны только при повторной загрузке данных; сменить пароль уже созданной учётной записи `SEED_*` не может, это делается в профиле или консоли администратора.
4. Пароли не попадают в репозиторий, чат и журналы; администратор записывает их в менеджер паролей сам.

## Проверка после деплоя (выполняю я)

Быстрая проверка без паролей, только чтение (GET): `npm run smoke:prod -- https://meetgrid.up.railway.app` (главная и страница входа, CSP и nosniff, `health`, `ready`, число экземпляров по `X-Instance`, афиша, категории, карточка, `.ics`, закрытый маршрут без токена, OpenAPI). Код выхода 1 при провале, предупреждения (например, недоступен Redis) на него не влияют.

Что проверяется вручную: `/api/v1/health` и `/api/v1/ready`, HTTPS и заголовки helmet, входы участником, организатором и администратором, демо-учетные записи на странице входа скрыты, каталог, карточка, регистрация, лист ожидания, чат в двух окнах, уведомление о новом мероприятии, `.ics`, вход по QR, `X-Instance` у нескольких запросов, Plausible. Чек-ин камерой с телефона проходите вы по сценарию ниже.

### Сценарий: чек-ин камерой с телефона

1. На компьютере войдите участником `anna@demo.meetgrid.local` (пароль – значение `SEED_DEMO_PASSWORD` из переменных backend на Railway) → **Профиль** → регистрация на «День открытых дверей MeetGrid (сегодня)» → **Мой билет**. Откроется QR-код на весь экран.
2. На телефоне откройте https://meetgrid.up.railway.app и войдите организатором `organizer@demo.meetgrid.local` → **Мои мероприятия** → у «День открытых дверей MeetGrid (сегодня)» значок сканера.
3. **Включить камеру** → разрешите доступ к камере (сайт работает по HTTPS, иначе браузер камеру не даст).
4. Наведите камеру на QR-код на экране компьютера. Ожидается «Впущен: Анна Петрова. Пришло 1 из 3», счетчик на экране сканера увеличится.
5. Наведите камеру на тот же код еще раз. Ожидается сообщение, что участник уже отмечен, и время отметки. Счетчик не меняется.
6. В Plausible → **Realtime** должно появиться событие `Check In`, а у участника на компьютере `Open Ticket`.

Если seed выполнялся не сегодня, окно чек-ина мероприятия «…(сегодня)» может быть закрыто. Тогда для сценария подойдет мероприятие витрины «Практикум по SQL: оконные функции», но оно идет только 2 часа после первого деплоя. Надежнее перед проверкой пересоздать демо-данные (сообщите мне, я подготовлю команду).
