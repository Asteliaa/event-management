# Развертывание

Состояние: подготовлены файлы, само развертывание не выполнялось.

## Переменные клиента

| Переменная | Назначение |
|---|---|
| `VITE_API_URL` | адрес REST API v1 (в Docker за nginx – `/api/v1`) |
| `VITE_SOCKET_URL` | адрес Socket.IO, необязательно |
| `VITE_SHOW_DEMO_ACCOUNTS` | `true` показывает на странице входа демо-учетные записи и пароли. В dev и в `docker-compose.yml` включена, в публичной сборке не задается: по умолчанию подсказка скрыта |

Переменные Vite вшиваются в сборку, поэтому для публичного клиента (Netlify) переменную `VITE_SHOW_DEMO_ACCOUNTS` не создают, а для демонстрации без неё сборку пересобирают.

Провайдер развертывания курсовой на PostgreSQL окончательно не выбран; файлы ниже описывают вариант Render + Netlify.

- **БД:** управляемая PostgreSQL → строка `DATABASE_URL` (для облачных баз с SSL — `DB_SSL=true`); MongoDB (например, Atlas) → `MONGO_URI`. Без `MONGO_URI` сервис работает, но чат недоступен.
- **Backend:** Render, файл `render.yaml` (Blueprint): перед стартом применяются миграции. Переменные: `DATABASE_URL`, `DB_SSL`, `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL`.
- **Frontend:** Netlify, base directory `client`, файл `client/netlify.toml`. Переменная `VITE_API_URL=https://<сервис>.onrender.com/api/v1`.
- **CI:** GitHub Actions (`.github/workflows/ci.yml`) запускает тесты сервера на временных PostgreSQL и MongoDB, тесты, lint и сборку клиента при каждом push.
