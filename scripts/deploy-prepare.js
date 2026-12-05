// Подготовка базы при деплое: npm run deploy:prepare (Railway выполняет его как preDeployCommand – railway.json).
// 1) миграции PostgreSQL (выполняются один раз до запуска реплик, поэтому две реплики не применяют их одновременно);
// 2) только при SEED_ON_DEPLOY=true – демо-данные и мероприятия для скриншотов:
//    - npm run seed в режиме ifEmpty: если в базах уже есть данные, ничего не меняется;
//    - npm run seed:showcase: создаются только отсутствующие мероприятия витрины, существующие не изменяются.
// Ошибка любого шага завершает процесс с кодом 1, и Railway не переключает трафик на новую версию
const { sequelize, connect } = require('../src/db');
const migrator = require('../src/db/migrator');
const mongo = require('../src/db/mongo');
const { seed } = require('./seed');
const { seedShowcase } = require('./seed-showcase');

async function prepare({ env = process.env, log = console.log } = {}) {
    await connect();
    const done = await migrator.up();
    log(done.length ? `Миграции применены: ${done.map((m) => m.name).join(', ')}` : 'Новых миграций нет');
    if (env.SEED_ON_DEPLOY !== 'true') {
        log('SEED_ON_DEPLOY не равен true: демо-данные не загружаются');
        return { migrated: done.length, seeded: false };
    }
    const { skipped } = await seed({ ifEmpty: true });
    const showcase = await seedShowcase({ log });
    return { migrated: done.length, seeded: !skipped, showcase: showcase.created.length };
}

module.exports = { prepare };

if (require.main === module) {
    prepare()
        .catch((err) => {
            console.error('Ошибка подготовки к деплою:', err.message);
            process.exitCode = 1;
        })
        .finally(() => Promise.allSettled([sequelize.close(), mongo.close()]));
}
