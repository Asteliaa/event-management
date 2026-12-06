// npm run deploy:prepare (scripts/deploy-prepare.js): миграции, seed только при SEED_ON_DEPLOY=true,
// повторный деплой не меняет данные; пароль администратора в production – только из SEED_ADMIN_PASSWORD
const bcrypt = require('bcrypt');
const { useTestDB, createUser } = require('./helpers');
const { User, Event, Registration } = require('../src/models');
const ChatMessage = require('../src/models/ChatMessage');
const { prepare } = require('../scripts/deploy-prepare');
const { adminPassword, demoPassword, DEMO_ADMIN_PASSWORD, DEMO_USER_PASSWORD } = require('../scripts/seed');

useTestDB();

const silent = () => {};
const quiet = (fn) => async () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
        await fn();
    } finally {
        spy.mockRestore();
    }
};

describe('deploy:prepare', () => {
    const saved = { ...process.env };
    afterEach(() => {
        process.env = { ...saved };
    });

    it('без SEED_ON_DEPLOY – только миграции, данные не загружаются', quiet(async () => {
        const result = await prepare({ env: {}, log: silent });
        expect(result).toEqual({ migrated: 0, seeded: false });
        expect(await User.count()).toBe(0);
    }));

    it('SEED_ON_DEPLOY=true на пустой базе – демо-данные и витрина; повторный деплой ничего не меняет', quiet(async () => {
        process.env.SEED_ADMIN_PASSWORD = 'deploy-test-password-1';
        const first = await prepare({ env: { SEED_ON_DEPLOY: 'true' }, log: silent });
        expect(first.seeded).toBe(true);
        expect(first.showcase).toBe(10);
        const counts = async () => [await User.count(), await Event.count(), await Registration.count(), await ChatMessage.countDocuments()];
        const before = await counts();
        expect(before[1]).toBeGreaterThan(10);

        const second = await prepare({ env: { SEED_ON_DEPLOY: 'true' }, log: silent });
        expect(second).toEqual({ migrated: 0, seeded: false, showcase: 0 });
        expect(await counts()).toEqual(before);

        // администратор получил пароль из переменной, демо-пароль не подходит
        const admin = await User.unscoped().findOne({ where: { role: 'admin' } });
        expect(await bcrypt.compare('deploy-test-password-1', admin.passwordHash)).toBe(true);
        expect(await bcrypt.compare(DEMO_ADMIN_PASSWORD, admin.passwordHash)).toBe(false);
    }));

    it('на базе с чужими данными seed ничего не удаляет', quiet(async () => {
        const user = await createUser({ email: 'real@example.com' });
        await prepare({ env: { SEED_ON_DEPLOY: 'true' }, log: silent }).catch(() => {});
        expect(await User.findByPk(user.id)).not.toBeNull();
        expect(await User.count({ where: { role: 'admin' } })).toBe(0);
    }));
});

describe('пароль администратора в seed', () => {
    it('вне production: из SEED_ADMIN_PASSWORD, без нее – демо-пароль', () => {
        expect(adminPassword({ NODE_ENV: 'development' })).toBe(DEMO_ADMIN_PASSWORD);
        expect(adminPassword({ SEED_ADMIN_PASSWORD: 'local-pass' })).toBe('local-pass');
    });

    it('production: без переменной, с паролем для разработки или коротким паролем – ошибка', () => {
        expect(() => adminPassword({ NODE_ENV: 'production' })).toThrow(/SEED_ADMIN_PASSWORD/);
        expect(() => adminPassword({ NODE_ENV: 'production', SEED_ADMIN_PASSWORD: DEMO_ADMIN_PASSWORD })).toThrow(/для разработки/);
        expect(() => adminPassword({ NODE_ENV: 'production', SEED_ADMIN_PASSWORD: 'short' })).toThrow(/12 символов/);
        expect(adminPassword({ NODE_ENV: 'production', SEED_ADMIN_PASSWORD: 'long-enough-password' })).toBe('long-enough-password');
    });
});

describe('пароль демо-учетных записей в seed', () => {
    it('вне production: из SEED_DEMO_PASSWORD, без нее – пароль для разработки', () => {
        expect(demoPassword({ NODE_ENV: 'development' })).toBe(DEMO_USER_PASSWORD);
        expect(demoPassword({ SEED_DEMO_PASSWORD: 'local-pass' })).toBe('local-pass');
    });

    it('production: без переменной, с паролем для разработки или коротким – понятная ошибка', () => {
        expect(() => demoPassword({ NODE_ENV: 'production' })).toThrow(/SEED_DEMO_PASSWORD/);
        expect(() => demoPassword({ NODE_ENV: 'production', SEED_DEMO_PASSWORD: DEMO_USER_PASSWORD })).toThrow(/для разработки/);
        expect(() => demoPassword({ NODE_ENV: 'production', SEED_DEMO_PASSWORD: 'short' })).toThrow(/12 символов/);
        expect(demoPassword({ NODE_ENV: 'production', SEED_DEMO_PASSWORD: 'long-enough-password' })).toBe('long-enough-password');
    });
});
