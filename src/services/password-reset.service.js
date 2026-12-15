const crypto = require('node:crypto')
const bcrypt = require('bcrypt')
const { QueryTypes } = require('sequelize')
const { sequelize, User } = require('../models')
const config = require('../config')
const brand = require('../config/brand')
const ApiError = require('../utils/ApiError')
const mail = require('./mail.service')
const notify = require('../socket/notify')
const logger = require('../logger')

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex')

const canRecover = (user) => Boolean(user) && !user.blocked &&
    (user.status === 'active' || (user.status === 'deactivated' && user.deactivatedBy === 'user'))

const invalidToken = () => new ApiError(400, 'Ссылка для сброса пароля недействительна или устарела. Запросите новую', {
  code: 'INVALID_RESET_TOKEN'
})

const revokeAll = (userId, transaction) => sequelize.query(
    `UPDATE password_reset_tokens SET revoked_at = now()
     WHERE user_id = :userId AND used_at IS NULL AND revoked_at IS NULL`,
    { replacements: { userId }, transaction }
)

const resetMessage = (user, token) => ({
  to: user.email,
  subject: `${brand.name}: восстановление пароля`,
  text: [
        `Здравствуйте, ${user.name}!`,
        '',
        `Кто-то (возможно, вы) запросил сброс пароля для вашей учетной записи ${brand.name}.`,
        `Чтобы задать новый пароль, откройте ссылку в течение ${config.passwordReset.ttlMinutes} минут:`,
        `${config.appUrl}/reset-password#token=${token}`,
        '',
        'Ссылка одноразовая. Если вы не запрашивали сброс, просто проигнорируйте письмо – пароль не изменится.'
  ].join('\n')
})

const changedMessage = (user) => ({
  to: user.email,
  subject: `${brand.name}: пароль изменен`,
  text: [
        `Здравствуйте, ${user.name}!`,
        '',
        `Пароль вашей учетной записи ${brand.name} был изменен через восстановление доступа.`,
        'Все сеансы на других устройствах завершены.',
        '',
        'Если это были не вы, срочно восстановите доступ еще раз и обратитесь к администратору.'
  ].join('\n')
})

const requestReset = async ({ email }) => {
  const user = await User.findOne({ where: { email } })
  if (!canRecover(user)) return { delivery: null }
  return {
    delivery: issueAndSend(user).catch((err) => {
      logger.error('Токен восстановления не выдан', { reason: err.code || err.name })
    })
  }
}

const issueAndSend = async (user) => {
  const token = crypto.randomBytes(32).toString('base64url')
  await sequelize.transaction(async (transaction) => {
    await User.findByPk(user.id, { transaction, lock: transaction.LOCK.UPDATE, attributes: ['id'] })
    await revokeAll(user.id, transaction)
    await sequelize.query(
            `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
             VALUES (:userId, :hash, now() + make_interval(mins => :ttl))`,
            { replacements: { userId: user.id, hash: hashToken(token), ttl: config.passwordReset.ttlMinutes }, transaction }
    )
  })
  await mail.sendInBackground(resetMessage(user, token), 'восстановление пароля')
}

const resetPassword = async ({ token, password }) => {
  const passwordHash = await bcrypt.hash(password, config.bcryptRounds)
  const user = await sequelize.transaction(async (transaction) => {
    const rows = await sequelize.query(
            `UPDATE password_reset_tokens SET used_at = now()
             WHERE token_hash = :hash AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()
             RETURNING user_id`,
            { replacements: { hash: hashToken(token) }, type: QueryTypes.SELECT, transaction }
    )
    if (!rows.length) throw invalidToken()
    const u = await User.findByPk(rows[0].user_id, { transaction, lock: transaction.LOCK.UPDATE })
    if (!canRecover(u)) throw invalidToken()
    await u.update({ passwordHash, tokenVersion: u.tokenVersion + 1 }, { transaction })
    await revokeAll(u.id, transaction)
    return u
  })
  notify.disconnectUser(user.id)
  return { delivery: mail.sendInBackground(changedMessage(user), 'уведомление о смене пароля') }
}

module.exports = { requestReset, resetPassword, revokeAll, hashToken, canRecover }
