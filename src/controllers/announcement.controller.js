const announcementService = require('../services/announcement.service');

// Объявления и ссылки на материалы (К3)
const list = async (req, res) => res.json(await announcementService.list(req.params.id, req.user));
const create = async (req, res) => res.status(201).json(await announcementService.create(req.params.id, req.user, req.body));
const get = async (req, res) => res.json(await announcementService.get(req.params.id, req.user));
const update = async (req, res) => res.json(await announcementService.update(req.params.id, req.user, req.body));
const remove = async (req, res) => {
    await announcementService.remove(req.params.id, req.user);
    res.status(204).end();
};

module.exports = { list, create, get, update, remove };
