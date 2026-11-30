// Сверка сообщений чата (MongoDB) с PostgreSQL: npm run chat:reconcile
// Удаляет сообщения мероприятий, которых нет в PostgreSQL, и обезличивает сообщения удаленных пользователей.
// Сервер делает то же автоматически (при подключении к MongoDB и по расписанию); вручную – например,
// после восстановления любой из баз из резервной копии. Повторный запуск безопасен
const { sequelize, connect, describeTarget } = require('../src/db');
const mongo = require('../src/db/mongo');
const chat = require('../src/services/chat.service');

(async () => {
    console.log(`PostgreSQL: ${describeTarget()}; MongoDB: ${mongo.describeTarget()}`);
    await connect();
    await mongo.connect();
    const { removed, anonymized } = await chat.reconcile();
    console.log(`Сверка завершена: удалено сообщений ${removed}, обезличено ${anonymized}`);
})()
    .catch((err) => {
        console.error('Ошибка сверки:', err.message);
        process.exitCode = 1;
    })
    .finally(() => Promise.allSettled([sequelize.close(), mongo.close()]));
