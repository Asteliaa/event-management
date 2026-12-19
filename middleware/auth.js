/**
 * Имитация авторизации параметром ?auth=1. Без параметра пользователь гость.
 * requireAuth не вызывает next() для гостя, поэтому контроллер не выполняется.
 */

function simulateAuth(req, res, next) {
  // ?auth=true или повтор параметра прав не дают
  const authorized = req.query.auth === '1';

  req.user = authorized
    ? { name: 'Организатор', role: 'organizer' }
    : { name: 'Гость', role: 'guest' };

  // link() сохраняет ?auth=1 в ссылках внутри сайта
  res.locals.user = req.user;
  res.locals.link = (path) => {
    if (!authorized) return path;
    return path + (path.includes('?') ? '&' : '?') + 'auth=1';
  };
  next();
}

function requireAuth(req, res, next) {
  if (req.user && req.user.role === 'organizer') return next();
  res.status(403).render('403', {
    title: 'Доступ запрещен',
    loginPath: '/login?next=' + encodeURIComponent(req.method === 'GET' ? req.path : '/')
  });
}

/** Адрес возврата после входа. Внешние адреса заменяются на главную. */
function safeNext(value) {
  if (typeof value !== 'string') return '/';
  return /^\/(?!\/)[A-Za-z0-9\-_/]{0,100}$/.test(value) ? value : '/';
}

module.exports = { simulateAuth, requireAuth, safeNext };
