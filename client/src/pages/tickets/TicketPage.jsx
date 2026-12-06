import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, CalendarPlus, CircleCheck } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { eventsApi, registrationsApi } from '../../api/index.js';
import { ErrorState, Spinner } from '../../components/ui/index.jsx';
import { TypeBadge } from '../../components/events/EventCard.jsx';
import { eventDayMonth, eventWeekdayTime, placeOf } from '../../utils/format.js';
import { track } from '../../analytics/plausible.js';

// «Мой билет»: белый билет с пунктирным разрезом и полукруглыми вырезами, QR справа (на телефоне снизу).
// QR всегда на белой подложке, в том числе в тёмной теме
export default function TicketPage() {
  const { id } = useParams();
  const { data, loading, error, reload } = useFetch(() => registrationsApi.ticket(id), [id]);
  useDocumentTitle('Мой билет');
  // в ответе билета нет формата и места: берём их из карточки мероприятия
  const full = useFetch(() => (data?.event?.id ? eventsApi.get(data.event.id) : Promise.resolve(null)), [data?.event?.id]).data;
  // аналитика: открыт QR-билет (только id мероприятия)
  const ticketEventId = data?.event?.id;
  useEffect(() => {
    if (ticketEventId) track('Open Ticket', { eventId: ticketEventId });
  }, [ticketEventId]);

  if (loading && !data) return <div className="container page"><Spinner /></div>;
  if (error) return <div className="container page"><ErrorState message={error} onRetry={reload} /></div>;

  // SVG показывается через <img>: разметка с сервера не вставляется в страницу как HTML
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.qr)}`;
  const event = { ...data.event, ...(full || {}) };
  return (
    <div className="container page ticket-page">
      <p><Link to="/profile" className="link-btn"><ArrowLeft size={16} /> К моим билетам</Link></p>
      <div className="ticket-card">
        <div className="ticket-card__main">
          <span className="tile__row">
            <b>Ваш билет</b>
            {event.type && <TypeBadge type={event.type} />}
          </span>
          <h1 className="ticket-card__title">{event.title}</h1>
          <span className="ticket-card__when">
            <span className="display">{event.startsAt ? eventDayMonth(event.startsAt, event.timezone) : '—'}</span>
            <span>{event.startsAt && <>{eventWeekdayTime(event.startsAt, event.timezone)}<br /></>}{full && placeOf(event)}</span>
          </span>
          {data.attended && <p className="status status--ok"><CircleCheck size={18} /> Вы уже отмечены на входе</p>}
          <span className="row">
            {event.startsAt && (
              <a className="btn btn--primary" href={eventsApi.calendarUrl(event.id)} download><CalendarPlus size={18} /> Добавить в календарь</a>
            )}
            <Link to={`/events/${event.id}`} className="btn btn--secondary">О мероприятии</Link>
          </span>
        </div>
        <div className="ticket-card__cut" aria-hidden="true" />
        <div className="ticket-card__qr">
          <img src={src} alt="QR-код билета" />
          <b>Покажите на входе</b>
        </div>
      </div>
      <p className="muted small">Если камера не считывает код, продиктуйте его организатору:</p>
      <code className="ticket-token">{data.token}</code>
    </div>
  );
}
