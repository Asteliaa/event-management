import { formatEventMoment, formatOffset } from './format.js';

// время мероприятия – в поясе мероприятия (единая функция, как на всех экранах)
const at = (d, tz) => formatEventMoment(d, tz, { date: 'long' });

// Текст уведомления по типу. payload хранит только идентификаторы и неперсональные значения,
// название мероприятия приходит из связанной записи
export function notificationText(n) {
  const title = n.event ? `«${n.event.title}»` : 'мероприятие';
  const p = n.payload || {};
  switch (n.type) {
    case 'reminder':
      // delayed – напоминание задержано (например, пока учетная запись была деактивирована)
      if (p.delayed) {
        return `Скоро начало: ${title} – ${at(p.startsAt, p.timezone)}`
          + ` (напоминание задержано, было запланировано на ${at(p.remindAt, p.timezone)})`;
      }
      return `Скоро начало: ${title}${p.offsetMinutes ? ` (напоминание ${formatOffset(p.offsetMinutes)} до начала)` : ''}`;
    case 'event_rescheduled':
      if (p.kind === 'extended') return `${title} продлено до ${at(p.endsAt, p.timezone)}`;
      return `${title} перенесено на ${at(p.startsAt, p.timezone)}`;
    case 'event_location_changed':
      return p.urlChanged && p.online ? `${title}: изменилась ссылка подключения` : `${title}: изменилось место проведения`;
    case 'event_cancelled':
      return `${title} отменено${p.reason ? `: ${p.reason}` : ''}`;
    case 'registration_cancelled':
      return `Ваша регистрация на ${title} отменена ${p.by === 'admin' ? 'администратором' : 'организатором'}${p.reason ? `: ${p.reason}` : ''}`;
    case 'waitlist_promoted':
      return `Освободилось место: вы зарегистрированы на ${title} из листа ожидания`;
    case 'waitlist_closed':
      return `Лист ожидания на ${title} закрыт: ${p.reason === 'started' ? 'мероприятие началось' : 'срок регистрации истек'}. Место не освободилось`;
    case 'announcement':
      // в уведомлении нет текста объявления – только id и тип; содержимое открывается на странице мероприятия
      return `Новое объявление в мероприятии ${title}`;
    default:
      return `Уведомление: ${title}`;
  }
}

// Куда ведет уведомление: объявление – к нему на странице мероприятия (удаленное покажет «Объявление удалено»)
export function notificationHref(n) {
  if (!n.event) return '/notifications';
  const base = `/events/${n.event.id}`;
  return n.type === 'announcement' && n.payload?.announcement ? `${base}#announcement-${n.payload.announcement}` : base;
}
