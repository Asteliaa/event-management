# Развертывание

Состояние: подготовлены файлы, само развертывание не выполнялось.

Провайдер развертывания курсовой на PostgreSQL окончательно не выбран; файлы ниже описывают вариант Render + Netlify.

- **БД:** управляемая PostgreSQL → строка `DATABASE_URL` (для облачных баз с SSL — `DB_SSL=true`); MongoDB (например, Atlas) → `MONGO_URI`. Без `MONGO_URI` сервис работает, но чат недоступен.
- **Backend:** Render, файл `render.yaml` (Blueprint): перед стартом применяются миграции. Переменные: `DATABASE_URL`, `DB_SSL`, `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL`.
- **Frontend:** Netlify, base directory `client`, файл `client/netlify.toml`. Переменная `VITE_API_URL=https://<сервис>.onrender.com/api/v1`.
- **CI:** GitHub Actions (`.github/workflows/ci.yml`) запускает тесты сервера на временных PostgreSQL и MongoDB, тесты, lint и сборку клиента при каждом push.
