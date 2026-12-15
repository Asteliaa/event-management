const jwt = require('jsonwebtoken')
const config = require('../config')
const { User } = require('../models')
const { isValidId } = require('../utils/id')
const ApiError = require('../utils/ApiError')

const readToken = (req) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ')
  return scheme === 'Bearer' && token ? token : null
}

const loadUser = async (token) => {
  let payload
  try {
    payload = jwt.verify(token, config.jwt.secret)
  } catch {
    throw ApiError.unauthorized('Недействительный или просроченный токен')
  }
  const user = isValidId(String(payload.id)) ? await User.findByPk(payload.id) : null
  if (!user || user.status === 'deleted') throw ApiError.unauthorized('Пользователь не найден')
  if ((payload.tv ?? 0) !== user.tokenVersion) throw ApiError.unauthorized('Сеанс завершен, войдите снова')
  if (user.blocked) throw ApiError.forbidden('Учетная запись заблокирована')
  if (user.status !== 'active') throw ApiError.forbidden('Учетная запись деактивирована')
  return { id: String(user.id), email: user.email, name: user.name, role: user.role }
}

const authenticate = async (req, res, next) => {
  try {
    const token = readToken(req)
    if (!token) throw ApiError.unauthorized('Требуется авторизация: заголовок Authorization: Bearer <token>')
    req.user = await loadUser(token)
    next()
  } catch (err) {
    next(err)
  }
}

const optionalAuth = async (req, res, next) => {
  const token = readToken(req)
  if (!token) return next()
  try {
    req.user = await loadUser(token)
  } catch {
  }
  next()
}

const ROLE_NAMES = { admin: 'администраторов', organizer: 'организаторов' }
const requireRole = (...roles) => (req, res, next) =>
  next(req.user && roles.includes(req.user.role)
    ? undefined
    : ApiError.forbidden(`Доступ только для ${roles.map((r) => ROLE_NAMES[r] || r).join(' и ')}`))

const isAdmin = requireRole('admin')

module.exports = { authenticate, optionalAuth, requireRole, isAdmin }
