# Развертывание

**Состояние (05.12.2026):** файлы конфигурации готовы (`render.yaml`, `client/netlify.toml`), само развертывание еще не выполнялось, публичного адреса нет. Проверен только локальный запуск в Docker Compose.

## Схема

| Часть | Где | Бесплатный вариант |
|---|---|---|
| Клиент (React) | Netlify | да |
| Backend (Node.js, Express, Socket.IO) | Render, web service, один экземпляр | да; засыпает после 15 минут без запросов, первый запрос после этого – до минуты |
| Redis | Render Key Value (в том же Blueprint) | да; без сохранения на диск – для проекта это допустимо |
| PostgreSQL | Neon | да |
| MongoDB | MongoDB Atlas, кластер M0 | да |

На Render backend работает в одном экземпляре: несколько экземпляров и балансировка показываются в Docker Compose (см. [architecture.md](architecture.md#несколько-экземпляров-backend-docker-compose)). Redis все равно подключается: в нем живут сессии входа по QR-коду и счетчики лимитов.

Условия бесплатных планов меняются; перед развертыванием их стоит сверить на сайтах сервисов.

## Порядок действий

Нужны: аккаунт GitHub с доступом к репозиторию, аккаунты Neon, MongoDB Atlas, Render и Netlify (вход через GitHub подходит везде). Время – около часа.

### 1. PostgreSQL в Neon

1. Создать проект (регион Frankfurt, `eu-central-1` – рядом с Render), базу `eventhub`.
2. Скопировать строку подключения (Connection string, вариант без пулера): `postgresql://…neon.tech/eventhub?sslmode=require`. Это `DATABASE_URL`.

### 2. MongoDB в Atlas

1. Создать бесплатный кластер M0 (провайдер AWS, регион Frankfurt).
2. Database Access: пользователь с паролем и ролью `readWrite` на базу `eventhub_chat`.
3. Network Access: разрешить `0.0.0.0/0`. У бесплатного Render нет постоянного исходящего IP, поэтому ограничить доступ по адресу нельзя; защита – пароль пользователя.
4. Строка подключения (Drivers → Node.js) с именем базы: `mongodb+srv://user:password@cluster….mongodb.net/eventhub_chat`. Это `MONGO_URI`.

### 3. Backend и Redis в Render

1. Dashboard → New → Blueprint, выбрать репозиторий и ветку курсовой (`coursework/mongo-chat`). Render прочитает `render.yaml` и предложит создать два сервиса: `eventhub-redis` (Key Value) и `eventhub-api`.
2. Ввести значения, отмеченные `sync: false`:
   - `DATABASE_URL` – из шага 1;
   - `MONGO_URI` – из шага 2;
   - `CLIENT_URL` и `APP_URL` – адрес клиента на Netlify. Он появится в шаге 4: сначала можно указать `https://example.netlify.app`, а после шага 4 исправить в Environment и перезапустить сервис.
3. `JWT_SECRET` и `TICKET_SECRET` Render создаст сам, `REDIS_URL` подставит из `eventhub-redis`.
4. Apply. При запуске применяются миграции, затем стартует сервер. Проверка: `https://eventhub-api.onrender.com/ready` – `"status": "ok"`, `db`, `mongo`, `redis` – `"up"`.
5. Демо-данные (один раз, на пустую базу) запускаются со своего компьютера: Shell в Render на бесплатном плане недоступен. В PowerShell из папки проекта:

   ```powershell
   $env:DATABASE_URL = '<строка Neon>'; $env:DB_SSL = 'true'; $env:MONGO_URI = '<строка Atlas>'; $env:SEED_ADMIN_PASSWORD = '<пароль администратора>'; $env:SEED_DEMO_PASSWORD = '<пароль демо-пользователей>'; npm run seed
   ```

   В production (`NODE_ENV=production`) без `SEED_ADMIN_PASSWORD` и `SEED_DEMO_PASSWORD` seed завершится с ошибкой; оба пароля не короче 12 символов.

### 4. Клиент в Netlify

1. Add new site → Import from Git → тот же репозиторий и ветка; Base directory: `client`. Команда сборки и папка публикации берутся из `client/netlify.toml`.
2. Environment variables: `VITE_API_URL=https://eventhub-api.onrender.com/api/v1`. Адрес Socket.IO клиент получает из него же (источник адреса API). `VITE_SHOW_DEMO_ACCOUNTS` в публичной сборке не задается.
3. Deploy. Адрес сайта (`https://<имя>.netlify.app`) вписать в Render в `CLIENT_URL` и `APP_URL` (шаг 3.2) – без этого браузер получит ошибку CORS.

### 5. Проверка

1. Открыть адрес Netlify, войти демо-участником, записаться на мероприятие, открыть «Мой билет».
2. Войти организатором в другом браузере, открыть сканер того же мероприятия и ввести код билета вручную – счетчик пришедших увеличится.
3. Чат мероприятия: сообщение видно во втором окне.
4. Вписать публичный адрес в README ветки `main` (раздел «Курсовая работа») и в `docs/state/STATUS.md`.

## Переменные

Полный список с пояснениями – [`.env.example`](../.env.example). Обязательные для backend: `DATABASE_URL`, `JWT_SECRET`, `TICKET_SECRET`. Без `MONGO_URI` не работает чат, без `REDIS_URL` – вход по QR-коду; остальное работает.

### Переменные клиента

| Переменная | Назначение |
|---|---|
| `VITE_API_URL` | адрес REST API v1 (в Docker за nginx – `/api/v1`) |
| `VITE_SOCKET_URL` | адрес Socket.IO, необязательно: по умолчанию – источник `VITE_API_URL` |
| `VITE_SHOW_DEMO_ACCOUNTS` | `true` показывает на странице входа демо-учетные записи и пароли. В dev и в `docker-compose.yml` включена, в публичной сборке не задается: по умолчанию подсказка скрыта |

Переменные Vite вшиваются в сборку: после их изменения сайт на Netlify нужно пересобрать.

## CI

GitHub Actions (`.github/workflows/ci.yml`) при каждом push запускает тесты сервера на временных PostgreSQL и MongoDB, тесты, lint и сборку клиента. Redis в CI не поднимается: тесты адаптера, общих лимитов и входа по QR там пропускаются и выполняются локально (журналы – `docs/state/test-runs/`).
