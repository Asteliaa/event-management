const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');
const brand = require('./config/brand');
const config = require('./config');
const apiRouter = require('./routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

// За обратным прокси (nginx, Railway) IP клиента берется из X-Forwarded-For – нужно для rate limit
app.set('trust proxy', 1);

// Безопасность: заголовки HTTP (helmet), CORS только для адресов клиента.
// CSP helmet действует на ответы backend (API, документация Swagger). Страницу клиента отдает nginx без CSP;
// источник аналитики Plausible (docs/analytics.md) разрешен и здесь, чтобы правила не расходились
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            scriptSrc: ["'self'", 'https://plausible.io'],
            connectSrc: ["'self'", 'https://plausible.io']
        }
    }
}));
// X-Instance – какой экземпляр backend ответил (видно в инструментах разработчика при балансировке nginx)
app.use((req, res, next) => {
    res.set('X-Instance', config.instanceId);
    next();
});
app.use(cors({ origin: config.clientUrl, exposedHeaders: ['Location', 'RateLimit', 'X-Instance'] }));
app.use(express.json({ limit: '100kb' }));
if (!config.isTest) app.use(morgan(config.isProd ? 'combined' : 'dev'));

// Документация API (OpenAPI 3) – http://localhost:5000/api/docs
const openapi = YAML.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'openapi.yaml'), 'utf8'));
app.get('/api/openapi.json', (req, res) => res.json(openapi));
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: `${brand.name} API` }));

app.use('/api/v1', apiRouter);
// проверки состояния: /health – процесс жив (healthcheck Docker), /ready – состояние PostgreSQL, MongoDB и Redis
const { health, ready } = require('./controllers/health.controller');
app.get('/health', health);
app.get('/ready', ready);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
