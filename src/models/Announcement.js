const { DataTypes, Model } = require('sequelize');
const { sequelize } = require('../db');
const { compact, ref } = require('./serialize');

// Объявление организатора (К3). Удаленное хранит только служебные поля: содержимое стерто
const KINDS = ['info', 'materials'];
const AUDIENCES = ['participants', 'participants_and_waiting'];
const LIMITS = { title: 120, body: 2000, links: 5, label: 100, url: 500, perDay: 5, active: 100, windowDays: 30 };

class Announcement extends Model {
    get isDeleted() {
        return Boolean(this.deletedAt);
    }

    // Видит ли объявление ожидающий из листа ожидания
    get forWaiting() {
        return this.audience === 'participants_and_waiting';
    }

    toJSON() {
        const v = this.get({ plain: false });
        if (v.deletedAt) return { id: String(this.id), deleted: true };
        return compact({
            id: String(this.id),
            event: ref(this, 'event', 'eventId'),
            kind: v.kind,
            audience: v.audience,
            title: v.title,
            body: v.body,
            links: (v.links || []).map((l) => ({ url: l.url, label: l.label, host: new URL(l.url).hostname })),
            createdAt: v.createdAt,
            editedAt: v.editedAt
        });
    }
}

Announcement.init({
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    eventId: { type: DataTypes.BIGINT, allowNull: false },
    authorId: { type: DataTypes.BIGINT, allowNull: false },
    kind: { type: DataTypes.TEXT, allowNull: false, validate: { isIn: [KINDS] } },
    audience: { type: DataTypes.TEXT, allowNull: false, validate: { isIn: [AUDIENCES] } },
    title: { type: DataTypes.STRING(LIMITS.title), allowNull: false },
    body: { type: DataTypes.STRING(LIMITS.body), allowNull: false },
    links: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
    editedAt: { type: DataTypes.DATE },
    deletedAt: { type: DataTypes.DATE },
    deletedBy: { type: DataTypes.BIGINT }
}, { sequelize, modelName: 'Announcement', tableName: 'announcements' });

Announcement.KINDS = KINDS;
Announcement.AUDIENCES = AUDIENCES;
Announcement.LIMITS = LIMITS;

module.exports = Announcement;
