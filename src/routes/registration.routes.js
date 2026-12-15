const router = require('express').Router()
const h = require('../utils/asyncHandler')
const validate = require('../middleware/validate')
const { authenticate } = require('../middleware/auth')
const { registrationUpdate, registrationCancel } = require('../validators/misc')
const { idParam } = require('../validators/common')
const noStore = require('../middleware/noStore')
const ctrl = require('../controllers/registration.controller')
const questions = require('../controllers/question.controller')
const tickets = require('../controllers/ticket.controller')
const { answersUpdate } = require('../validators/question')

router.use(authenticate)
router.get('/:id/ticket', noStore, validate({ params: idParam }), h(tickets.ticket))
router.patch('/:id', validate({ params: idParam, body: registrationUpdate }), h(ctrl.update))
router.put('/:id/answers', validate({ params: idParam, body: answersUpdate }), h(questions.updateAnswers))
router.delete('/:id', validate({ params: idParam, body: registrationCancel }), h(ctrl.cancel))

module.exports = router
