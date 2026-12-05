// Мероприятия для скриншотов и демонстрации: npm run seed:showcase
//
// Десять реалистичных мероприятий трех форматов (конференция, вебинар, встреча) в разных состояниях:
// открытая регистрация, почти нет мест, мест нет, регистрация закрыта, срок регистрации истек,
// идет сейчас, отменено, прошло (с материалами), черновик. Все данные вымышленные.
//
// Скрипт можно запускать сколько угодно раз: мероприятие ищется по названию у того же организатора,
// и существующее не изменяется. Новые создаются, уже созданные пропускаются, остальные данные не трогаются.
// Нужен организатор (organizer@demo.eventhub.local из npm run seed или любой пользователь с ролью organizer/admin).
// Участники регистраций – пользователи с ролью user (демо: anna@, ivan@, olga@); если их нет, регистраций не будет
const { Op } = require('sequelize');
const { connect } = require('../src/db');
const migrator = require('../src/db/migrator');
const { sequelize, User, Category, Event, Registration } = require('../src/models');
const mongo = require('../src/db/mongo');
const { slugify } = require('../src/services/category.service');
const registrationService = require('../src/services/registration.service');
const waitlistService = require('../src/services/waitlist.service');
const announcementService = require('../src/services/announcement.service');

const DEMO_DOMAIN = 'demo.eventhub.local';
const TZ = 'Europe/Minsk';

// Момент через days дней в hour:minute по Минску (UTC+3)
const at = (days, hour = 10, minute = 0) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + days);
    d.setUTCHours(hour - 3, minute, 0, 0);
    return d;
};
const plusHours = (date, h) => new Date(date.getTime() + h * 3600e3);

const CATEGORIES = {
    it: ['IT и разработка', '#6366f1', 'Программирование, архитектура, DevOps'],
    biz: ['Бизнес и стартапы', '#f59e0b', 'Предпринимательство, маркетинг, инвестиции'],
    design: ['Дизайн', '#ec4899', 'UX/UI, графический и продуктовый дизайн'],
    edu: ['Наука и образование', '#10b981', 'Лекции, исследования, методики обучения'],
    career: ['Карьера', '#0ea5e9', 'Собеседования, soft skills, профориентация']
};

