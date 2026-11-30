// Перед прогоном тестов: отдельная тестовая база PostgreSQL пересоздается с нуля и получает схему из миграций,
// отдельная тестовая база MongoDB (сообщения чата) удаляется.
// Защита от запуска на рабочей или учебной базе: имена обеих баз обязаны оканчиваться на _test
module.exports = async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) {
        throw new Error('Не задан TEST_DATABASE_URL (например, postgres://user:pass@localhost:5432/eventhub_test)');
    }
    const dbName = new URL(url).pathname.slice(1);
    if (!/_test$/.test(dbName)) {
        throw new Error(`Тесты очищают базу, поэтому имя базы должно оканчиваться на _test (сейчас: ${dbName})`);
    }
    const mongoUrl = process.env.TEST_MONGO_URI;
    if (!mongoUrl) {
        throw new Error('Не задан TEST_MONGO_URI (например, mongodb://localhost:27017/eventhub_chat_test)');
    }
    const mongoName = new URL(mongoUrl).pathname.slice(1);
    if (!/_test$/.test(mongoName)) {
        throw new Error(`Тесты очищают базу MongoDB, поэтому ее имя должно оканчиваться на _test (сейчас: ${mongoName})`);
    }
    const mongoose = require('mongoose');
    await mongoose.connect(mongoUrl, { serverSelectionTimeoutMS: 5000 });
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();

    process.env.DATABASE_URL = url;
    const { sequelize } = require('../src/db');
    const migrator = require('../src/db/migrator');
    await sequelize.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await migrator.up();
    await sequelize.close();
};
