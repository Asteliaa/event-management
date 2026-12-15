const { UniqueConstraintError, ForeignKeyConstraintError, ValidationError, DatabaseError } = require('sequelize')
const ApiError = require('../utils/ApiError')
const logger = require('../logger')

const notFound = (req, res, next) => next(ApiError.notFound(`Эндпоинт ${req.method} ${req.originalUrl} не найден`))

const errorHandler = (err, req, res, _next) => {
  let error = err

  if (err.type === 'entity.parse.failed') {
    error = ApiError.badRequest('Некорректный JSON в теле запроса')
  } else if (err.type === 'entity.too.large') {
    error = new ApiError(413, 'Слишком большое тело запроса', { code: 'PAYLOAD_TOO_LARGE' })
  } else if (err instanceof UniqueConstraintError) {
    error = ApiError.conflict('Запись с такими данными уже существует', 'DUPLICATE')
  } else if (err instanceof ForeignKeyConstraintError) {
    error = new ApiError(422, 'Связанная запись не найдена', {
      details: (err.fields || []).map((field) => ({ field, message: 'Связанная запись не найдена' }))
    })
  } else if (err instanceof ValidationError) {
    error = new ApiError(422, 'Ошибка валидации данных', {
      details: err.errors.map((e) => ({ field: e.path, message: e.message }))
    })
  } else if (err instanceof DatabaseError && err.parent?.code === '23514') {
    error = new ApiError(422, 'Данные нарушают ограничения базы данных', { code: 'CONSTRAINT_VIOLATION' })
  } else if (!(err instanceof ApiError)) {
    logger.error('Необработанная ошибка запроса', { err })
    error = new ApiError(500, 'Внутренняя ошибка сервера')
  }

  res.status(error.status).json({
    error: {
      status: error.status,
      code: error.code,
      message: error.message,
      ...(error.details && { details: error.details }),
      ...error.extra
    }
  })
}

module.exports = { notFound, errorHandler }
