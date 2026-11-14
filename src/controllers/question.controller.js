const questionService = require('../services/question.service');

// Вопросы регистрационной формы (К1)
const list = async (req, res) => res.json(await questionService.list(req.params.id, req.user));

const create = async (req, res) => {
    res.status(201).json(await questionService.create(req.params.id, req.user, req.body));
};

const update = async (req, res) => res.json(await questionService.update(req.params.id, req.params.questionId, req.user, req.body));

const reorder = async (req, res) => res.json(await questionService.reorder(req.params.id, req.user, req.body));

const remove = async (req, res) => {
    await questionService.remove(req.params.id, req.params.questionId, req.user);
    res.status(204).send();
};

// PUT /registrations/:id/answers – участник меняет свои ответы до начала мероприятия
const updateAnswers = async (req, res) => res.json(await questionService.updateAnswers(req.params.id, req.user, req.body));

module.exports = { list, create, update, reorder, remove, updateAnswers };
