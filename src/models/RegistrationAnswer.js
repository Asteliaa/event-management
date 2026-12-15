const { DataTypes, Model } = require('sequelize')
const { sequelize } = require('../db')

class RegistrationAnswer extends Model {
  get value () {
    if (this.textValue !== null && this.textValue !== undefined) return this.textValue
    if (this.optionId !== null && this.optionId !== undefined) return this.optionId
    return this.checked
  }
}

RegistrationAnswer.init({
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  registrationId: { type: DataTypes.BIGINT, allowNull: false },
  eventId: { type: DataTypes.BIGINT, allowNull: false },
  questionId: { type: DataTypes.BIGINT, allowNull: false },
  textValue: { type: DataTypes.STRING(500) },
  optionId: { type: DataTypes.STRING(16) },
  checked: { type: DataTypes.BOOLEAN }
}, { sequelize, modelName: 'RegistrationAnswer', tableName: 'registration_answers' })

module.exports = RegistrationAnswer
