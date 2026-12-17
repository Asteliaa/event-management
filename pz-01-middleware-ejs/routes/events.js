const express = require('express')
const Event = require('../models/Event')
const Log = require('../models/Log')
const limits = require('../limits.json')
const asyncHandler = require('../middleware/asyncHandler')
const { requireAdmin } = require('../middleware/auth')
const { validateEvent } = require('../validate')

const router = express.Router()

// GET / : список из БД, фильтр по типу
router.get('/', asyncHandler(async (req, res) => {
  const type = limits.types.includes(req.query.type) ? req.query.type : null
  const events = await Event.findAll({ where: type ? { type } : {}, order: [['createdAt', 'DESC']] })
  res.render('index', { title: 'Мероприятия', events, type, types: limits.types })
}))

// GET /item/:id : детальная страница
router.get('/item/:id', asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id)
  const event = Number.isInteger(id) && id > 0 ? await Event.findByPk(id) : null
  if (!event) return next()
  res.render('item', { title: event.title, event })
}))

// Два middleware на одном маршруте: сначала роль, затем обработчик
router.get('/add', requireAdmin, (req, res) => {
  res.render('add', { title: 'Добавить мероприятие', values: {}, errors: {}, types: limits.types, limits })
})

router.post('/add', requireAdmin, asyncHandler(async (req, res) => {
  const { values, errors, ok } = validateEvent(req.body || {})
  if (!ok) {
    return res.status(400).render('add', { title: 'Добавить мероприятие', values, errors, types: limits.types, limits })
  }
  await Event.create({ ...values, capacity: Number(values.capacity), price: Number(values.price) })
  res.redirect('/?auth=1')
}))

router.post('/delete/:id', requireAdmin, asyncHandler(async (req, res, next) => {
  const id = Number(req.params.id)
  const event = Number.isInteger(id) && id > 0 ? await Event.findByPk(id) : null
  if (!event) return next()
  await event.destroy()
  res.redirect('/?auth=1')
}))

// GET /logs : последние записи журнала из таблицы Logs
router.get('/logs', asyncHandler(async (req, res) => {
  const logs = await Log.findAll({ order: [['id', 'DESC']], limit: limits.logLines })
  res.render('logs', { title: 'Журнал запросов', logs })
}))

module.exports = router
