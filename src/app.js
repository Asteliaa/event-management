const path = require('node:path')
const fs = require('node:fs')
const express = require('express')
const helmet = require('helmet')
const cors = require('cors')
const morgan = require('morgan')
const YAML = require('yaml')
const swaggerUi = require('swagger-ui-express')
const brand = require('./config/brand')
const config = require('./config')
const logger = require('./logger')
const apiRouter = require('./routes')
const { apiLimiter } = require('./middleware/rateLimit')
const { notFound, errorHandler } = require('./middleware/errorHandler')

const app = express()

// За обратным прокси (nginx, Railway) IP клиента берется из X-Forwarded-For – нужно для rate limit
app.set('trust proxy', config.trustProxy)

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
}))
// X-Instance – какой экземпляр backend ответил (видно в инструментах разработчика при балансировке nginx)
app.use((req, res, next) => {
  res.set('X-Instance', config.instanceId)
  next()
})
app.use(cors({ origin: config.clientUrl, exposedHeaders: ['Location', 'RateLimit', 'X-Instance'] }))
app.use(express.json({ limit: '100kb' }))
// в production в журнал попадает путь без query-string (в нем бывают токены и адреса), запись идет через логгер
morgan.token('path', (req) => (req.originalUrl || req.url || '').split('?')[0])
if (!config.isTest) {
  app.use(morgan(config.isProd ? ':remote-addr :method :path :status :res[content-length] - :response-time ms' : 'dev', {
    stream: { write: (line) => logger.info(line.trim()) }
  }))
}

// Документация API (OpenAPI 3) – http://localhost:5000/api/docs
const openapi = YAML.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'openapi.yaml'), 'utf8'))
app.get('/api/openapi.json', (req, res) => res.json(openapi))
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: `${brand.name} API` }))

app.use('/api/v1', apiLimiter, apiRouter)
// проверки состояния: /health – процесс жив (healthcheck Docker), /ready – состояние PostgreSQL, MongoDB и Redis
const { health, ready } = require('./controllers/health.controller')
app.get('/health', health)
app.get('/ready', ready)

app.use(notFound)
app.use(errorHandler)

module.exports = app
