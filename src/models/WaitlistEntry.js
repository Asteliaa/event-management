const { DataTypes, Model } = require('sequelize');
const { sequelize } = require('../db');
const { compact, ref } = require('./serialize');

// Запись в листе ожидания (К2). Порядок очереди – по id. waiting – ждет места; promoted – получил место
// (registrationId); left – вышел сам; closed – очередь закрыта (closeReason)
const STATUSES = ['waiting', 'promoted', 'left', 'closed'];
const CLOSE_REASONS = ['deadline', 'started', 'event_cancelled', 'account_deleted'];

class WaitlistEntry extends Model {
    toJSON() {
        const v = this.get({ plain: false });
        return compact({
            id: String(this.id),
            event: ref(this, 'event', 'eventId'),
            user: ref(this, 'user', 'userId'),
            status: v.status,
            registration: v.registrationId === null || v.registrationId === undefined ? undefined : String(v.registrationId),
            closeReason: v.closeReason,
            consentAt: v.consentAt,
            joinedAt: v.createdAt,
            endedAt: v.endedAt
        });
    }
}

WaitlistEntry.init({
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    eventId: { type: DataTypes.BIGINT, allowNull: false },
    userId: { type: DataTypes.BIGINT, allowNull: false },
    status: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'waiting', validate: { isIn: [STATUSES] } },
    consentAt: { type: DataTypes.DATE, allowNull: false },
    formVersion: { type: DataTypes.INTEGER, allowNull: false },
    registrationId: { type: DataTypes.BIGINT },
    closeReason: { type: DataTypes.TEXT, validate: { isIn: [CLOSE_REASONS] } },
    endedAt: { type: DataTypes.DATE }
}, { sequelize, modelName: 'WaitlistEntry', tableName: 'waitlist_entries' });

WaitlistEntry.STATUSES = STATUSES;
WaitlistEntry.CLOSE_REASONS = CLOSE_REASONS;

module.exports = WaitlistEntry;
