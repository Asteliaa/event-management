const qrLogin = require('../services/qr-login.service')

const status = (req, res) => res.json({ enabled: qrLogin.isEnabled() })

const start = async (req, res) => res.status(201).json(await qrLogin.start({ userAgent: req.get('user-agent'), ip: req.ip }))

const peek = async (req, res) => res.json(await qrLogin.peek(req.params.id))

const approve = async (req, res) => {
  await qrLogin.approve(req.body.id, req.user)
  res.json({ ok: true })
}
const reject = async (req, res) => res.json(await qrLogin.reject(req.body.id))

module.exports = { status, start, peek, approve, reject }
