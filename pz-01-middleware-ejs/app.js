const path = require('node:path')
const express = require('express')
const logger = require('./middleware/logger')
const { authenticate } = require('./middleware/auth')
const { notFound, serverError } = require('./middleware/errorHandler')
const eventsRouter = require('./routes/events')

function createApp () {
  const app = express()
  app.disable('x-powered-by')
  app.set('view engine', 'ejs')
  app.set('views', path.join(__dirname, 'views'))

  // функции-помощники для всех шаблонов
  app.locals.formatDate = (d) => new Date(d).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'medium' })
  app.locals.typeName = { conference: 'Конференция', webinar: 'Вебинар', meeting: 'Встреча' }

  // Порядок важен: статика, разбор формы, роль, журнал, маршруты, 404, 500
  app.use(express.static(path.join(__dirname, 'public')))
  app.use(express.urlencoded({ extended: false, limit: '20kb', parameterLimit: 20 }))
  app.use(authenticate)
  app.use(logger)
  app.use('/', eventsRouter)
  app.use(notFound)
  app.use(serverError)
  return app
}

module.exports = { createApp }
