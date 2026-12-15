const assistant = require('../assistant/service')

const chat = async (req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json(await assistant.chat(req.body))
}

module.exports = { chat }
