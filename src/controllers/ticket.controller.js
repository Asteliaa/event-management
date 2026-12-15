const ticketService = require('../services/ticket.service')
const checkinLog = require('../services/checkin-log.service')

const ticket = async (req, res) => res.json(await ticketService.issue(req.params.id, req.user))

const checkIn = async (req, res) => res.json(await ticketService.checkIn(req.params.id, req.user, req.body.token, { method: req.body.method }))

const summary = async (req, res) => res.json(await ticketService.summary(req.params.id, req.user))

const scanStats = async (req, res) => res.json(await checkinLog.stats(req.params.id, req.user))

module.exports = { ticket, checkIn, summary, scanStats }
