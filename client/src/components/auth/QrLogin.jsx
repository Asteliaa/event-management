import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Clock } from 'lucide-react';
import { authApi } from '../../api/index.js';
import { API_URL, getErrorMessage } from '../../api/client.js';
import { resolveSocketUrl } from '../../api/config.js';
import { useAuth } from '../../context/AuthContext.jsx';

const SOCKET_URL = resolveSocketUrl(API_URL, window.location.origin);

// Вход по QR-коду на странице входа (компьютер): QR со ссылкой на подтверждение, ожидание события
// qr:approved в комнате одноразовой сессии. Кнопка показывается, только если сервер работает с Redis.
export default function QrLogin({ onDone }) {
  const { loginWithToken } = useAuth();
  const [enabled, setEnabled] = useState(false);
  const [session, setSession] = useState(null);
  const [left, setLeft] = useState(0);
  const [message, setMessage] = useState('');
  const socketRef = useRef(null);

  useEffect(() => {
    authApi.qrStatus().then((r) => setEnabled(r.enabled)).catch(() => setEnabled(false));
    return () => socketRef.current?.disconnect();
  }, []);

  // обратный отсчет до истечения сессии
  useEffect(() => {
    if (!session) return undefined;
    const timer = setInterval(() => setLeft((s) => Math.max(s - 1, 0)), 1000);
    return () => clearInterval(timer);
  }, [session]);

  async function start() {
    setMessage('');
    socketRef.current?.disconnect();
    try {
      const s = await authApi.qrStart();
      setSession(s);
      setLeft(s.expiresIn);
      const socket = io(SOCKET_URL, { auth: { qrSession: s.id }, transports: ['websocket'], reconnection: false });
      socketRef.current = socket;
      socket.on('qr:approved', ({ token, user }) => {
        socket.disconnect();
        loginWithToken({ token, user });
        onDone(user);
      });
      socket.on('qr:rejected', ({ reason }) => {
        socket.disconnect();
        setSession(null);
        setMessage(reason);
      });
      socket.on('connect_error', (err) => setMessage(err.message));
    } catch (err) {
      setMessage(getErrorMessage(err));
    }
  }

  const expired = session && left === 0;
  const src = session && `data:image/svg+xml;charset=utf-8,${encodeURIComponent(session.qr)}`;
  if (!enabled) {
    return (
      <div className="auth__side-text">
        <h2 className="display-title">Билеты и напоминания в одном месте</h2>
        <p>Запишитесь на мероприятие, получите QR-билет и напоминание за день до начала.</p>
      </div>
    );
  }
  return (
    <div className="auth__side-text">
      <h2 className="display-title">Войти по QR без пароля</h2>
      <div className="qr-login">
        <div className="qr-login__code">
          {session && !expired
            ? <img src={src} alt="QR-код для входа" width="200" height="200" />
            : <button type="button" className="btn btn--primary" onClick={start}>{expired ? 'Показать новый код' : 'Показать QR-код'}</button>}
        </div>
        <ol className="qr-login__steps">
          <li><b>1</b> Откройте MeetGrid на телефоне, где вы уже вошли</li>
          <li><b>2</b> Наведите камеру на код и подтвердите вход</li>
          <li><b>3</b> Кабинет откроется на компьютере</li>
        </ol>
      </div>
      {session && !expired && <p className="muted"><Clock size={16} /> Код обновится через {left} с, он одноразовый</p>}
      {expired && <p className="muted"><Clock size={16} /> Код истёк</p>}
      {message && <p className="form-error" role="alert">{message}</p>}
    </div>
  );
}
