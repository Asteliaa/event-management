const router = require('express').Router()
const h = require('../utils/asyncHandler')
const validate = require('../middleware/validate')
const { optionalAuth } = require('../middleware/auth')
const { assistantMinuteLimiter, assistantDayLimiter } = require('../middleware/rateLimit')
const { chatRequest } = require('../assistant/schemas')
const ctrl = require('../controllers/assistant.controller')

// /api/v1/assistant: доступен гостям; с токеном суточный лимит считается на пользователя
router.post('/chat', optionalAuth, assistantMinuteLimiter, assistantDayLimiter, validate({ body: chatRequest }), h(ctrl.chat))

module.exports = router
