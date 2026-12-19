/**
 * Справочники типов и форматов мероприятий.
 * Ограничения полей и запросов вынесены в файл config/limits.json,
 * чтобы их можно было менять без правки кода.
 */
const CONFIG = require('../config/limits.json');

const EVENT_TYPES = {
  conference: 'Конференция',
  webinar: 'Вебинар',
  meetup: 'Встреча'
};

const EVENT_FORMATS = {
  offline: 'Очно',
  online: 'Онлайн'
};

const LIMITS = CONFIG.fields;

module.exports = { EVENT_TYPES, EVENT_FORMATS, LIMITS, CONFIG };
