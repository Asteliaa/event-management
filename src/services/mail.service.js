const nodemailer = require('nodemailer')
const config = require('../config')
const logger = require('../logger')

let transport = null
let testTransport = null

const getTransport = () => {
  if (testTransport) return testTransport
  if (!config.mail.host) return null
  transport ??= nodemailer.createTransport({
    host: config.mail.host,
    port: config.mail.port,
    secure: config.mail.secure,
    auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    disableFileAccess: true,
    disableUrlAccess: true
  })
  return transport
}

const send = async ({ to, subject, text }) => {
  const t = getTransport()
  if (!t) throw Object.assign(new Error('SMTP не настроен (SMTP_HOST)'), { code: 'MAIL_NOT_CONFIGURED' })
  await t.sendMail({ from: config.mail.from, to, subject, text })
}

const sendInBackground = (message, purpose) => send(message).catch((err) => {
  logger.error(`Письмо не отправлено (${purpose})`, { reason: err.code || err.name || 'ошибка SMTP' })
})

const isConfigured = () => Boolean(testTransport || config.mail.host)

const setTestTransport = (t) => { testTransport = t }

module.exports = { send, sendInBackground, isConfigured, setTestTransport }
