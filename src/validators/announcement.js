const { z, recordId } = require('./common');
const { Announcement } = require('../models');

// Объявления (К3). Схема проверяет форму данных; адреса ссылок (разбор по компонентам), закрытая ссылка,
// окно публикации, лимиты и права – в services/announcement.service.js
const { LIMITS } = Announcement;

const title = z.string().trim().min(3, 'Заголовок не короче 3 символов').max(LIMITS.title, `Заголовок не длиннее ${LIMITS.title} символов`);
const body = z.string().trim().min(1, 'Напишите текст объявления').max(LIMITS.body, `Текст не длиннее ${LIMITS.body} символов`);
const link = z.object({
    // длина адреса после нормализации проверяется сервисом (до 500); здесь – грубая граница входа
    url: z.string({ invalid_type_error: 'Адрес должен быть строкой' }).max(LIMITS.url + 100, `Адрес не длиннее ${LIMITS.url} символов`),
    label: z.string().trim().min(1, 'Подпись ссылки не может быть пустой').max(LIMITS.label, `Подпись не длиннее ${LIMITS.label} символов`)
}).strict();
const links = z.array(link).max(LIMITS.links, `Не больше ${LIMITS.links} ссылок`);

const create = z.object({
    kind: z.enum(Announcement.KINDS, { errorMap: () => ({ message: 'Тип объявления: info или materials' }) }),
    audience: z.enum(Announcement.AUDIENCES, { errorMap: () => ({ message: 'Аудитория: participants или participants_and_waiting' }) }).default('participants'),
    title,
    body,
    links: links.default([])
}).strict();

// kind и audience принимаются схемой, чтобы сервис ответил понятной ошибкой: после публикации они не меняются
const update = z.object({
    kind: z.enum(Announcement.KINDS).optional(),
    audience: z.enum(Announcement.AUDIENCES).optional(),
    title: title.optional(),
    body: body.optional(),
    links: links.optional()
}).strict().refine((v) => v.title !== undefined || v.body !== undefined || v.links !== undefined,
    'Передайте хотя бы одно из полей: title, body, links');

const params = z.object({ id: recordId });

module.exports = { create, update, params };
