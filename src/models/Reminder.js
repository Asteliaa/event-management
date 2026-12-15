const { DataTypes, Model } = require('sequelize')
const { sequelize } = require('../db')
const { compact, ref } = require('./serialize')

const STATUSES = ['pending', 'sent', 'cancelled', 'skipped']

class Reminder extends Model {
  toJSON () {
    const v = this.get({ plain: false })
    return compact({
      id: String(this.id),
      user: ref(this, 'user', 'userId'),
      registration: v.registrationId === null || v.registrationId === undefined ? undefined : String(v.registrationId),
      event: ref(this, 'event', 'eventId'),
      offsetMinutes: v.offsetMinutes,
      remindAt: v.remindAt,
      kind: v.kind,
      status: v.status,
      cancelReason: v.cancelReason,
      sentAt: v.sentAt,
      scheduleVersion: v.scheduleVersion,
      createdAt: v.createdAt,
      updatedAt: v.updatedAt
    })
  }
}

Reminder.init({
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  userId: { type: DataTypes.BIGINT, allowNull: false },
  eventId: { type: DataTypes.BIGINT, allowNull: false },
  registrationId: { type: DataTypes.BIGINT },
  offsetMinutes: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 0, max: 60 * 24 * 30 } },
  remindAt: { type: DataTypes.DATE, allowNull: false },
  kind: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'custom', validate: { isIn: [['auto', 'custom']] } },
  status: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'pending', validate: { isIn: [STATUSES] } },
  cancelReason: { type: DataTypes.TEXT },
  sentAt: { type: DataTypes.DATE },
  scheduleVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 }
}, { sequelize, modelName: 'Reminder', tableName: 'reminders' })

Reminder.STATUSES = STATUSES

module.exports = Reminder
