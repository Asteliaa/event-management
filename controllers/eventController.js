const store = require('../data/events');
const { validateEvent } = require('../utils/validateEvent');
const { EVENT_TYPES, EVENT_FORMATS, LIMITS } = require('../utils/constants');
const { todayISO, yearsAheadISO, toRuDate } = require('../utils/dates');
const logStore = require('../data/logs');

const ID_RE = /^[1-9]\d{0,8}$/;

async function list(req, res) {
  const notices = [];

  let type = '';
  if (req.query.type !== undefined && req.query.type !== '') {
    if (typeof req.query.type === 'string' && Object.prototype.hasOwnProperty.call(EVENT_TYPES, req.query.type)) {
      type = req.query.type;
    } else {
      notices.push('Неизвестный тип мероприятия в фильтре – показаны все типы.');
    }
  }

  let q = '';
  if (req.query.q !== undefined) {
    if (typeof req.query.q !== 'string') {
      notices.push('Некорректный поисковый запрос – поиск не применен.');
    } else {
      q = req.query.q.replace(/[\u0000-\u001F\u007F]/g, '').trim();
      if ([...q].length > LIMITS.search.max) {
        q = [...q].slice(0, LIMITS.search.max).join('');
        notices.push(`Поисковый запрос сокращен до ${LIMITS.search.max} символов.`);
      }
    }
  }

  const events = await store.list({ type, q });

  let created = null;
  if (typeof req.query.created === 'string' && ID_RE.test(req.query.created)) {
    created = await store.findById(Number(req.query.created));
  }

  res.render('index', {
    title: 'Мероприятия',
    events,
    total: await store.count(),
    filters: { type, q },
    notices,
    created,
    deleted: req.query.deleted === '1',
    today: todayISO()
  });
}

async function detail(req, res) {
  const { id } = req.params;
  const event = ID_RE.test(id) ? await store.findById(Number(id)) : null;
  if (!event) {
    return res.status(404).render('404', {
      title: 'Мероприятие не найдено',
      url: req.originalUrl,
      message: 'Мероприятия с таким номером нет.'
    });
  }
  res.render('item', { title: event.title, event, today: todayISO() });
}

function renderForm(res, status, values, errors, formError) {
  res.status(status).render('add', {
    title: 'Новое мероприятие',
    values,
    errors,
    formError: formError || null,
    types: EVENT_TYPES,
    formats: EVENT_FORMATS,
    limits: LIMITS,
    today: todayISO(),
    maxDate: yearsAheadISO(LIMITS.date.maxYearsAhead),
    toRuDate
  });
}

function showForm(req, res) {
  renderForm(res, 200, { type: '', format: '' }, {});
}

async function create(req, res) {
  const { data, errors } = validateEvent(req.body);

  if (Object.keys(errors).length) {
    return renderForm(res, 400, data, errors, 'Исправьте ошибки в отмеченных полях.');
  }

  const event = await store.add(data);
  if (!event) {
    return renderForm(res, 409, data, {}, `Достигнут лимит в ${store.MAX_EVENTS} мероприятий.`);
  }
  res.redirect(303, `/?auth=1&created=${event.id}`);
}

async function remove(req, res) {
  const { id } = req.params;
  const event = ID_RE.test(id) ? await store.remove(Number(id)) : null;
  if (!event) {
    return res.status(404).render('404', {
      title: 'Мероприятие не найдено',
      url: req.originalUrl,
      message: 'Мероприятия с таким номером нет, возможно, его уже удалили.'
    });
  }
  res.redirect(303, '/?auth=1&deleted=1');
}

async function logs(req, res) {
  const rows = await logStore.last(100);
  res.render('logs', { title: 'Журнал запросов', rows });
}

module.exports = { list, detail, showForm, create, remove, logs };
