const { DataTypes, Model } = require('sequelize')
const { sequelize } = require('../db')

const KINDS = ['text', 'choice', 'checkbox']

class RegistrationQuestion extends Model {
  get isHidden () {
    return Boolean(this.hiddenAt)
  }

  get isLocked () {
    return Boolean(this.lockedAt)
  }

  optionLabel (optionId) {
    return (this.options || []).find((o) => o.id === optionId)?.label
  }

  toPublicJSON () {
    return {
      id: String(this.id),
      kind: this.kind,
      label: this.label,
      help: this.help || undefined,
      required: this.required,
      ...(this.kind === 'choice' && { options: this.options.map((o) => ({ id: o.id, label: o.label })) })
    }
  }

  toManagerJSON (answersCount = 0) {
    return {
      ...this.toPublicJSON(),
      position: this.position,
      locked: this.isLocked,
      hidden: this.isHidden,
      answersCount,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    }
  }

  toJSON () {
    return this.toPublicJSON()
  }
}

RegistrationQuestion.init({
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  eventId: { type: DataTypes.BIGINT, allowNull: false },
  position: { type: DataTypes.SMALLINT, allowNull: false, defaultValue: 0 },
  kind: { type: DataTypes.TEXT, allowNull: false, validate: { isIn: [KINDS] } },
  label: { type: DataTypes.STRING(200), allowNull: false },
  help: { type: DataTypes.STRING(300), allowNull: false, defaultValue: '' },
  required: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  options: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  lockedAt: { type: DataTypes.DATE },
  hiddenAt: { type: DataTypes.DATE }
}, { sequelize, modelName: 'RegistrationQuestion', tableName: 'registration_questions' })

RegistrationQuestion.KINDS = KINDS
RegistrationQuestion.MAX_ACTIVE = 10
RegistrationQuestion.MAX_TOTAL = 30
RegistrationQuestion.TEXT_MAX = 500

module.exports = RegistrationQuestion
