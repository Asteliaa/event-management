const { DataTypes, Model } = require('sequelize');
const { sequelize } = require('../db');

// Ответ участника на вопрос формы (К1). Ровно одно значение (CHECK в БД): textValue – для text,
// optionId – для choice, checked – для checkbox (false – полноценное значение «не отмечено»).
// eventId дублируется намеренно: составные внешние ключи гарантируют, что вопрос и регистрация
// относятся к одному мероприятию
class RegistrationAnswer extends Model {
    // значение в API: строка, id варианта или true/false
    get value() {
        if (this.textValue !== null && this.textValue !== undefined) return this.textValue;
        if (this.optionId !== null && this.optionId !== undefined) return this.optionId;
        return this.checked;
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
}, { sequelize, modelName: 'RegistrationAnswer', tableName: 'registration_answers' });

module.exports = RegistrationAnswer;
