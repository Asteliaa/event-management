const waitlistService = require('../services/waitlist.service');

// Лист ожидания (К2)
const join = async (req, res) => res.status(201).json(await waitlistService.join(req.params.id, req.user, req.body));
const get = async (req, res) => res.json(await waitlistService.get(req.params.id, req.user));
const leave = async (req, res) => res.json(await waitlistService.leave(req.params.id, req.user));
const updateAnswers = async (req, res) => res.json(await waitlistService.updateAnswers(req.params.id, req.user, req.body));
const listForEvent = async (req, res) => res.json(await waitlistService.listForEvent(req.params.id, req.user, req.valid.query));
const listMine = async (req, res) => res.json(await waitlistService.listMine(req.user.id, req.valid.query));

module.exports = { join, get, leave, updateAnswers, listForEvent, listMine };
