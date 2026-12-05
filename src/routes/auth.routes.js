const router = require('express').Router();
const h = require('../utils/asyncHandler');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { authLimiter, loginLimiter, resetIpLimiter, resetEmailLimiter } = require('../middleware/rateLimit');
const schemas = require('../validators/auth');
const { idParam } = require('../validators/common');
const { myRegistrations } = require('../validators/misc');
const ctrl = require('../controllers/auth.controller');
const waitlist = require('../controllers/waitlist.controller');
const qr = require('../controllers/qr-login.controller');
const noStore = require('../middleware/noStore');
const { z } = require('../validators/common');
const waitlistSchemas = require('../validators/waitlist');

// /api/v1/auth
// регистрация – лимит с IP; вход – лимит неудачных попыток по паре «IP + email»
router.post('/register', authLimiter, validate({ body: schemas.register }), h(ctrl.register));
router.post('/login', loginLimiter, validate({ body: schemas.login }), h(ctrl.login));

// восстановление пароля: письмо со ссылкой (ответ одинаков для любого адреса) и новый пароль по токену
router.post('/password/forgot', resetIpLimiter, validate({ body: schemas.forgotPassword }), resetEmailLimiter, h(ctrl.forgotPassword));
router.post('/password/reset', resetIpLimiter, validate({ body: schemas.resetPassword }), h(ctrl.resetPassword));

// /api/v1/auth/me – текущий пользователь и его данные
// Вход по QR-коду (только при заданном REDIS_URL): старт – гость с лимитом как у регистрации,
// просмотр, подтверждение и отказ – пользователь, уже вошедший на телефоне
const qrSession = z.object({ id: z.string().trim().min(1, 'Укажите id сессии').max(100) });
router.get('/qr', h(qr.status));
router.post('/qr/start', noStore, authLimiter, h(qr.start));
router.post('/qr/approve', noStore, authenticate, validate({ body: qrSession }), h(qr.approve));
router.post('/qr/reject', noStore, authenticate, validate({ body: qrSession }), h(qr.reject));
router.get('/qr/:id', noStore, authenticate, validate({ params: qrSession }), h(qr.peek));

router.get('/me', authenticate, h(ctrl.me));
router.patch('/me', authenticate, validate({ body: schemas.updateProfile }), h(ctrl.updateMe));
router.put('/me/password', authenticate, validate({ body: schemas.changePassword }), h(ctrl.changePassword));
router.get('/me/registrations', authenticate,
    validate({ query: myRegistrations }),
    h(ctrl.myRegistrations));
// свои записи в листе ожидания (К2)
router.get('/me/waitlist', authenticate, validate({ query: waitlistSchemas.mine }), h(waitlist.listMine));
router.post('/me/deactivate', authenticate, validate({ body: schemas.confirmPassword }), h(ctrl.deactivateMe));
router.delete('/me', authenticate, validate({ body: schemas.confirmPassword }), h(ctrl.deleteMe));
router.get('/me/favorites', authenticate, h(ctrl.myFavorites));
router.put('/me/favorites/:id', authenticate, validate({ params: idParam }), h(ctrl.addFavorite));
router.delete('/me/favorites/:id', authenticate, validate({ params: idParam }), h(ctrl.removeFavorite));

module.exports = router;
