const { sequelize, connect, describeTarget } = require('../src/db')
const mongo = require('../src/db/mongo')
const chat = require('../src/services/chat.service');

(async () => {
  console.log(`PostgreSQL: ${describeTarget()}; MongoDB: ${mongo.describeTarget()}`)
  await connect()
  await mongo.connect()
  const { removed, anonymized } = await chat.reconcile()
  console.log(`Сверка завершена: удалено сообщений ${removed}, обезличено ${anonymized}`)
})()
  .catch((err) => {
    console.error('Ошибка сверки:', err.message)
    process.exitCode = 1
  })
  .finally(() => Promise.allSettled([sequelize.close(), mongo.close()]))
