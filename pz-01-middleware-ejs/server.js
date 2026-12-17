const { createApp } = require('./app')
const { sequelize } = require('./config/db')
const Event = require('./models/Event')
require('./models/Log')

const port = Number(process.env.PORT) || 3001

async function seed () {
  if (await Event.count() > 0) return
  await Event.bulkCreate([
    { title: 'Конференция по веб-разработке', type: 'conference', city: 'Минск', description: 'Доклады о серверной и клиентской разработке.', capacity: 300, price: 40 },
    { title: 'Вебинар про Docker', type: 'webinar', city: 'Онлайн', description: 'Контейнеры для учебных проектов: основы и практика.', capacity: 1000, price: 0 },
    { title: 'Встреча выпускников', type: 'meeting', city: 'Брест', description: 'Неформальная встреча с обсуждением планов.', capacity: 60, price: 10 }
  ])
}

async function start () {
  try {
    await sequelize.sync()
    await seed()
  } catch (err) {
    // сервер стартует и без базы: каждая страница тогда отвечает оформленной 500
    console.error('База недоступна при запуске:', err.message)
  }
  createApp().listen(port, () => console.log(`MeetGrid ПЗ1: http://localhost:${port}`))
}

start()
