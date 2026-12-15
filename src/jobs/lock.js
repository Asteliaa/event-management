const { QueryTypes } = require('sequelize')
const { sequelize } = require('../db')

const LOCK_KEYS = {
  reminders: 7_310_001,
  emailOutbox: 7_310_002,
  chatReconcile: 7_310_003
}

const withAdvisoryLock = async (key, fn) => {
  const holder = await sequelize.transaction()
  try {
    const [{ locked }] = await sequelize.query('SELECT pg_try_advisory_lock(:key) AS locked', {
      replacements: { key }, type: QueryTypes.SELECT, transaction: holder
    })
    if (!locked) return { skipped: true, result: null }
    try {
      return { skipped: false, result: await fn() }
    } finally {
      await sequelize.query('SELECT pg_advisory_unlock(:key)', {
        replacements: { key }, type: QueryTypes.SELECT, transaction: holder
      })
    }
  } finally {
    await holder.commit().catch(() => {})
  }
}

module.exports = { LOCK_KEYS, withAdvisoryLock }
