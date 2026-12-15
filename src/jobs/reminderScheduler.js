const config = require('../config')
const reminderService = require('../services/reminder.service')
const notificationService = require('../services/notification.service')
const waitlist = require('../services/waitlist-core')
const { LOCK_KEYS, withAdvisoryLock } = require('./lock')
const { createPeriodicJob } = require('./periodic')
const logger = require('../logger')

const runOnce = async (now = new Date()) => {
  const ids = await reminderService.takeDue(now)
  await notificationService.deliver(ids)
  await waitlist.closeExpired(now)
  return ids.length
}

const runLocked = (now) => withAdvisoryLock(LOCK_KEYS.reminders, () => runOnce(now))

const job = createPeriodicJob({
  name: 'напоминания',
  lockKey: LOCK_KEYS.reminders,
  run: () => runOnce(),
  onResult: (sent) => {
    if (sent) logger.info('Напоминания отправлены', { sent })
  }
})

const start = (intervalMs = config.reminders.intervalMs) => job.start(intervalMs)

module.exports = { start, runOnce, runLocked, tick: job.tick }
