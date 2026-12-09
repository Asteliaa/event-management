const router = require('express').Router()
const { health, ready } = require('../controllers/health.controller')

// Версия 1 REST API: /api/v1/...
router.get('/health', health)
router.get('/ready', ready)

router.use('/auth', require('./auth.routes'))
router.use('/events', require('./event.routes'))
router.use('/registrations', require('./registration.routes'))
router.use('/waitlist', require('./waitlist.routes'))
router.use('/announcements', require('./announcement.routes'))
router.use('/reminders', require('./reminder.routes'))
router.use('/notifications', require('./notification.routes'))
router.use('/categories', require('./category.routes'))
router.use('/assistant', require('./assistant.routes'))
router.use('/admin', require('./admin.routes'))

module.exports = router