// state – что сделать после создания: участники, лист ожидания, отмена, материалы
const showcaseEvents = () => {
    const nowStart = new Date(Date.now() - 40 * 60e3);
    const pastStart = at(-4, 18);
    return [
        {
            title: 'Frontend Conf Минск 2026', type: 'conference', category: 'it',
            startsAt: at(24, 10), endsAt: at(25, 18), capacity: 400,
            description: 'Два дня докладов о производительности веб-приложений, React и доступности интерфейсов. '
                + 'Восемь докладчиков из продуктовых компаний, круглый стол о найме и вечерняя afterparty для участников.',
            location: { city: 'Минск', venue: 'Prime Hall, пр. Победителей, 65' },
            tags: ['frontend', 'react', 'web-performance'],
            // третий демо-участник (olga@) не записан: на защите он регистрируется вживую (docs/defense.md)
            state: { participants: 2 }
        },
        {
            title: 'Вебинар: CI/CD для небольшой команды', type: 'webinar', category: 'it',
            startsAt: at(2, 19), endsAt: at(2, 20, 30), capacity: 300,
            description: 'Как за вечер настроить GitHub Actions: тесты, проверка зависимостей, поиск секретов и автодеплой '
                + 'после зеленого прогона. Покажем на живом репозитории и ответим на вопросы в чате.',
            location: { online: true, url: 'https://meet.example.com/cicd-webinar' },
            tags: ['ci-cd', 'github-actions', 'devops'],
            state: { participants: 2 }
        },
        {
            title: 'Завтрак основателей: первые продажи B2B', type: 'meeting', category: 'biz',
            startsAt: at(5, 9), endsAt: at(5, 11), capacity: 3,
            description: 'Камерная встреча за завтраком: три основателя рассказывают, как закрыли первые сделки с компаниями, '
                + 'и разбирают вопросы участников. Мест мало, чтобы каждый успел спросить.',
            location: { city: 'Минск', venue: 'Кофейня «Зерно», ул. Зыбицкая, 6' },
            tags: ['b2b', 'продажи', 'стартап'],
            // почти нет мест: 2 из 3
            state: { participants: 2 }
        },
        {
            title: 'Портфолио-ревью для начинающих дизайнеров', type: 'meeting', category: 'design',
            startsAt: at(8, 17), endsAt: at(8, 19), capacity: 2,
            description: 'Арт-директор студии разбирает портфолио участников: структура кейсов, подача процесса, '
                + 'что смотрят на собеседовании. Встреча на два места, при заполнении работает лист ожидания.',
            location: { city: 'Гродно', venue: 'Коворкинг «Станция», ул. Ожешко, 22' },
            tags: ['портфолио', 'ux', 'карьера'],
            // мест нет: двое записаны. Третий демо-участник (olga@) встает в лист ожидания вживую на защите;
            // лист ожидания с участником в очереди есть в npm run seed («Разбор резюме один на один»)
            state: { participants: 2 }
        },
        {
            title: 'Открытая лекция «Как устроены большие языковые модели»', type: 'webinar', category: 'edu',
            startsAt: at(11, 18), endsAt: at(11, 19, 30), capacity: 1000,
            description: 'Без формул и с примерами: токены, обучение, контекстное окно и почему модель иногда ошибается. '
                + 'Лекция для студентов и всех, кто использует нейросети в учебе и работе.',
            location: { online: true, url: 'https://meet.example.com/llm-lecture' },
            tags: ['ии', 'наука', 'лекция'],
            // регистрация закрыта организатором после первых записей
            state: { participants: 1, close: true }
        },
        {
            title: 'Хакатон «Город для людей»', type: 'conference', category: 'biz',
            startsAt: at(4, 10), endsAt: at(6, 18), registrationDeadline: at(-1, 23, 59), capacity: 150,
            description: '48 часов на прототип сервиса для городской среды: транспорт, доступность, экология. '
                + 'Команды до пяти человек, менторы и финальные питчи перед жюри.',
            location: { city: 'Брест', venue: 'Центр молодежного творчества, ул. Ленина, 1' },
            tags: ['хакатон', 'урбанистика', 'прототип'],
            // срок регистрации истек вчера, мероприятие еще впереди
            state: {}
        },
        {
            title: 'Практикум по SQL: оконные функции', type: 'webinar', category: 'it',
            startsAt: nowStart, endsAt: plusHours(nowStart, 2), capacity: 120,
            description: 'Решаем задачи на ROW_NUMBER, RANK и скользящие суммы на учебной базе PostgreSQL. '
                + 'Трансляция идет прямо сейчас, запись пришлем участникам.',
            location: { online: true, url: 'https://meet.example.com/sql-practice' },
            tags: ['sql', 'postgresql', 'практикум'],
            // идет сейчас: участники записаны до начала
            state: { participants: 3, direct: true }
        },
        {
            title: 'Встреча клуба продакт-менеджеров', type: 'meeting', category: 'career',
            startsAt: at(9, 19), endsAt: at(9, 21), capacity: 30,
            description: 'Обсуждение метрик удержания и разбор кейса участника клуба.',
            location: { city: 'Минск', venue: 'Библиотека, ул. Сурганова, 15, зал 3' },
            tags: ['продукт', 'метрики'],
            state: { cancel: 'Ведущий заболел. Встреча переносится, новую дату опубликуем отдельным мероприятием.' }
        },
        {
            title: 'Митап «Тестирование без боли»', type: 'meeting', category: 'it',
            startsAt: pastStart, endsAt: plusHours(pastStart, 3), capacity: 60,
            description: 'Три доклада о тестах, которые помогают, а не мешают: пирамида тестирования, контрактные тесты API '
                + 'и стабильные end-to-end тесты в CI.',
            location: { city: 'Минск', venue: 'IT-хаб, ул. Кальварийская, 21' },
            tags: ['тестирование', 'qa', 'ci'],
            // прошло: участники отмечены, опубликованы материалы
            state: { participants: 3, direct: true, attended: true, materials: true }
        },
        {
            title: 'Воркшоп по дизайн-системам', type: 'meeting', category: 'design',
            startsAt: at(30, 15), endsAt: at(30, 18), capacity: 20,
            description: 'Черновик: программа и место уточняются.',
            location: { city: 'Минск' },
            tags: ['дизайн-система', 'figma'],
            status: 'draft',
            state: {}
        }
    ];
};

