const bcrypt = require('bcrypt')
const crypto = require('node:crypto')
const { Op, QueryTypes } = require('sequelize')
const { sequelize, User, Event } = require('../models')
const ApiError = require('../utils/ApiError')
const passwordReset = require('./password-reset.service')
const notify = require('../socket/notify')
const notificationService = require('./notification.service')
const waitlist = require('./waitlist-core')
const chat = require('./chat.service')

const lockUser = async (id, transaction) => {
  const user = await User.scope('withPassword').findByPk(id, { transaction, lock: transaction.LOCK.NO_KEY_UPDATE })
  if (!user || user.status === 'deleted') throw ApiError.notFound('Пользователь не найден')
  return user
}

const assertNotSelf = (id, currentUser, message) => {
  if (String(id) === String(currentUser.id)) throw ApiError.badRequest(message)
}

const assertPassword = async (user, password) => {
  if (!password || !await bcrypt.compare(password, user.passwordHash)) {
    throw ApiError.badRequest('Пароль указан неверно')
  }
}

const activeEventsCount = async (id, transaction) => {
  const [{ count }] = await sequelize.query(
        `SELECT count(*)::int AS count FROM events
         WHERE organizer_id = :id AND status = 'published' AND coalesce(ends_at, starts_at) > now()`,
        { replacements: { id }, type: QueryTypes.SELECT, transaction }
  )
  return count
}

const updateByAdmin = async (id, { role, blocked }, currentUser) => {
  assertNotSelf(id, currentUser, 'Нельзя изменить роль или заблокировать самого себя')
  const { user, unblocked } = await sequelize.transaction(async (transaction) => {
    const u = await lockUser(id, transaction)
    const changes = {}
    if (role !== undefined && role !== u.role) {
      if (role === 'user') {
        const count = await activeEventsCount(u.id, transaction)
        if (count > 0) {
          throw ApiError.conflict(
                        `У пользователя есть опубликованные незавершенные мероприятия (${count}): передайте их другому организатору или отмените`,
                        'ORGANIZER_HAS_ACTIVE_EVENTS'
          )
        }
      }
      changes.role = role
    }
    if (blocked !== undefined && blocked !== u.blocked) Object.assign(changes, { blocked, blockedAt: blocked ? new Date() : null })
    if (Object.keys(changes).length) {
      changes.tokenVersion = u.tokenVersion + 1
      await u.update(changes, { transaction })
    }
    return { user: u, unblocked: changes.blocked === false }
  })
  notify.disconnectUser(user.id)
  if (unblocked) await waitlist.promoteForUser(user.id)
  return User.findByPk(user.id)
}

const deactivate = async (user, by, transaction) => {
  if (user.status === 'deactivated') return
  await user.update({
    status: 'deactivated', deactivatedAt: new Date(), deactivatedBy: by, tokenVersion: user.tokenVersion + 1
  }, { transaction })
}

const deactivateSelf = async (userId, { password }) => {
  await sequelize.transaction(async (transaction) => {
    const user = await lockUser(userId, transaction)
    await assertPassword(user, password)
    await deactivate(user, 'user', transaction)
  })
  notify.disconnectUser(userId)
}

const deactivateByAdmin = async (id, currentUser) => {
  assertNotSelf(id, currentUser, 'Нельзя деактивировать самого себя')
  await sequelize.transaction(async (transaction) => deactivate(await lockUser(id, transaction), 'admin', transaction))
  notify.disconnectUser(id)
  return User.findByPk(id)
}

const reactivateByAdmin = async (id) => {
  const reactivated = await sequelize.transaction(async (transaction) => {
    const user = await lockUser(id, transaction)
    if (user.status !== 'deactivated') return false
    await user.update({ status: 'active', deactivatedAt: null, deactivatedBy: null }, { transaction })
    return true
  })
  if (reactivated) await waitlist.promoteForUser(id)
  return User.findByPk(id)
}

