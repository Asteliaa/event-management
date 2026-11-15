const router = require('express').Router();
const h = require('../utils/asyncHandler');
const validate = require('../middleware/validate');
const noStore = require('../middleware/noStore');
const { authenticate } = require('../middleware/auth');
const { idParam } = require('../validators/common');
const schemas = require('../validators/announcement');
const ctrl = require('../controllers/announcement.controller');

// /api/v1/announcements – одно объявление: просмотр (участникам по аудитории), правка и удаление
// (владельцу мероприятия и администратору). Права и видимость проверяет сервис
router.use(noStore, authenticate);
router.get('/:id', validate({ params: idParam }), h(ctrl.get));
router.patch('/:id', validate({ params: idParam, body: schemas.update }), h(ctrl.update));
router.delete('/:id', validate({ params: idParam }), h(ctrl.remove));

module.exports = router;
