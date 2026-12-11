const ticketService = require('../services/ticket.service')
const checkinLog = require('../services/checkin-log.service')

// GET /registrations/:id/ticket – свой билет: токен и QR-код (SVG)
const ticket = async (req, res) => res.json(await ticketService.issue(req.params.id, req.user))

// POST /events/:id/check-in – отметка прихода по токену билета (организатор или администратор)
const checkIn = async (req, res) => res.json(await ticketService.checkIn(req.params.id, req.user, req.body.token, { method: req.body.method }))

// GET /events/:id/check-in – счетчики и список пришедших для экрана сканера
const summary = async (req, res) => res.json(await ticketService.summary(req.params.id, req.user))

// GET /events/:id/check-in/stats – статистика по журналу сканов (MongoDB)
const scanStats = async (req, res) => res.json(await checkinLog.stats(req.params.id, req.user))

module.exports = { ticket, checkIn, summary, scanStats }
