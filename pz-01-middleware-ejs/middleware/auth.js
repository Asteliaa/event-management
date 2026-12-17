// Имитация авторизации: ?auth=1 дает роль «Администратор», иначе «Гость».
const authenticate = (req, res, next) => {
  const isAdmin = req.query.auth === '1'
  req.user = { name: isAdmin ? 'Администратор' : 'Гость', isAdmin }
  res.locals.user = req.user
  res.locals.authQuery = isAdmin ? '?auth=1' : ''
  next()
}

// Защита маршрута: гостю отвечает 403 без вызова next()
const requireAdmin = (req, res, next) => {
  if (req.user.isAdmin) return next()
  return res.status(403).render('403', { title: 'Нет доступа' })
}

module.exports = { authenticate, requireAdmin }
