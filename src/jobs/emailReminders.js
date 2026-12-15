const config = require('../config')
const emailReminders = require('../services/email-reminder.service')
const { LOCK_KEYS, withAdvisoryLock } = require('./lock')
const { createPeriodicJob } = require('./periodic')
const logger = require('../logger')

const runLocked = (now) => withAdvisoryLock(LOCK_KEYS.emailOutbox, () => emailReminders.runOnce(now))

const job = createPeriodicJob({
  name: 'письма-напоминания',
  lockKey: LOCK_KEYS.emailOutbox,
  run: () => emailReminders.runOnce(),
  onResult: ({ sent, failed }) => {
    if (sent || failed) logger.info('Письма-напоминания отправлены', { sent, failed })
  }
})

const start = (intervalMs = config.emailReminders.intervalMs) => job.start(intervalMs)

module.exports = { start, runOnce: emailReminders.runOnce, runLocked, tick: job.tick }
