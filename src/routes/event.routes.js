const router = require('express').Router()
const h = require('../utils/asyncHandler')
const validate = require('../middleware/validate')
const { authenticate, optionalAuth, requireRole } = require('../middleware/auth')
const schemas = require('../validators/event')
const { registrationList, managedList, checkIn } = require('../validators/misc')
const tickets = require('../controllers/ticket.controller')
const { idParam } = require('../validators/common')
const ctrl = require('../controllers/event.controller')
const questions = require('../controllers/question.controller')
const waitlist = require('../controllers/waitlist.controller')
const waitlistSchemas = require('../validators/waitlist')
const questionSchemas = require('../validators/question')
const announcements = require('../controllers/announcement.controller')
const announcementSchemas = require('../validators/announcement')
const noStore = require('../middleware/noStore')

// /api/v1/events
router.get('/', validate({ query: schemas.list }), h(ctrl.list))
router.get('/cities', h(ctrl.cities))
// мероприятия текущего организатора (администратор с ?all=true – все)
router.get('/managed', authenticate, requireRole('organizer', 'admin'), validate({ query: managedList }), h(ctrl.managed))
router.get('/:id', validate({ params: idParam }), optionalAuth, h(ctrl.getById))
router.get('/:id/similar', validate({ params: idParam }), h(ctrl.similar))
router.get('/:id/calendar.ics', validate({ params: idParam }), optionalAuth, h(ctrl.calendar))

// создание – организаторы и администраторы; изменение и удаление – владелец или администратор (проверяет сервис)
router.post('/', authenticate, requireRole('organizer', 'admin'), validate({ body: schemas.create }), h(ctrl.create))
router.patch('/:id', authenticate, validate({ params: idParam, body: schemas.update }), h(ctrl.update))
router.delete('/:id', authenticate, validate({ params: idParam }), h(ctrl.remove))
router.get('/:id/stats', authenticate, validate({ params: idParam }), h(ctrl.stats))
// смена состояния публикации – отдельными действиями (владелец или администратор)
router.post('/:id/publish', authenticate, validate({ params: idParam }), h(ctrl.publish))
router.post('/:id/unpublish', authenticate, validate({ params: idParam }), h(ctrl.unpublish))
router.post('/:id/cancel', authenticate, validate({ params: idParam, body: schemas.cancel }), h(ctrl.cancel))

// Вопросы регистрационной формы: просмотр – всем (черновик – владельцу и администратору),
// изменение – владельцу и администратору (проверяет сервис)
router.get('/:id/questions', validate({ params: idParam }), optionalAuth, h(questions.list))
router.post('/:id/questions', authenticate, validate({ params: idParam, body: questionSchemas.create }), h(questions.create))
router.put('/:id/questions/order', authenticate, validate({ params: idParam, body: questionSchemas.reorder }), h(questions.reorder))
router.patch('/:id/questions/:questionId', authenticate,
  validate({ params: questionSchemas.params, body: questionSchemas.update }), h(questions.update))
router.delete('/:id/questions/:questionId', authenticate, validate({ params: questionSchemas.params }), h(questions.remove))

// Вложенный ресурс: регистрации мероприятия
router.post('/:id/registrations', authenticate, validate({ params: idParam, body: schemas.register }), h(ctrl.register))
router.get('/:id/registrations', authenticate,
  validate({ params: idParam, query: registrationList }), h(ctrl.registrations))

// Чек-ин по QR-билетам: отметка прихода и сводка для экрана сканера – организатор мероприятия или администратор
router.post('/:id/check-in', noStore, authenticate, validate({ params: idParam, body: checkIn }), h(tickets.checkIn))
router.get('/:id/check-in', noStore, authenticate, validate({ params: idParam }), h(tickets.summary))
router.get('/:id/check-in/stats', noStore, authenticate, validate({ params: idParam }), h(tickets.scanStats))

// Лист ожидания (К2): постановка – вошедшему пользователю на заполненное мероприятие,
// очередь целиком – владельцу и администратору
router.post('/:id/waitlist', authenticate, validate({ params: idParam, body: waitlistSchemas.join }), h(waitlist.join))
router.get('/:id/waitlist', authenticate, validate({ params: idParam, query: waitlistSchemas.forEvent }), h(waitlist.listForEvent))

// Объявления (К3): список – участникам и ожидающим (по аудитории), владельцу и администратору;
// публикация – владельцу и администратору. Ответы не кэшируются
router.get('/:id/announcements', noStore, authenticate, validate({ params: idParam }), h(announcements.list))
router.post('/:id/announcements', noStore, authenticate,
  validate({ params: idParam, body: announcementSchemas.create }), h(announcements.create))

module.exports = router
