const Log = require('../models/Log')

// Четный вариант: журнал пишется в таблицу БД.
// Запись идет ДО маршрута: при сбое запрос не выполняется, а пользователь
// получает страницу 500 (журнал обязателен).
module.exports = async (req, res, next) => {
  const time = new Date().toLocaleTimeString('ru-RU')
  console.log(`[${req.method}] ${req.originalUrl} - ${time}`)
  try {
    await Log.create({
      method: req.method.slice(0, 10),
      url: req.originalUrl.replace(/[\r\n\t]/g, ' ').slice(0, 300)
    })
    next()
  } catch (err) {
    next(err)
  }
}
