# Развертывание

Основной вариант развертывания – Railway, пошаговая инструкция в [deploy-railway.md](deploy-railway.md). Этот документ описывает общую схему, внешние базы данных, переменные окружения и подготовку демо-данных. Публичный адрес: https://meetgrid.up.railway.app.

## Схема

| Часть | Где |
|---|---|
| Клиент (React, статические файлы за nginx) | сервис `web` |
| Backend (Node.js, Express, Socket.IO), от одной до нескольких реплик | сервис `backend` |
| PostgreSQL | управляемая база (Railway, Neon или другая) |
| MongoDB (только чат) | управляемая база (Railway, MongoDB Atlas) |
| Redis (сессии входа по QR, общие лимиты запросов, адаптер Socket.IO) | управляемый Redis |

Несколько экземпляров backend и балансировка показываются также в Docker Compose (см. [architecture.md](architecture.md#несколько-экземпляров-backend-docker-compose)).

## Внешние базы

1. **PostgreSQL.** Строка подключения без пулера, например `postgresql://…/meetgrid?sslmode=require`. Это `DATABASE_URL`; для облачных баз с TLS добавляется `DB_SSL=true`.
2. **MongoDB.** Пользователь с ролью `readWrite` на базе чата; строка `mongodb+srv://user:password@cluster…/meetgrid_chat` – это `MONGO_URI`. Если IP-адрес backend не постоянен, доступ в сетевых настройках приходится открывать шире, а защитой остается пароль пользователя.
3. **Redis.** Адрес в `REDIS_URL`.

Миграции PostgreSQL применяет `npm run deploy:prepare` перед запуском новой версии backend.

## Демо-данные

Seed заполняет только пустые базы. Из каталога проекта, например в PowerShell:

```powershell
$env:DATABASE_URL = '<строка PostgreSQL>'; $env:DB_SSL = 'true'; $env:MONGO_URI = '<строка MongoDB>'; $env:SEED_ADMIN_PASSWORD = '<пароль администратора>'; $env:SEED_DEMO_PASSWORD = '<пароль демо-пользователей>'; npm run seed
```

В production (`NODE_ENV=production`) без `SEED_ADMIN_PASSWORD` и `SEED_DEMO_PASSWORD` seed завершается с ошибкой; оба пароля не короче 12 символов и не совпадают с паролями для локальной разработки. При деплое seed запускается автоматически только при `SEED_ON_DEPLOY=true`.

## Проверка после развертывания

1. `/api/v1/ready` отвечает `"status": "ok"`, `db`, `mongo`, `redis` – `"up"`.
2. Войти демо-участником, записаться на мероприятие, открыть «Мой билет».
3. Войти организатором в другом браузере, открыть сканер того же мероприятия и ввести код билета вручную – счетчик пришедших увеличится.
4. Чат мероприятия: сообщение видно во втором окне.

## Переменные

Полный список с пояснениями – [`.env.example`](../.env.example). Обязательные для backend: `DATABASE_URL`, `JWT_SECRET`, `TICKET_SECRET`. Без `MONGO_URI` не работает чат, без `REDIS_URL` – вход по QR-коду; остальное работает. Помощник Грид настраивается переменными `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`, `AI_JSON_MODE`, `ASSISTANT_RATE_PER_MIN`, `ASSISTANT_RATE_PER_DAY`: без `AI_API_KEY` он работает в запасном режиме на правилах ([assistant.md](assistant.md)).

### Переменные клиента

| Переменная | Назначение |
|---|---|
| `VITE_API_URL` | адрес REST API v1 (в Docker за nginx – `/api/v1`) |
| `VITE_SOCKET_URL` | адрес Socket.IO, необязательно: по умолчанию – источник `VITE_API_URL` |
| `VITE_SHOW_DEMO_ACCOUNTS` | `true` показывает на странице входа адреса демо-учетных записей (без паролей). В dev и в `docker-compose.yml` включена, в публичной сборке не задается |

Переменные Vite вшиваются в сборку: после их изменения клиент нужно пересобрать.

## CI

GitHub Actions (`.github/workflows/ci.yml`) при каждом push запускает тесты сервера на временных PostgreSQL, MongoDB и Redis, тесты, lint и сборку клиента, сквозные тесты Playwright. Подробнее – [ci-cd.md](ci-cd.md).
