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

app.set('trust proxy', config.trustProxy)

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      scriptSrc: ["'self'", 'https://plausible.io'],
      connectSrc: ["'self'", 'https://plausible.io']
    }
  }
}))
app.use((req, res, next) => {
  res.set('X-Instance', config.instanceId)
  next()
})
app.use(cors({ origin: config.clientUrl, exposedHeaders: ['Location', 'RateLimit', 'X-Instance'] }))
app.use(express.json({ limit: '100kb' }))
morgan.token('path', (req) => (req.originalUrl || req.url || '').split('?')[0])
if (!config.isTest) {
  app.use(morgan(config.isProd ? ':remote-addr :method :path :status :res[content-length] - :response-time ms' : 'dev', {
    stream: { write: (line) => logger.info(line.trim()) }
  }))
}

const openapi = YAML.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'openapi.yaml'), 'utf8'))
app.get('/api/openapi.json', (req, res) => res.json(openapi))
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: `${brand.name} API` }))

app.use('/api/v1', apiLimiter, apiRouter)
const { health, ready } = require('./controllers/health.controller')
app.get('/health', health)
app.get('/ready', ready)

app.use(notFound)
app.use(errorHandler)

module.exports = app
