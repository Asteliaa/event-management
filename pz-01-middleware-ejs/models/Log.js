const { DataTypes } = require('sequelize')
const { sequelize } = require('../config/db')

const Log = sequelize.define('Log', {
  method: { type: DataTypes.STRING(10), allowNull: false },
  url: { type: DataTypes.STRING(300), allowNull: false }
}, { updatedAt: false })

module.exports = Log
