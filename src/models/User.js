const { DataTypes, Model } = require('sequelize')
const { sequelize } = require('../db')
const { compact } = require('./serialize')

const ROLES = ['user', 'organizer', 'admin']

const STATUSES = ['active', 'deactivated', 'deleted']
const DELETED_NAME = 'Удаленный пользователь'

class User extends Model {
  toJSON () {
    const { passwordHash: _hash, tokenVersion: _version, ...rest } = this.get({ plain: true })
    return compact(rest)
  }

  get canSignIn () {
    return !this.blocked && this.status === 'active'
  }
}

User.init({
  id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
  name: { type: DataTypes.STRING(80), allowNull: false, set (v) { this.setDataValue('name', typeof v === 'string' ? v.trim() : v) } },
  email: {
    type: DataTypes.STRING(254),
    unique: true,
    set (v) { this.setDataValue('email', typeof v === 'string' ? v.trim().toLowerCase() : v) }
  },
  passwordHash: { type: DataTypes.TEXT, allowNull: false },
  role: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'user', validate: { isIn: [ROLES] } },
  city: { type: DataTypes.STRING(80) },
  blocked: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  blockedAt: { type: DataTypes.DATE },
  status: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'active', validate: { isIn: [STATUSES] } },
  deactivatedAt: { type: DataTypes.DATE },
  deactivatedBy: { type: DataTypes.TEXT },
  deletedAt: { type: DataTypes.DATE },
  tokenVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  emailReminders: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, {
  sequelize,
  modelName: 'User',
  tableName: 'users',
  defaultScope: { attributes: { exclude: ['passwordHash'] } },
  scopes: { withPassword: { attributes: { include: ['passwordHash'] } } }
})

User.ROLES = ROLES
User.STATUSES = STATUSES
User.DELETED_NAME = DELETED_NAME

module.exports = User
