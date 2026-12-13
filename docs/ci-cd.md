# CI/CD

## Непрерывная интеграция (GitHub Actions)

Файл `.github/workflows/ci.yml`. Запуск: push в `develop` и pull request в `develop`. Права `contents: read`, у каждой задачи `timeout-minutes`, новый запуск той же ветки отменяет предыдущий (`concurrency`). Версия Node берется из `.nvmrc`, зависимости ставятся `npm ci` с кешем npm.

| Задача | Что проверяет | Когда падает | Старт |
|---|---|---|---|
| Линтер | `npm run lint` сервера и клиента (ESLint, без предупреждений) | ошибка или предупреждение | сразу |
| Сервер (Jest) | тесты сервера на временных PostgreSQL 16, MongoDB 7 и Redis 7 (у каждого healthcheck) | тест не прошел | сразу |
| Сервер (Jest) – помощник | наборы `tests/assistant*` входят в тот же прогон; клиент модели подменен, ключ и сеть не нужны. Оценка качества `npm run assistant:eval` в CI не запускается | см. выше | сразу |
| Клиент (тесты) | `node --test` и Vitest | тест не прошел | сразу |
| Клиент (сборка) | `vite build` с `VITE_API_URL=/api/v1` | ошибка сборки | сразу |
| Docker | сборка образов `backend` (корневой `Dockerfile`) и `web` (`client/Dockerfile`) без публикации: те же файлы собирает Railway | образ не собирается | после линтера |
| Сквозные тесты | Playwright на одноразовом стенде в раннере; отчет и журналы загружаются артефактом `playwright-report` только при падении | сценарий не прошел | после линтера |
| Секреты (gitleaks) | вся история ветки (`fetch-depth: 0`), gitleaks v8.30.1 в Docker, значения скрыты (`--redact`) | найден ключ, токен или пароль | сразу |
| Зависимости (npm audit) | `npm audit --omit=dev --audit-level=high` для сервера и клиента | есть high или critical | сразу |

Секреты в workflow только тестовые и одноразовые: ключи JWT, пароли администратора и демо-пользователей для сквозных тестов генерируются внутри workflow (`openssl rand`) и маскируются в журнале.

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

Файл `.github/dependabot.yml`: раз в неделю для npm сервера, npm клиента, Dockerfile и GitHub Actions. Обновления minor и patch объединены в один запрос. Целевая ветка `develop`.

GitHub читает `dependabot.yml` только из ветки по умолчанию (`main`). Пока ветка по умолчанию `main`, запросы на обновление не создаются: после переключения по умолчанию на `develop` (см. «Настройки GitHub») Dependabot заработает.

## Непрерывная поставка (Railway)

Сервисы `backend` и `web` в Railway связаны с веткой `develop` (docs/deploy-railway.md). У обоих включен флаг **Wait for CI**:

1. push в `develop`;
2. Railway видит новый коммит, и деплой ждет в состоянии WAITING;
3. GitHub Actions выполняет все задачи workflow;
4. все зеленые – Railway собирает образ, у backend выполняет `npm run deploy:prepare` (миграции, seed при `SEED_ON_DEPLOY=true`), ждет ответа `/health` и переключает трафик;
5. хотя бы одна задача красная – деплой пропускается, в работе остается прежняя версия.

Откат на прежнюю версию – кнопкой Rollback у предыдущего деплоя (docs/deploy-railway.md, раздел «Где что смотреть»).

## Настройки GitHub (делает владелец)

Репозиторий → **Settings**:

1. **General** → **Default branch** → переключить на `develop` (кнопка со стрелками), подтвердить.
2. **Branches** → **Add branch ruleset** (или Add classic branch protection rule) для `develop`: включить **Require status checks to pass** и выбрать задачи `Линтер (сервер и клиент)`, `Сервер (Jest)`, `Клиент (тесты)`, `Клиент (сборка)`, `Docker (web и backend)`, `Сквозные тесты (Playwright)`, `Секреты (gitleaks)`, `Зависимости (npm audit)` (они появятся в списке после первого прогона); включить **Block force pushes** и оставить включенным запрет удаления ветки (**Restrict deletions**). Если нужно по-прежнему вливать PR самой, не включайте обязательный review.
3. **Code security** → включить **Secret scanning** и **Push protection**.

После смены ветки по умолчанию файл `.github/dependabot.yml` начнет работать (GitHub читает его из ветки по умолчанию).

## Журнал прогонов

