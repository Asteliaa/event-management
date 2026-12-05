import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { authApi } from '../api/index.js';
import { getErrorMessage } from '../api/client.js';
import { useFetch } from '../hooks/useFetch.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { ErrorState, Spinner } from '../components/ui/index.jsx';
import { formatDateTime } from '../utils/format.js';

// Подтверждение входа по QR-коду на телефоне: данные браузера, который запросил вход, и решение.
// Функциональный экран без собственного оформления (дизайн внедряется отдельно)
export default function QrApprovePage() {
  const { id } = useParams();
  const { data, loading, error } = useFetch(() => authApi.qrPeek(id), [id]);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  useDocumentTitle('Подтверждение входа');

  async function decide(approve) {
    setBusy(true);
    try {
      await (approve ? authApi.qrApprove(id) : authApi.qrReject(id));
      setResult(approve ? { ok: true, text: 'Вход подтвержден. Компьютер уже открыл ваш кабинет.' } : { ok: true, text: 'Вход отклонен.' });
    } catch (err) {
      setResult({ ok: false, text: getErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Spinner />;
  return (
    <div className="container page">
      <h1>Вход на другом устройстве</h1>
      {error && <ErrorState message={error} />}
      {data && !result && (
        <section className="card panel">
          <p>Подтвердите вход только если сами отсканировали код на своем компьютере.</p>
          <ul>
            <li>Браузер: {data.userAgent || 'не указан'}</li>
            <li>IP-адрес: {data.ip || 'не указан'}</li>
            <li>Запрошен: {formatDateTime(data.createdAt)}</li>
          </ul>
          <div className="row">
            <button type="button" className="btn btn--primary" disabled={busy} onClick={() => decide(true)}>Подтвердить вход</button>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => decide(false)}>Отклонить</button>
          </div>
        </section>
      )}
      {result && <p className={`notice ${result.ok ? 'notice--success' : 'notice--danger'}`}>{result.text}</p>}
      <p><Link to="/" className="link-btn">На главную</Link></p>
    </div>
  );
}
