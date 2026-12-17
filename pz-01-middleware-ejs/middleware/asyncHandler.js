// Express 4 не ловит отклонённые промисы сам: обёртка передаёт ошибку в next(err)
module.exports = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
