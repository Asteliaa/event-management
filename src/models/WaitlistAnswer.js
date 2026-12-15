const { DataTypes, Model } = require('sequelize')
const { sequelize } = require('../db')
const RegistrationAnswer = require('./RegistrationAnswer')

class WaitlistAnswer extends Model {
  get value () {
    return Object.getOwnPropertyDescriptor(RegistrationAnswer.prototype, 'value').get.call(this)
  }
}

WaitlistAnswer.init({
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  entryId: { type: DataTypes.BIGINT, allowNull: false },
  eventId: { type: DataTypes.BIGINT, allowNull: false },
  questionId: { type: DataTypes.BIGINT, allowNull: false },
  textValue: { type: DataTypes.STRING(500) },
  optionId: { type: DataTypes.STRING(16) },
  checked: { type: DataTypes.BOOLEAN }
}, { sequelize, modelName: 'WaitlistAnswer', tableName: 'waitlist_answers' })

module.exports = WaitlistAnswer
