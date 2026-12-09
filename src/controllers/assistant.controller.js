const assistant = require('../assistant/service')

// Диалог с помощником: история приходит от клиента целиком (последние сообщения), на сервере она не хранится
const chat = async (req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json(await assistant.chat(req.body))
}

module.exports = { chat }
