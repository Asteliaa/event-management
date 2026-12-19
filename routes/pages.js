/**
 * Маршруты страниц.
 *   GET  /            – список мероприятий
 *   GET  /item/:id    – детальная страница
 *   GET  /add         – форма добавления (только организатор, гостю 403)
 *   POST /add         – добавление в базу данных и редирект на главную
 *   GET  /login       – страница входа (имитация)
 *   POST /item/:id/delete – удаление мероприятия (только организатор)
 *   GET  /logs        – журнал запросов из таблицы logs (только организатор)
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

// Удаление: только организатор, затем контроллер
router.route('/item/:id/delete')
  .post(requireAuth, asyncHandler(ctrl.remove))
  .all(methodNotAllowed('POST'));

// Несколько middleware подряд для одного маршрута: сначала проверка доступа,
// затем разбор формы, затем контроллер
router.route('/add')
  .get(requireAuth, ctrl.showForm)
  .post(requireAuth, express.urlencoded({ extended: false, limit: CONFIG.form.bodyLimit, parameterLimit: CONFIG.form.parameterLimit }), asyncHandler(ctrl.create))
  .all(methodNotAllowed('GET, HEAD, POST'));

router.route('/login')
  .get((req, res) => {
    res.render('login', { title: 'Вход', nextPath: safeNext(req.query.next) });
  })
  .all(methodNotAllowed('GET, HEAD'));

// Журнал запросов: чтение из базы, ошибки – через asyncHandler в next(err)
router.route('/logs')
  .get(requireAuth, asyncHandler(ctrl.logs))
  .all(methodNotAllowed('GET, HEAD'));

module.exports = router;
