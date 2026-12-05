import { Link, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { registrationsApi } from '../../api/index.js';
import { ErrorState, Spinner } from '../../components/ui/index.jsx';
import { formatEventMoment } from '../../utils/format.js';
import { track } from '../../analytics/plausible.js';
import { useEffect } from 'react';

// «Мой билет»: QR-код на весь экран для предъявления на входе.
// Экран функциональный, без собственного оформления (дизайн внедряется отдельно)
export default function TicketPage() {
  const { id } = useParams();
  const { data, loading, error, reload } = useFetch(() => registrationsApi.ticket(id), [id]);
  useDocumentTitle('Мой билет');
  // аналитика: открыт QR-билет (только id мероприятия)
  const ticketEventId = data?.event?.id;
  useEffect(() => {
    if (ticketEventId) track('Open Ticket', { eventId: ticketEventId });
  }, [ticketEventId]);

  if (loading && !data) return <Spinner />;
  if (error) return <div className="container page"><ErrorState message={error} onRetry={reload} /></div>;

  // SVG показывается через <img>: разметка с сервера не вставляется в страницу как HTML
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.qr)}`;
  return (
    <div className="container page">
      <p><Link to="/profile" className="link-btn"><ArrowLeft size={16} /> К регистрациям</Link></p>
      <h1>{data.event.title}</h1>
      <p className="muted">{formatEventMoment(data.event.startsAt, data.event.timezone)}</p>
      {data.attended && <p className="notice notice--success">Вы уже отмечены на входе.</p>}
      <img src={src} alt="QR-код билета" style={{ display: 'block', width: '100%', maxWidth: '90vmin', margin: '0 auto', background: '#fff' }} />
      <p className="muted small">Покажите код организатору на входе. Если камера не считывает код, продиктуйте его:</p>
      <p className="small" style={{ wordBreak: 'break-all' }}><code>{data.token}</code></p>
    </div>
  );
}