const findCategory = async (key) => {
    const [name, color, description] = CATEGORIES[key];
    const [category] = await Category.findOrCreate({
        where: { slug: slugify(name) },
        defaults: { name, slug: slugify(name), color, description }
    });
    return category;
};

const findOrganizer = async () => {
    const demo = await User.findOne({ where: { email: `organizer@${DEMO_DOMAIN}` } });
    if (demo) return demo;
    const any = await User.findOne({ where: { role: { [Op.in]: ['organizer', 'admin'] } }, order: [['id', 'ASC']] });
    if (!any) throw new Error('Нет организатора: сначала выполните npm run seed');
    return any;
};

const findParticipants = async () => {
    const demo = await User.findAll({
        where: { role: 'user', email: [`anna@${DEMO_DOMAIN}`, `ivan@${DEMO_DOMAIN}`, `olga@${DEMO_DOMAIN}`] },
        order: [['id', 'ASC']]
    });
    if (demo.length) return demo;
    return User.findAll({ where: { role: 'user' }, order: [['id', 'ASC']], limit: 3 });
};

// Состояние после создания мероприятия
const applyState = async (event, data, { organizer, participants }) => {
    const { state } = data;
    const users = participants.slice(0, state.participants || 0);
    if (state.direct) {
        // мероприятие уже началось или прошло: сервис регистрации такую запись не примет, поэтому строки создаются
        // напрямую (как в npm run seed), а счетчик мест и фиксация формы выставляются так же, как при обычной записи
        await Registration.bulkCreate(users.map((u) => ({
            userId: u.id, eventId: event.id,
            ...(state.attended ? { attended: true, attendanceMarkedAt: event.startsAt } : {})
        })));
        if (users.length) await event.update({ seatsTaken: users.length, formLockedAt: new Date() });
    } else {
        for (const user of users) await registrationService.register(event.id, user);
    }
    const waiting = participants.slice(users.length, users.length + (state.waitlist || 0));
    for (const user of waiting) {
        const fresh = await Event.findByPk(event.id);
        await waitlistService.join(event.id, user, { autoPromote: true, formVersion: fresh.formVersion });
    }
    if (state.materials) {
        await announcementService.create(event.id, organizer, {
            kind: 'materials', title: 'Слайды и запись митапа',
            body: 'Спасибо, что пришли! Слайды всех трех докладов и запись трансляции – по ссылкам.',
            links: [
                { url: 'https://example.com/testing-meetup/slides', label: 'Слайды докладов' },
                { url: 'https://example.com/testing-meetup/recording', label: 'Запись трансляции' }
            ]
        });
    }
    if (state.close) await event.update({ registrationOpen: false });
    if (state.cancel) {
        await event.update({ status: 'cancelled', cancelledAt: new Date(), cancelReason: state.cancel });
    }
};

// Создает недостающие мероприятия витрины. Возвращает { created, skipped } – названия
async function seedShowcase({ log = console.log } = {}) {
    const organizer = await findOrganizer();
    const participants = await findParticipants();
    const result = { created: [], skipped: [] };
    for (const data of showcaseEvents()) {
        const exists = await Event.findOne({ where: { title: data.title, organizerId: organizer.id } });
        if (exists) {
            result.skipped.push(data.title);
            continue;
        }
        const category = await findCategory(data.category);
        const { state, location, category: _key, status = 'published', ...fields } = data;
        const event = await Event.create({
            ...fields,
            status: status === 'draft' ? 'draft' : 'published',
            publishedAt: status === 'draft' ? null : new Date(),
            timezone: TZ,
            categoryId: category.id,
            organizerId: organizer.id,
            ...Event.locationToColumns(location)
        });
        await applyState(event, data, { organizer, participants });
        result.created.push(data.title);
    }
    log(`Мероприятия для скриншотов: создано ${result.created.length}, уже были ${result.skipped.length}`);
    return result;
}

module.exports = { seedShowcase, showcaseEvents };

if (require.main === module) {
    (async () => {
        await connect();
        const pending = await migrator.pending();
        if (pending.length) throw new Error('Сначала примените миграции: npm run db:migrate');
        await seedShowcase();
    })()
        .catch((err) => {
            console.error('Ошибка заполнения:', err.message);
            process.exitCode = 1;
        })
        .finally(() => Promise.allSettled([sequelize.close(), mongo.close()]));
}
