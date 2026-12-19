/**
 * Маршруты страниц. Изменение данных и журнал закрыты requireAuth прямо здесь,
 * чтобы защиту каждого адреса было видно в одном месте.
 */
const express = require('express');
const ctrl = require('../controllers/eventController');
const { requireAuth, safeNext } = require('../middleware/auth');
const { methodNotAllowed } = require('../middleware/errors');
const asyncHandler = require('../utils/asyncHandler');
const { CONFIG } = require('../utils/constants');

const router = express.Router();

router.route('/')
  .get(asyncHandler(ctrl.list))
  .all(methodNotAllowed('GET, HEAD'));

router.route('/item/:id')
  .get(asyncHandler(ctrl.detail))
  .all(methodNotAllowed('GET, HEAD'));

router.route('/item/:id/delete')
  .post(requireAuth, asyncHandler(ctrl.remove))
  .all(methodNotAllowed('POST'));

// Форма разбирается только после проверки прав, чтобы гость не нагружал сервер
router.route('/add')
  .get(requireAuth, ctrl.showForm)
  .post(requireAuth, express.urlencoded({ extended: false, limit: CONFIG.form.bodyLimit, parameterLimit: CONFIG.form.parameterLimit }), asyncHandler(ctrl.create))
  .all(methodNotAllowed('GET, HEAD, POST'));

router.route('/login')
  .get((req, res) => {
    res.render('login', { title: 'Вход', nextPath: safeNext(req.query.next) });
  })
  .all(methodNotAllowed('GET, HEAD'));

router.route('/logs')
  .get(requireAuth, asyncHandler(ctrl.logs))
  .all(methodNotAllowed('GET, HEAD'));

module.exports = router;
