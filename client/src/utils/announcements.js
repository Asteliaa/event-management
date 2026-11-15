// Объявления (К3): подписи, черновик формы, тело запроса, проверка до отправки и якорь в адресе.
// Окончательные правила (разбор адресов, закрытая ссылка, лимиты, окно публикации) проверяет сервер
export const LIMITS = { title: 120, body: 2000, links: 5, label: 100, url: 500, windowDays: 30 };

export const KIND_LABELS = { info: 'Объявление', materials: 'Материалы' };
export const AUDIENCE_LABELS = {
  participants: 'Участникам',
  participants_and_waiting: 'Участникам и листу ожидания',
};

export const emptyDraft = () => ({ kind: 'info', audience: 'participants', title: '', body: '', links: [] });

export const draftOf = (a) => ({
  kind: a.kind, audience: a.audience, title: a.title, body: a.body,
  links: a.links.map((l) => ({ url: l.url, label: l.label })),
});

// Тело запроса: при правке тип и аудитория не передаются (они неизменяемы)
export function toBody(draft, { editing = false } = {}) {
  const content = {
    title: draft.title.trim(),
    body: draft.body.trim(),
    links: draft.links.map((l) => ({ url: l.url.trim(), label: l.label.trim() })),
  };
  if (editing) return content;
  return { kind: draft.kind, audience: draft.kind === 'materials' ? 'participants' : draft.audience, ...content };
}

// Быстрая проверка до отправки; ключи – как поля ошибок сервера без префикса body.
export function validateDraft(draft) {
  const errors = {};
  const title = draft.title.trim();
  if (title.length < 3) errors.title = 'Заголовок не короче 3 символов';
  else if (title.length > LIMITS.title) errors.title = `Заголовок не длиннее ${LIMITS.title} символов`;
  const body = draft.body.trim();
  if (!body) errors.body = 'Напишите текст объявления';
  else if (body.length > LIMITS.body) errors.body = `Текст не длиннее ${LIMITS.body} символов`;
  if (draft.links.length > LIMITS.links) errors.links = `Не больше ${LIMITS.links} ссылок`;
  if (draft.kind === 'materials' && draft.links.length === 0) errors.links = 'К материалам добавьте хотя бы одну ссылку';
  draft.links.forEach((l, i) => {
    if (!/^https:\/\//i.test(l.url.trim())) errors[`links.${i}.url`] = 'Разрешены только адреса https://';
    if (!l.label.trim()) errors[`links.${i}.label`] = 'Подпись ссылки не может быть пустой';
  });
  return errors;
}

// Ссылка открывается, только если это https-адрес (сервер сохраняет только такие; проверка – на случай подмены ответа)
export const safeHref = (url) => (typeof url === 'string' && /^https:\/\//i.test(url) ? url : null);

// Можно ли еще публиковать и изменять: опубликовано и не прошло 30 дней после окончания
export function canWrite(event, now = Date.now()) {
  if (event.status !== 'published') return false;
  const end = new Date(event.endsAt || event.startsAt).getTime();
  return !Number.isFinite(end) || end + LIMITS.windowDays * 864e5 > now;
}

// Якорь объявления в адресе: #announcement-<id>
export const anchorId = (id) => `announcement-${id}`;
export function anchorFromHash(hash) {
  const m = /^#announcement-(\d{1,19})$/.exec(hash || '');
  return m ? m[1] : null;
}
