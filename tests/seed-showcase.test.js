// Мероприятия для скриншотов (scripts/seed-showcase.js): разные форматы и состояния, повторный запуск ничего не портит
const { useTestDB, createOrganizer, createUser } = require('./helpers');
const { Event, Registration, WaitlistEntry, Announcement } = require('../src/models');
const { seedShowcase, showcaseEvents } = require('../scripts/seed-showcase');

useTestDB();

const silent = () => {};

describe('seed для скриншотов', () => {
    it('без организатора – понятная ошибка', async () => {
        await expect(seedShowcase({ log: silent })).rejects.toThrow(/npm run seed/);
    });

    it('создает 8–12 мероприятий трех форматов в разных состояниях', async () => {
        const organizer = await createOrganizer();
        for (let i = 0; i < 3; i += 1) await createUser();
        const { created } = await seedShowcase({ log: silent });
        expect(created.length).toBeGreaterThanOrEqual(8);
        expect(created.length).toBeLessThanOrEqual(12);

        const events = await Event.findAll({ where: { organizerId: organizer.id } });
        expect(new Set(events.map((e) => e.type))).toEqual(new Set(['conference', 'webinar', 'meeting']));
        const statuses = events.map((e) => e.status);
        expect(statuses).toEqual(expect.arrayContaining(['published', 'cancelled', 'draft']));
        const now = Date.now();
        expect(events.some((e) => e.startsAt && e.endsAt < now)).toBe(true);                          // прошло
        expect(events.some((e) => e.startsAt <= now && e.endsAt > now)).toBe(true);                   // идет сейчас
        expect(events.some((e) => e.capacity !== null && e.seatsTaken >= e.capacity)).toBe(true);     // мест нет
        expect(events.some((e) => !e.registrationOpen)).toBe(true);                                   // регистрация закрыта
        expect(events.some((e) => e.registrationDeadline && e.registrationDeadline < now)).toBe(true); // срок истек
        expect(events.some((e) => e.locationOnline)).toBe(true);
        expect(events.some((e) => !e.locationOnline && e.locationCity)).toBe(true);
        // третий участник (olga@ в демо-данных) не записан на открытую конференцию и полное мероприятие:
        // на защите он регистрируется и встает в лист ожидания вживую (docs/defense.md)
        const third = (await require('../src/models').User.findAll({ where: { role: 'user' }, order: [['id', 'ASC']] }))[2];
        const fullEvent = events.find((e) => e.title.startsWith('Портфолио-ревью'));
        const openEvent = events.find((e) => e.title.startsWith('Frontend Conf'));
        for (const e of [fullEvent, openEvent]) {
            expect(await Registration.count({ where: { eventId: e.id, userId: third.id } })).toBe(0);
        }
        expect(fullEvent.seatsTaken).toBe(fullEvent.capacity);
        expect(await Announcement.count({ where: { kind: 'materials' } })).toBe(1);

        // счетчик мест совпадает с числом активных регистраций
        for (const e of events) {
            const active = await Registration.count({ where: { eventId: e.id, status: ['registered', 'attended'] } });
            expect(e.seatsTaken).toBe(active);
        }
    });

    it('повторный запуск ничего не создает и не меняет', async () => {
        await createOrganizer();
        for (let i = 0; i < 3; i += 1) await createUser();
        await seedShowcase({ log: silent });
        const snapshot = async () => ({
            events: (await Event.findAll({ order: [['id', 'ASC']] })).map((e) => [e.id, e.title, e.status, e.seatsTaken, e.updatedAt.getTime()]),
            registrations: await Registration.count(),
            waiting: await WaitlistEntry.count(),
            announcements: await Announcement.count()
        });
        const before = await snapshot();
        const second = await seedShowcase({ log: silent });
        expect(second.created).toEqual([]);
        expect(second.skipped).toHaveLength(showcaseEvents().length);
        expect(await snapshot()).toEqual(before);
    });

    it('без участников мероприятия создаются без регистраций', async () => {
        await createOrganizer();
        const { created } = await seedShowcase({ log: silent });
        expect(created).toHaveLength(showcaseEvents().length);
        expect(await Registration.count()).toBe(0);
    });
});
