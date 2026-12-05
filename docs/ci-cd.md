# CI/CD

## Непрерывная интеграция (GitHub Actions)

Файл `.github/workflows/ci.yml`. Workflow запускается при каждом push в любую ветку и при каждом pull request.

| Job | Что проверяет | Когда падает |
|---|---|---|
| Сервер (Jest) | все тесты сервера (`npm test`) на временных сервисах PostgreSQL 16, MongoDB 7 и Redis 7 | хотя бы один тест не прошел |
| Клиент (lint + build) | `oxlint`, тесты клиента (`node --test`), сборка Vite с `VITE_API_URL=/api/v1` | ошибка lint, тест или сборка |
| Секреты (gitleaks) | вся история ветки (`fetch-depth: 0`), gitleaks v8.30.1 в Docker, найденные значения в журнале скрыты (`--redact`) | найден ключ, токен или пароль |
| Зависимости (npm audit) | `npm audit --audit-level=high` для сервера и клиента | есть уязвимость уровня high или critical |

Тестовые сервисы:

- `TEST_DATABASE_URL` и `TEST_MONGO_URI` указывают на временные базы с именами `*_test` (тесты очищают базу и проверяют имя перед очисткой);
- `TEST_REDIS_URL=redis://localhost:6379`. Без этой переменной наборы `redis-cluster`, `rateLimit-redis` и часть `qr-login` пропускаются. В CI они выполняются.

Пароль тестового PostgreSQL в workflow не секрет: база существует только во время прогона и недоступна извне.

### Уязвимости зависимостей

05.12.2026 для зеленого `npm audit --audit-level=high` сделано следующее:

- `zod` обновлен с 3.25 до 4.6.7: в 3.x исправления уязвимости нет (GHSA-mrhx-c7xc-m3w5). Все 370 тестов сервера проходят без изменения валидаторов;
- `ws` закреплен на `^8.23.1` через `overrides` в `package.json` сервера и клиента (GHSA-37g9-w4hg-h9qr). Без этого `npm audit fix` предлагал откатить `socket.io-client` до 4.2.0;
- `npm audit fix` без `--force` обновил транзитивные зависимости (`engine.io`, `socket.io-adapter`, `cross-spawn`).

Остаются уязвимости уровня moderate в инструментах разработки (`jest`, `nodemon`) и в `uuid` внутри `sequelize`. Их исправление `npm audit` предлагает только откатом пакетов на старые мажорные версии. Порог `high` их не учитывает.

### Dependabot

Файл `.github/dependabot.yml`: раз в неделю для npm сервера, npm клиента, Dockerfile и GitHub Actions. Обновления minor и patch объединены в один запрос. Целевая ветка `coursework/mongo-chat`.

GitHub читает `dependabot.yml` только из ветки по умолчанию (`main`). Пока файл есть только в `coursework/mongo-chat`, запросы на обновление не создаются. Чтобы включить Dependabot, файл нужно перенести в `main`.

## Непрерывная поставка (Railway)

Сервисы `backend` и `web` в Railway связаны с веткой `coursework/mongo-chat` (docs/deploy-railway.md). У обоих включен флаг **Wait for CI**:

1. push в `coursework/mongo-chat`;
2. Railway видит новый коммит, и деплой ждет в состоянии WAITING;
3. GitHub Actions выполняет все четыре job;
4. все зеленые – Railway собирает образ, у backend выполняет `npm run deploy:prepare` (миграции, seed при `SEED_ON_DEPLOY=true`), ждет ответа `/health` и переключает трафик;
5. хотя бы один job красный – деплой пропускается, в работе остается прежняя версия.

Откат на прежнюю версию – кнопкой Rollback у предыдущего деплоя (docs/deploy-railway.md, раздел «Где что смотреть»).

## Журнал прогонов

Ссылки на прогоны GitHub Actions записываются в `docs/state/test-runs/` (файлы `*_ci.txt`).
