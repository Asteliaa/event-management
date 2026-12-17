require('dotenv').config()
const { Sequelize } = require('sequelize')

const url = process.env.DATABASE_URL || 'postgres://eventhub:change_me@127.0.0.1:5432/eventhub_pz1'

// Подключение создаётся лениво: сервер запускается и при недоступной базе,
// а сбой проявляется как страница 500 при первом обращении.
const sequelize = new Sequelize(url, { dialect: 'postgres', logging: false })

module.exports = { sequelize }
