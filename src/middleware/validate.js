const ApiError = require('../utils/ApiError')

const validate = (schemas) => (req, res, next) => {
  const details = []
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue
    const result = schemas[part].safeParse(req[part] ?? {})
    if (result.success) {
      req.valid = { ...req.valid, [part]: result.data }
      if (part !== 'query') req[part] = result.data
    } else {
      details.push(...result.error.issues.map((i) => ({
        field: [part, ...i.path].join('.'),
        message: i.message
      })))
    }
  }
  if (details.length) {
    return next(new ApiError(422, 'Ошибка валидации данных', { details }))
  }
  next()
}

module.exports = validate
