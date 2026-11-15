const router = require('express').Router();
const h = require('../utils/asyncHandler');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { idParam } = require('../validators/common');
const schemas = require('../validators/waitlist');
const ctrl = require('../controllers/waitlist.controller');

// /api/v1/waitlist – своя запись в листе ожидания: просмотр (и организатору), выход, правка ответов
router.use(authenticate);
router.get('/:id', validate({ params: idParam }), h(ctrl.get));
router.put('/:id/answers', validate({ params: idParam, body: schemas.answersUpdate }), h(ctrl.updateAnswers));
router.delete('/:id', validate({ params: idParam }), h(ctrl.leave));

module.exports = router;