const anonymize = async (user, transaction) => {
  const id = user.id
  const count = await activeEventsCount(id, transaction)
  if (count > 0) {
    throw ApiError.conflict(
            `У пользователя есть будущие опубликованные мероприятия (${count}): передайте их другому организатору или отмените`,
            'ORGANIZER_HAS_FUTURE_EVENTS'
    )
  }
  await passwordReset.revokeAll(id, transaction)

  const touched = await sequelize.query(
        `SELECT event_id FROM registrations WHERE user_id = :id AND status = 'registered'
         UNION SELECT event_id FROM waitlist_entries WHERE user_id = :id AND status = 'waiting'`,
        { replacements: { id }, type: QueryTypes.SELECT, transaction }
  )
  await waitlist.lockEvents(touched.map((r) => r.event_id), transaction)
  await waitlist.close({ userId: id, reason: 'account_deleted' }, transaction)

  const future = await sequelize.query(
        `UPDATE registrations r SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'system', updated_at = now()
         FROM events e
         WHERE r.event_id = e.id AND r.user_id = :id AND r.status = 'registered'
           AND e.status = 'published' AND e.starts_at > now()
         RETURNING r.id, r.event_id`,
        { replacements: { id }, type: QueryTypes.SELECT, transaction }
  )
  if (future.length) {
    await sequelize.query(
            `UPDATE events e SET seats_taken = e.seats_taken - c.seats, updated_at = now()
             FROM (SELECT event_id, count(*)::int AS seats FROM jsonb_to_recordset(CAST(:rows AS jsonb)) AS x(id bigint, event_id bigint)
                   GROUP BY event_id) c
             WHERE e.id = c.event_id`,
            { replacements: { rows: JSON.stringify(future) }, transaction }
    )
  }
  const q = (sql) => sequelize.query(sql, { replacements: { id, name: User.DELETED_NAME }, transaction })
  await q('UPDATE registrations SET comment = \'\', updated_at = now() WHERE user_id = :id AND comment <> \'\'')
  await q('DELETE FROM registration_answers WHERE registration_id IN (SELECT id FROM registrations WHERE user_id = :id)')
  await q('DELETE FROM waitlist_answers WHERE entry_id IN (SELECT id FROM waitlist_entries WHERE user_id = :id)')
  await q(`UPDATE reminders SET status = 'cancelled', cancel_reason = 'account_deleted', updated_at = now()
             WHERE user_id = :id AND status = 'pending'`)
  await q('DELETE FROM notifications WHERE user_id = :id')
  await q('DELETE FROM favorites WHERE user_id = :id')
  const [removedDrafts] = await q(`DELETE FROM events e WHERE e.organizer_id = :id AND e.status = 'draft'
             AND NOT EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = e.id) RETURNING e.id`)
  await user.update({
    name: User.DELETED_NAME,
    email: null,
    city: null,
    passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 4),
    role: 'user',
    blocked: false,
    blockedAt: null,
    status: 'deleted',
    deletedAt: new Date(),
    deactivatedAt: null,
    deactivatedBy: null,
    tokenVersion: user.tokenVersion + 1
  }, { transaction })
  const eventIds = [...new Set(future.map((r) => String(r.event_id)))].sort((a, b) => Number(a) - Number(b))
  const notificationIds = []
  for (const eventId of eventIds) notificationIds.push(...(await waitlist.promote(eventId, transaction)).notificationIds)
  return { eventIds, notificationIds, removedDraftIds: removedDrafts.map((r) => String(r.id)) }
}

const finishDeletion = async (userId, { eventIds, notificationIds, removedDraftIds }) => {
  await notificationService.deliver(notificationIds)
  notify.disconnectUser(userId)
  await chat.afterAccountDeleted(userId)
  await chat.afterEventsDeleted(removedDraftIds)
  for (const eventId of eventIds) notify.revokeChat(userId, eventId, 'account_deleted')
}

const deleteSelf = async (userId, { password }) => {
  const eventIds = await sequelize.transaction(async (transaction) => {
    const user = await lockUser(userId, transaction)
    await assertPassword(user, password)
    return anonymize(user, transaction)
  })
  await finishDeletion(userId, eventIds)
}

const deleteByAdmin = async (id, currentUser) => {
  assertNotSelf(id, currentUser, 'Нельзя удалить самого себя')
  const result = await sequelize.transaction(async (transaction) => anonymize(await lockUser(id, transaction), transaction))
  await finishDeletion(id, result)
}

const futureEventsCount = (userId) => Event.count({
  where: { organizerId: userId, status: 'published', startsAt: { [Op.gt]: new Date() } }
})

module.exports = {
  updateByAdmin, deactivateSelf, deactivateByAdmin, reactivateByAdmin, deleteSelf, deleteByAdmin, futureEventsCount
}
