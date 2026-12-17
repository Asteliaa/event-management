const crypto = require('node:crypto')

const notFound = (req, res) => {
  res.status(404).render('404', { title: 'Страница не найдена', url: req.path })
}

// Четыре параметра: Express распознает функцию как обработчик ошибок.
// Стек и текст ошибки остаются только в консоли сервера.
const serverError = (err, req, res, next) => {
  const requestId = crypto.randomBytes(4).toString('hex')
  console.error(`[${requestId}] ${err.stack}`)
  if (res.headersSent) return next(err)
  const status = err.status === 413 || err.status === 400 ? err.status : 500
  const page = status === 500 ? '500' : '400'
  res.status(status).render(page, {
    title: status === 500 ? 'Внутренняя ошибка сервера' : 'Некорректный запрос',
    requestId,
    user: res.locals.user || { name: 'Гость' },
    authQuery: res.locals.authQuery || ''
  })
}

module.exports = { notFound, serverError }
