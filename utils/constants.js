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
