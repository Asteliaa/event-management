const { withAdvisoryLock } = require('./lock')
const logger = require('../logger')

const createPeriodicJob = ({ name, lockKey, run, onResult }) => {
  let current = null

  const tick = () => {
    if (current) return current
    current = (async () => {
      try {
        const { skipped, result } = await withAdvisoryLock(lockKey, run)
        if (!skipped && onResult) onResult(result)
        return { skipped, result }
      } catch (err) {
        logger.error(`Ошибка фоновой задачи «${name}»`, { error: err.message })
        return { skipped: false, result: null, error: err }
      } finally {
        current = null
      }
    })()
    return current
  }

  const start = (intervalMs) => {
    const timer = setInterval(tick, intervalMs)
    timer.unref()
    tick()
    return async () => {
      clearInterval(timer)
      if (current) await current
    }
  }

  return { tick, start, idle: () => current || Promise.resolve() }
}

module.exports = { createPeriodicJob }
