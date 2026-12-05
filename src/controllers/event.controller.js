const eventService = require('../services/event.service');
const registrationService = require('../services/registration.service');
const questionService = require('../services/question.service');
const notify = require('../socket/notify');
const { eventToIcs } = require('../utils/ics');
const { toCsv } = require('../utils/csv');
const ApiError = require('../utils/ApiError');

// Контроллер только разбирает запрос и формирует ответ; логика – в сервисах

const list = async (req, res) => res.json(await eventService.list(req.valid.query));
const cities = async (req, res) => res.json(await eventService.cities());
const getById = async (req, res) => res.json(await eventService.getById(req.params.id, req.user));
const similar = async (req, res) => res.json(await eventService.similar(req.params.id));

// Рассылка всем подключенным: только видимые в каталоге мероприятия и без ссылки подключения
const publicPayload = (event) => {
    const json = event.toJSON();
    if (json.location) {
        const { url, ...location } = json.location;   // eslint-disable-line no-unused-vars
        json.location = location;
    }
    return json;
};
const broadcast = (name, event, by) => {
    if (event.status !== 'draft') notify.toAll(name, { event: publicPayload(event), by });
};

const create = async (req, res) => {
    const event = await eventService.create(req.body, req.user);
    broadcast('event:created', event, req.user.name);
    res.status(201).location(`/api/v1/events/${event.id}`).json(event);
};

const update = async (req, res) => {
    const event = await eventService.update(req.params.id, req.body, req.user);
    broadcast('event:updated', event, req.user.name);
    res.json(event);
};

const publish = async (req, res) => {
    const event = await eventService.publish(req.params.id, req.user);
    broadcast('event:created', event, req.user.name);
    res.json(event);
};

const unpublish = async (req, res) => {
    const event = await eventService.unpublish(req.params.id, req.user);
    notify.toAll('event:deleted', { id: String(event.id), title: event.title, by: req.user.name });
    res.json(event);
};

const cancel = async (req, res) => {
    const event = await eventService.cancel(req.params.id, req.user, req.body);
    broadcast('event:updated', event, req.user.name);
    res.json(event);
};

const remove = async (req, res) => {
    await eventService.remove(req.params.id, req.user);
    // удаляются только черновики – в каталоге их не было, рассылка не нужна
    res.status(204).send();
};

// GET /events/:id/calendar.ics – файл для добавления в календарь, только для опубликованного мероприятия
// (черновик – 404 всем, включая владельца: в календарь добавляют то, что уже объявлено)
const calendar = async (req, res) => {
    // ссылка подключения в файл календаря не включается: файл скачивается без авторизации и пересылается
    const event = await eventService.findOrFail(req.params.id, req.user);
    if (event.status !== 'published') throw ApiError.notFound('Мероприятие не найдено');
    if (!event.startsAt) throw ApiError.conflict('Дата мероприятия еще не назначена', 'EVENT_NO_DATE');
    res.type('text/calendar; charset=utf-8')
        .attachment(`event-${event.id}.ics`)
        .send(eventToIcs(event.toJSON()));
};

const register = async (req, res) => {
    const { registration, event, reminder, answers } = await registrationService.register(req.params.id, req.user, req.body);
    notify.toRooms([notify.rooms.event(event.id), ...notify.eventStaffRooms(event)], 'registration:created', {
        eventId: event.id, title: event.title, name: req.user.name, seatsLeft: event.seatsLeft
    });
    res.status(201).json({ ...registration.toJSON(), answers, autoReminder: reminder ? reminder.toJSON() : null });
};

// Список участников (организатор мероприятия или администратор); ?format=csv – выгрузка для Excel
const registrations = async (req, res) => {
    const list = await registrationService.listForEvent(req.params.id, req.user, req.valid.query);
    if (req.valid.query.format !== 'csv') return res.json(list);
    const questions = await questionService.allQuestions(req.params.id);
    const csv = toCsv([
        { title: 'Имя', value: (r) => r.user?.name },
        { title: 'Email', value: (r) => r.user?.email },
        { title: 'Статус', value: (r) => r.status },
        { title: 'Посещение', value: (r) => (r.attended ? 'да' : '') },
        { title: 'Комментарий', value: (r) => r.comment },
        { title: 'Дата регистрации', value: (r) => r.createdAt.toISOString() },
        { title: 'Дата отмены', value: (r) => r.cancelledAt?.toISOString() },
        { title: 'Причина отмены', value: (r) => r.cancelReason },
        // по столбцу на каждый вопрос формы, включая скрытые (прежние ответы остаются в истории)
        ...questions.map((q) => ({
            title: q.isHidden ? `${q.label} (скрыт)` : q.label,
            value: (r) => r.answers.find((a) => a.question.id === String(q.id))?.display
        }))
    ], list);
    res.type('text/csv; charset=utf-8').attachment(`participants-${req.params.id}.csv`).send(csv);
};

// Мероприятия организатора и статистика мероприятия
const managed = async (req, res) => res.json(await eventService.listManaged(req.user, req.valid.query));
const stats = async (req, res) => res.json(await eventService.stats(req.params.id, req.user));

module.exports = {
    list, cities, getById, similar, create, update, publish, unpublish, cancel, remove, calendar, register, registrations, managed, stats
};
