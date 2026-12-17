const { DataTypes } = require('sequelize')
const { sequelize } = require('../config/db')

// createdAt заполняется автоматически и показывается у каждой записи
const Event = sequelize.define('Event', {
  title: { type: DataTypes.STRING(80), allowNull: false },
  type: { type: DataTypes.STRING(20), allowNull: false },
  city: { type: DataTypes.STRING(40), allowNull: false },
  description: { type: DataTypes.STRING(500), allowNull: false },
  capacity: { type: DataTypes.INTEGER, allowNull: false },
  price: { type: DataTypes.INTEGER, allowNull: false }
})

module.exports = Event
