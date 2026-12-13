// Демонстрационные данные MeetGrid: npm run seed
//
// Все записи вымышленные и помечены как демо: учетные записи в домене demo.meetgrid.local,
// в описаниях категорий – пометка «Демо». Реальные персональные данные не используются.
//
// Безопасность: скрипт заполняет только пустые базы. Чтобы пересоздать демо-данные там,
// где уже есть записи, нужен явный флаг: npm run seed -- --reset (все таблицы PostgreSQL и коллекция
// chat_messages в MongoDB будут очищены). При деплое (scripts/deploy-prepare.js) seed вызывается в режиме ifEmpty:
// если данные уже есть, он ничего не меняет и завершается без ошибки.
// Пароль администратора – SEED_ADMIN_PASSWORD, пароль организатора и участников – SEED_DEMO_PASSWORD. В production
// (NODE_ENV=production) обе переменные обязательны, не короче 12 символов и не совпадают с паролями для разработки:
// на публичном сайте вход с паролем из репозитория не должен работать.
// Нужны обе базы: DATABASE_URL (PostgreSQL) и MONGO_URI (MongoDB, сообщения чата). Если MongoDB недоступна,
// скрипт останавливается до изменения PostgreSQL: иначе после --reset (id мероприятий начинаются заново)
// в MongoDB остались бы сообщения прежних мероприятий.
const bcrypt = require('bcrypt')
const { QueryTypes } = require('sequelize')
const config = require('../src/config')
const { connect, describeTarget } = require('../src/db')
const migrator = require('../src/db/migrator')
const { sequelize, User, Category, Event, Registration, Reminder, Favorite, RegistrationQuestion, WaitlistEntry, Announcement } = require('../src/models')
const mongo = require('../src/db/mongo')
const ChatMessage = require('../src/models/ChatMessage')
const { ROWS: CATALOG_ROWS } = require('./seed-events')
const { slugify } = require('../src/services/category.service')
const reminderService = require('../src/services/reminder.service')
const registrationService = require('../src/services/registration.service')
const waitlistService = require('../src/services/waitlist.service')
const announcementService = require('../src/services/announcement.service')

const DEMO_DOMAIN = 'demo.meetgrid.local'
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || `admin@${DEMO_DOMAIN}`
// Пароли для локальной разработки и тестов: используются только при NODE_ENV не production и без переменных.
// В production оба пароля берутся только из переменных окружения
const DEMO_ADMIN_PASSWORD = 'admin12345'
const DEMO_USER_PASSWORD = 'user12345'
const MIN_PASSWORD_LENGTH = 12

// Пароль из переменной: вне production без нее – запасной пароль для разработки, в production – обязательна
const seedPassword = (env, name, fallback) => {
  const password = env[name]
  if (env.NODE_ENV === 'production') {
    if (!password) throw new Error(`В production задайте ${name}: пароль демо-учетных записей берется только из переменной окружения`)
    if (password === fallback) throw new Error(`${name} совпадает с паролем для разработки: задайте другой`)
    if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`${name} короче ${MIN_PASSWORD_LENGTH} символов`)
  }
  return password || fallback
}

// Пароль администратора: SEED_ADMIN_PASSWORD
const adminPassword = (env = process.env) => seedPassword(env, 'SEED_ADMIN_PASSWORD', DEMO_ADMIN_PASSWORD)
// Пароль организатора и участников: SEED_DEMO_PASSWORD
const demoPassword = (env = process.env) => seedPassword(env, 'SEED_DEMO_PASSWORD', DEMO_USER_PASSWORD)
const TABLES = ['announcements', 'waitlist_answers', 'waitlist_entries', 'registration_answers', 'registration_questions', 'notifications', 'favorites', 'reminders', 'registrations', 'events', 'categories', 'users']

// Дата относительно текущей: через days дней в hour:00 по UTC+3.
// Это только способ получить правдоподобное время для демо; в БД хранится момент времени (timestamptz)
const at = (days, hour = 10) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + days)
  d.setUTCHours(hour - 3, 0, 0, 0)
  return d
}
const plusHours = (date, h) => new Date(date.getTime() + h * 3600e3)

