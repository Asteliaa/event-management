const { EVENT_TYPES, EVENT_FORMATS, LIMITS } = require('./constants');
const { todayISO, nowTime, yearsAheadISO, toRuDate } = require('./dates');

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const INT_RE = /^\d+$/;

function asString(value) {
  if (value === undefined || value === null) return { value: '' };
  if (typeof value !== 'string') return { value: '', invalid: true };
  return {
    value: value.replace(/[\u200B-\u200D\u2060\uFEFF]/g, ' ').replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim()
  };
}

const length = (s) => [...s].length;

function checkText(raw, { required, max }, label) {
  const { value, invalid } = asString(raw);
  if (invalid) return { value, error: `Поле «${label}» передано в неверном формате` };
  if (!value) return { value, error: required ? `Заполните поле «${label}»` : null };
  if (length(value) > max) {
    return { value: [...value].slice(0, max).join(''), error: `Поле «${label}»: не длиннее ${max} символов` };
  }
  return { value, error: null };
}

function isRealDate(value) {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function checkChoice(raw, dictionary, message) {
  const { value } = asString(raw);
  const ok = Object.prototype.hasOwnProperty.call(dictionary, value);
  return { value: ok ? value : '', error: ok ? null : message };
}

function checkFormatted(raw, { maxLength, test }, emptyMessage, badMessage) {
  const { value, invalid } = asString(raw);
  if (!value && !invalid) return { value, error: emptyMessage };
  if (invalid || value.length > maxLength || !test(value)) {
    return { value: value.slice(0, maxLength), error: badMessage };
  }
  return { value, error: null };
}

function validateEvent(body) {
  const src = body && typeof body === 'object' ? body : {};
  const data = {};
  const errors = {};
  const put = (name, res) => {
    data[name] = res.value;
    if (res.error) errors[name] = res.error;
  };

  put('title', checkText(src.title, { required: true, max: LIMITS.title.max }, 'Название'));
  put('type', checkChoice(src.type, EVENT_TYPES, 'Выберите тип мероприятия из списка'));
  put('format', checkChoice(src.format, EVENT_FORMATS, 'Выберите формат проведения из списка'));
  put('date', checkFormatted(src.date, { maxLength: 10, test: isRealDate },
    'Укажите дату проведения', 'Некорректная дата'));
  put('time', checkFormatted(src.time, { maxLength: 5, test: (v) => TIME_RE.test(v) },
    'Укажите время начала', 'Время в формате ЧЧ:ММ'));
  if (!errors.date) {
    const today = todayISO();
    const latest = yearsAheadISO(LIMITS.date.maxYearsAhead);
    if (data.date < today) errors.date = 'Дата мероприятия уже прошла';
    else if (data.date > latest) errors.date = `Дата мероприятия – не позже ${toRuDate(latest)}`;
    else if (data.date === today && !errors.time && data.time <= nowTime()) {
      errors.time = 'Время начала уже прошло';
    }
  }

  put('location', checkText(src.location, { required: true, max: LIMITS.location.max }, 'Место проведения'));
  put('organizer', checkText(src.organizer, { required: true, max: LIMITS.organizer.max }, 'Организатор'));

  const { min, max, maxLength } = LIMITS.capacity;
  const capacity = checkFormatted(src.capacity, {
    maxLength,
    test: (v) => INT_RE.test(v) && Number(v) >= min && Number(v) <= max
  }, 'Укажите количество мест', `Количество мест – целое число от ${min} до ${max.toLocaleString("ru-RU")}`);
  if (!capacity.error) capacity.value = Number(capacity.value);
  put('capacity', capacity);

  put('description', checkText(src.description, { required: false, max: LIMITS.description.max }, 'Описание'));

  return { data, errors };
}

module.exports = { validateEvent, isRealDate };