// true – базы пусты (или очищены флагом --reset); false – данные есть, а режим ifEmpty: seed пропускается
async function ensureEmptyOrReset ({ ifEmpty = false } = {}) {
  const reset = !ifEmpty && process.argv.includes('--reset')
  const [{ total }] = await sequelize.query(
    'SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM events) + (SELECT count(*) FROM categories) AS total',
    { type: QueryTypes.SELECT }
  )
  const messages = await ChatMessage.estimatedDocumentCount()
  if ((Number(total) > 0 || messages > 0) && !reset) {
    if (ifEmpty) return false
    throw new Error('В базах уже есть данные. Демо-данные загружаются только в пустые базы; ' +
            'для полной очистки и перезаполнения запустите: npm run seed -- --reset')
  }
  if (reset) {
    // сначала MongoDB: если она откажет, PostgreSQL останется нетронутой
    if (messages > 0) {
      console.log('Флаг --reset: сообщения чата в MongoDB удаляются')
      await ChatMessage.deleteMany({})
    }
    if (Number(total) > 0) {
      console.log('Флаг --reset: таблицы PostgreSQL очищаются')
      await sequelize.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`)
    }
  }
  return true
}

// ifEmpty: true – режим деплоя (данные есть – ничего не менять). Возвращает { skipped }
async function seed ({ ifEmpty = false } = {}) {
  // пароль проверяется до подключения к базам: в production без надежного пароля seed не начинается
  const password = adminPassword()
  const userPassword = demoPassword()
  console.log(`PostgreSQL: ${describeTarget()}; MongoDB: ${mongo.describeTarget()}`)
  await connect()
  await mongo.connect()
  const pending = await migrator.pending()
  if (pending.length) throw new Error('Сначала примените миграции: npm run db:migrate')
  if (!(await ensureEmptyOrReset({ ifEmpty }))) {
    console.log('Демо-данные не загружаются: в базах уже есть данные')
    return { skipped: true }
  }

  const hash = (p) => bcrypt.hash(p, config.bcryptRounds)
  const admin = await User.create({ name: 'Администратор', email: ADMIN_EMAIL, passwordHash: await hash(password), role: 'admin', city: 'Минск' })
  const [organizer, anna, ivan, olga] = await User.bulkCreate([
    { name: 'Мария Организатор', email: `organizer@${DEMO_DOMAIN}`, passwordHash: await hash(userPassword), role: 'organizer', city: 'Минск' },
    { name: 'Анна Петрова', email: `anna@${DEMO_DOMAIN}`, passwordHash: await hash(userPassword), city: 'Минск' },
    { name: 'Иван Сидоров', email: `ivan@${DEMO_DOMAIN}`, passwordHash: await hash(userPassword), city: 'Гродно' },
    { name: 'Ольга Ковалёва', email: `olga@${DEMO_DOMAIN}`, passwordHash: await hash(userPassword), city: 'Брест' }
  ], { returning: true })

  const categoryData = [
    ['IT и разработка', '#7C3AED', 'Программирование, архитектура, DevOps'],
    ['Бизнес и стартапы', '#BE185D', 'Предпринимательство, маркетинг, инвестиции'],
    ['Дизайн', '#C026D3', 'UX/UI, графический и продуктовый дизайн'],
    ['Наука и образование', '#64748B', 'Лекции, исследования, методики обучения'],
    ['Карьера', '#881337', 'Собеседования, soft skills, профориентация']
  ]
  const [it, biz, design, edu, career] = await Category.bulkCreate(categoryData.map(([name, color, description]) =>
    ({ name, slug: slugify(name), color, description: `Демо. ${description}` })), { returning: true })

  const eventData = [
    {
      title: 'Конференция разработчиков DevDay 2026',
      type: 'conference',
      category: it,
      startsAt: at(12, 10),
      endsAt: at(12, 18),
      capacity: 300,
      description: 'Главная IT-конференция года: доклады о backend-разработке, облачных технологиях и искусственном интеллекте. Три параллельных потока, нетворкинг и выставка компаний.',
      location: { city: 'Минск', venue: 'Конгресс-холл, пр. Победителей, 20' },
      tags: ['backend', 'cloud', 'ai']
    },
    {
      title: 'Вебинар: React 19 и серверные компоненты',
      type: 'webinar',
      category: it,
      startsAt: at(3, 19),
      endsAt: at(3, 21),
      capacity: 500,
      description: 'Разбираем новые возможности React 19: Actions, useOptimistic, серверные компоненты. Живое программирование и ответы на вопросы.',
      location: { online: true, url: 'https://meet.example.com/react19' },
      tags: ['react', 'frontend', 'javascript']
    },
    {
      title: 'PostgreSQL на практике: схема данных и индексы',
      type: 'webinar',
      category: it,
      startsAt: at(1, 18),
      endsAt: at(1, 20),
      capacity: 200,
      description: 'Как проектировать таблицы и связи, где нужны ограничения и транзакции и как ускорить запросы индексами.',
      location: { online: true, url: 'https://meet.example.com/postgres' },
      tags: ['postgresql', 'sql', 'backend']
    },
    {
      title: 'Startup Weekend Минск',
      type: 'conference',
      category: biz,
      startsAt: at(20, 9),
      endsAt: at(22, 18),
      capacity: 120,
      description: '54 часа, чтобы превратить идею в прототип. Команды, менторы, питчи перед инвесторами и призы.',
      location: { city: 'Минск', venue: 'Технопарк, ул. Купревича, 1' },
      tags: ['стартап', 'питч', 'инвестиции']
    },
    {
      title: 'Встреча предпринимателей: маркетинг без бюджета',
      type: 'meeting',
      category: biz,
      startsAt: at(6, 18),
      endsAt: at(6, 20),
      capacity: 25,
      description: 'Камерная встреча в формате круглого стола. Делимся кейсами продвижения малого бизнеса.',
      location: { city: 'Гродно', venue: 'Коворкинг «Точка», ул. Советская, 12' },
      tags: ['маркетинг', 'малый бизнес']
    },
    {
      title: 'UX-конференция «Интерфейсы будущего»',
      type: 'conference',
      category: design,
      startsAt: at(28, 10),
      endsAt: at(28, 17),
      capacity: 150,
      description: 'Дизайн-системы, исследования пользователей, доступность и прототипирование в Figma.',
      location: { city: 'Минск', venue: 'Арт-пространство «Ок16»' },
      tags: ['ux', 'ui', 'figma']
    },
    {
      title: 'Воркшоп по Figma для начинающих',
      type: 'meeting',
      category: design,
      startsAt: at(9, 15),
      endsAt: at(9, 18),
      capacity: 12,
      description: 'Практическое занятие: от вайрфрейма до кликабельного прототипа. Ноутбук обязателен.',
      location: { city: 'Брест', venue: 'Библиотека им. Пушкина, зал 2' },
      tags: ['figma', 'прототипирование']
    },
    {
      title: 'Открытая лекция: как работает интернет',
      type: 'webinar',
      category: edu,
      startsAt: at(4, 17),
      endsAt: at(4, 18),
      capacity: 1000,
      description: 'Протоколы TCP/IP, DNS, HTTP и HTTPS простыми словами. Для школьников и студентов.',
      location: { online: true, url: 'https://meet.example.com/networks' },
      tags: ['сети', 'http', 'образование']
    },
    {
      title: 'Научный семинар по машинному обучению',
      type: 'meeting',
      category: edu,
      startsAt: at(15, 16),
      endsAt: at(15, 18),
      capacity: 40,
      description: 'Доклады аспирантов о применении нейросетей в обработке сигналов.',
      location: { city: 'Минск', venue: 'Университет, корпус 5, ауд. 401' },
      tags: ['ml', 'наука']
    },
    {
      title: 'Карьерный день: как пройти собеседование в IT',
      type: 'webinar',
      category: career,
      startsAt: at(7, 19),
      endsAt: at(7, 20),
      capacity: 300,
      description: 'HR и тимлиды рассказывают, что спрашивают на собеседованиях и как составить резюме.',
      location: { online: true, url: 'https://meet.example.com/career' },
      tags: ['карьера', 'собеседование']
    },
    {
      title: 'Ярмарка вакансий для студентов',
      type: 'conference',
      category: career,
      startsAt: at(35, 11),
      endsAt: at(35, 16),
      description: 'Более 40 компаний, стажировки и первые вакансии. Вход свободный.',
      location: { city: 'Минск', venue: 'Футбольный манеж' },
      tags: ['карьера', 'стажировка']
    },
    {
      title: 'Митап JavaScript-разработчиков (прошедший)',
      type: 'meeting',
      category: it,
      startsAt: at(-10, 18),
      endsAt: plusHours(at(-10, 18), 3),
      capacity: 60,
      description: 'Доклады о Node.js, тестировании и производительности фронтенда.',
      location: { city: 'Минск', venue: 'IT-хаб, ул. Примерная, 1' },
      tags: ['javascript', 'node.js']
    }
  ]
  const events = await Event.bulkCreate(eventData.map(({ category, location, ...e }) => ({
    // демо-данные по Минску; пояс хранится у каждого мероприятия и в коде не зашит
    ...e,
    status: 'published',
    publishedAt: new Date(),
    timezone: 'Europe/Minsk',
    categoryId: category.id,
    organizerId: admin.id,
    ...Event.locationToColumns(location)
  })), { returning: true })
  // часть мероприятий принадлежит демо-организатору (облегченная роль: управляет только своими)
  await Event.update({ organizerId: organizer.id }, { where: { id: events.filter((_, i) => i % 2 === 0).map((e) => e.id) } })

  // Регистрации (одна регистрация – одно место), счетчик мест и автоматические напоминания – в одной транзакции
  const registrations = [
    [anna, events[0]], [anna, events[1]], [anna, events[2]], [anna, events[6]],
    [ivan, events[0]], [ivan, events[3]], [ivan, events[4]],
    [olga, events[1]], [olga, events[5]], [olga, events[6]], [olga, events[9]]
  ]
  await sequelize.transaction(async (transaction) => {
    // история: Иван записывался на events[2], отменил участие, а затем записался снова (новая регистрация)
    await Registration.create({
      userId: ivan.id, eventId: events[2].id, status: 'cancelled', cancelledAt: new Date(), cancelledBy: 'user'
    }, { transaction })
    registrations.push([ivan, events[2]])
    for (const [user, event] of registrations) {
      const registration = await Registration.create({ userId: user.id, eventId: event.id }, { transaction })
      await reminderService.createAuto(registration, event, transaction)
    }
    // посещенное прошедшее мероприятие
    await Registration.create({ userId: anna.id, eventId: events[11].id, attended: true, attendanceMarkedAt: events[11].startsAt }, { transaction })
    // счетчик мест = сумма билетов активных регистраций
    await sequelize.query(
            `UPDATE events e SET seats_taken = r.seats
             FROM (SELECT event_id, count(*)::int AS seats FROM registrations
                   WHERE status <> 'cancelled' GROUP BY event_id) r
             WHERE e.id = r.event_id`,
            { transaction }
    )
    // регистрации созданы напрямую, поэтому форма фиксируется так же, как при обычной записи:
    // с первой регистрации мероприятия (после этого новые вопросы только необязательные и сразу зафиксированы)
    await sequelize.query(
            `UPDATE events e SET form_locked_at = r.first
             FROM (SELECT event_id, min(created_at) AS first FROM registrations GROUP BY event_id) r
             WHERE e.id = r.event_id AND e.form_locked_at IS NULL`,
            { transaction }
    )
  })

  // Пример вопросов регистрационной формы (К1): три вида вопросов задаются до первой регистрации,
  // затем участница записывается обычным путем – с ответами, проверкой формы и фиксацией вопросов
  const withForm = await Event.create({
    title: 'Семинар: как подготовить научный доклад',
    type: 'meeting',
    status: 'published',
    publishedAt: new Date(),
    timezone: 'Europe/Minsk',
    startsAt: at(18, 15),
    endsAt: at(18, 17),
    capacity: 30,
    description: 'Демо. Практический семинар: структура доклада, слайды, ответы на вопросы. Перед записью организатор задает три вопроса.',
    categoryId: edu.id,
    organizerId: organizer.id,
    ...Event.locationToColumns({ city: 'Минск', venue: 'Библиотека, зал 2' }),
    tags: ['наука', 'доклад']
  })
  const [qText, qChoice, qCheck] = await RegistrationQuestion.bulkCreate([
    { eventId: withForm.id, position: 0, kind: 'text', label: 'Тема вашего доклада', help: 'Если доклада пока нет, оставьте пустым', required: false },
    {
      eventId: withForm.id,
      position: 1,
      kind: 'choice',
      label: 'Опыт выступлений',
      required: true,
      options: [{ id: 'onone', label: 'Еще не выступал(а)' }, { id: 'ofew', label: '1–3 раза' }, { id: 'omany', label: 'Больше 3 раз' }]
    },
    { eventId: withForm.id, position: 2, kind: 'checkbox', label: 'Принесу ноутбук для практической части', required: true }
  ], { returning: true })
  // каждый вопрос – отдельное изменение набора, как при добавлении через интерфейс
  await withForm.update({ formVersion: 4 })
  await registrationService.register(withForm.id, anna, {
    formVersion: 4,
    answers: [
      { question: String(qText.id), value: 'Нейросети в обработке сигналов' },
      { question: String(qChoice.id), value: 'ofew' },
      { question: String(qCheck.id), value: true }
    ]
  })

  // Пример листа ожидания (К2): маленькая встреча заполнена, Ольга ждет в очереди с согласием
  // на автоматическую запись. Если Анна или Иван отменят регистрацию, место сразу получит Ольга
  const full = await Event.create({
    title: 'Разбор резюме один на один',
    type: 'meeting',
    status: 'published',
    publishedAt: new Date(),
    timezone: 'Europe/Minsk',
    startsAt: at(10, 18),
    endsAt: at(10, 20),
    capacity: 2,
    description: 'Демо. Встреча на два места: при заполнении можно встать в лист ожидания.',
    categoryId: career.id,
    organizerId: organizer.id,
    ...Event.locationToColumns({ city: 'Минск', venue: 'Коворкинг, переговорная 1' }),
    tags: ['карьера']
  })
  await registrationService.register(full.id, anna)
  await registrationService.register(full.id, ivan)
  await waitlistService.join(full.id, olga, { autoPromote: true, formVersion: full.formVersion })

  // Примеры объявлений (К3): на встрече – для участников и листа ожидания (Ольга видит) и только для участников;
  // на прошедшем митапе – материалы со ссылками (публикация открыта 30 дней после окончания).
  // Адреса – на зарезервированном для примеров домене example.com
  await announcementService.create(full.id, organizer, {
    kind: 'info',
    audience: 'participants_and_waiting',
    title: 'Возьмите резюме в печатном виде',
    body: 'Разбираем по одному резюме на участника.\nЕсли место освободится, очередь получит его автоматически.'
  })
  await announcementService.create(full.id, organizer, {
    kind: 'info',
    audience: 'participants',
    title: 'Переговорная 1, второй этаж',
    body: 'Вход через главный холл, на ресепшене назовите фамилию.'
  })
  await announcementService.create(events[11].id, admin, {
    kind: 'materials',
    title: 'Слайды и запись митапа',
    body: 'Спасибо, что пришли! Материалы докладов – по ссылкам.',
    links: [
      { url: 'https://example.com/meetup/slides', label: 'Слайды докладов' },
      { url: 'https://example.com/meetup/recording', label: 'Запись трансляции' }
    ]
  })

  // черновик организатора: еще без даты и места (черновик может быть неполным), в каталоге не виден
  await Event.create({
    title: 'Черновик: воркшоп по доступности интерфейсов',
    type: 'meeting',
    timezone: 'Europe/Minsk',
    description: 'Демо. Черновик, который организатор еще заполняет.',
    categoryId: design.id,
    organizerId: organizer.id
  })

  // Сценарий защиты «чек-ин по QR» (приложение Б): мероприятие идет сегодня в любой день прогона.
  // Начало – полчаса назад, но не раньше полуночи по Минску (UTC+3), окончание – через 4 часа:
  // окно отметки («за 2 часа до начала и до окончания») открыто сразу после seed.
  // Билеты: участник – Профиль → «Мой билет», сканер – организатор → «Мои мероприятия» → значок сканера
  const minskMidnight = new Date(Math.floor((Date.now() + 3 * 3600e3) / 864e5) * 864e5 - 3 * 3600e3)
  const todayStart = new Date(Math.max(Date.now() - 30 * 60e3, minskMidnight.getTime()))
  const today = await Event.create({
    title: 'День открытых дверей MeetGrid (сегодня)',
    type: 'meeting',
    status: 'published',
    publishedAt: new Date(),
    timezone: 'Europe/Minsk',
    startsAt: todayStart,
    endsAt: new Date(Date.now() + 4 * 3600e3),
    capacity: 50,
    description: 'Демо. Мероприятие идет сегодня: на нем показывается вход по QR-билетам, живой счетчик пришедших и чат.',
    categoryId: it.id,
    organizerId: organizer.id,
    ...Event.locationToColumns({ city: 'Минск', venue: 'Кальварийская ул., 1, холл' }),
    tags: ['демо', 'чек-ин']
  })
  await Registration.bulkCreate([anna, ivan, olga].map((u) => ({ userId: u.id, eventId: today.id })))
  await today.update({ seatsTaken: 3, formLockedAt: new Date() })

  // Каталог из 84 будущих мероприятий (scripts/seed-events.js): все пять категорий, три формата, разные города
  // и вместимость, будни вечером и выходные. Организатор чередуется (администратор / демо-организатор).
  // Участники – демо-учетные записи participant01…participant40@ и anna@, ivan@, olga@; места заняты настоящими
  // регистрациями, поэтому у части мероприятий почти не осталось мест, а у трех нет совсем (лист ожидания)
  const categoryByKey = { it, biz, design, edu, career }
  const participantHash = await hash(userPassword)
  const participants = await User.bulkCreate(Array.from({ length: 40 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0')
    return { name: `Участник ${n}`, email: `participant${n}@${DEMO_DOMAIN}`, passwordHash: participantHash, city: ['Минск', 'Гродно', 'Брест', 'Гомель', 'Витебск', 'Могилёв'][i % 6] }
  }), { returning: true })
  const pool = [anna, ivan, olga, ...participants]
  const minskWeekday = (date) => new Date(date.getTime() + 3 * 3600e3).getUTCDay()
  const catalog = await Event.bulkCreate(CATALOG_ROWS.map(([kind, cat, title, when, hour, hours, capacity, place, , tags, description], i) => {
    // день: 2…90 от дня запуска, сдвинутый до ближайшего будня или выходного
    let day = 2 + Math.floor(i * 1.05)
    const wanted = (d) => (when === 'we' ? [0, 6].includes(minskWeekday(at(d, hour))) : ![0, 6].includes(minskWeekday(at(d, hour))))
    while (!wanted(day)) day++
    const online = place === 'o' || place.startsWith('h:')
    const [city, venue] = place === 'o' ? [] : place.replace('h:', '').split('|')
    return {
      title,
      type: { c: 'conference', w: 'webinar', m: 'meeting' }[kind],
      status: 'published',
      publishedAt: new Date(),
      timezone: 'Europe/Minsk',
      startsAt: at(day, hour),
      endsAt: at(day, hour + hours),
      capacity,
      description,
      categoryId: categoryByKey[cat].id,
      organizerId: i % 2 === 0 ? admin.id : organizer.id,
      tags,
      ...Event.locationToColumns({ city, venue, online, url: online ? `https://meet.example.com/meetgrid-${i + 1}` : undefined })
    }
  }), { returning: true })
  await sequelize.transaction(async (transaction) => {
    const registrationRows = []
    catalog.forEach((event, i) => {
      const planned = CATALOG_ROWS[i][8] || Math.round(event.capacity * [0.1, 0.25, 0.4, 0.6][i % 4])
      const count = Math.min(planned, event.capacity, pool.length)
      for (let k = 0; k < count; k++) registrationRows.push({ userId: pool[(i * 7 + k) % pool.length].id, eventId: event.id })
    })
    const created = await Registration.bulkCreate(registrationRows, { transaction, returning: true })
    // автоматические напоминания – у демо-учетных записей (anna@, ivan@, olga@); у остальных участников их нет
    const eventById = new Map(catalog.map((e) => [e.id, e]))
    const demoIds = new Set([anna.id, ivan.id, olga.id])
    for (const registration of created.filter((r) => demoIds.has(r.userId))) {
      await reminderService.createAuto(registration, eventById.get(registration.eventId), transaction)
    }
    await sequelize.query(
            `UPDATE events e SET seats_taken = r.seats, form_locked_at = r.first
             FROM (SELECT event_id, count(*)::int AS seats, min(created_at) AS first FROM registrations
                   WHERE status <> 'cancelled' AND event_id IN (:ids) GROUP BY event_id) r
             WHERE e.id = r.event_id`,
            { transaction, replacements: { ids: catalog.map((e) => e.id) } }
    )
  })

  await Favorite.bulkCreate([{ userId: anna.id, eventId: events[3].id }, { userId: anna.id, eventId: events[5].id }])

  // сообщения чата – в MongoDB; ключ мероприятия – id и момент создания строки в PostgreSQL
  const chatEvent = { eventId: String(events[0].id), eventCreatedAt: events[0].createdAt }
  const chatStart = Date.now() - 2 * 60e3
  // чат с историей у сегодняшнего мероприятия: участники и организатор
  const todayChat = { eventId: String(today.id), eventCreatedAt: today.createdAt }
  const todayLines = [
    [organizer, 'Добрый день! Регистрация на входе по QR-билетам, откройте «Мой билет» в профиле.'],
    [anna, 'Спасибо! А парковка у здания есть?'],
    [organizer, 'Да, во дворе, въезд с Кальварийской.'],
    [ivan, 'Буду минут через десять, займите место у сцены 🙂'],
    [olga, 'Слайды после встречи пришлете?'],
    [organizer, 'Да, выложим объявлением с материалами.']
  ]
  await ChatMessage.insertMany([
    { ...chatEvent, userId: String(anna.id), author: anna.name, text: 'Кто-нибудь идет на поток про облака?', createdAt: new Date(chatStart) },
    { ...chatEvent, userId: String(ivan.id), author: ivan.name, text: 'Я! Встретимся у входа в 9:45', createdAt: new Date(chatStart + 60e3) },
    ...todayLines.map(([u, text], i) => ({
      ...todayChat, userId: String(u.id), author: u.name, text, createdAt: new Date(chatStart - (todayLines.length - i) * 5 * 60e3)
    }))
  ])

  console.log(`Готово (демо-данные): пользователей ${await User.count()}, категорий ${await Category.count()}, ` +
        `мероприятий ${await Event.count()}, регистраций ${await Registration.count()}, ` +
        `напоминаний ${await Reminder.count()}, в листе ожидания ${await WaitlistEntry.count({ where: { status: 'waiting' } })}, объявлений ${await Announcement.count()}, ` +
        `сообщений чата (MongoDB) ${await ChatMessage.countDocuments()}`)
  console.log(`Администратор: ${admin.email}; организатор: organizer@${DEMO_DOMAIN}; ` +
        `пользователи: anna@, ivan@, olga@${DEMO_DOMAIN} (пароль из SEED_DEMO_PASSWORD)`)
  console.log(`Сценарии защиты: чек-ин – «${today.title}» (id ${today.id}), лист ожидания – «${full.title}» (id ${full.id}), ` +
        `чат с историей – «${today.title}» и «${events[0].title}»`)
  return { skipped: false }
}

module.exports = { seed, adminPassword, demoPassword, DEMO_ADMIN_PASSWORD, DEMO_USER_PASSWORD }

if (require.main === module) {
  seed()
    .catch((err) => {
      console.error('Ошибка заполнения:', err.message)
      process.exitCode = 1
    })
    .finally(() => Promise.allSettled([sequelize.close(), mongo.close()]))
}
