import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { authApi } from '../../api/index.js';
import { API_URL, getErrorMessage } from '../../api/client.js';
import { resolveSocketUrl } from '../../api/config.js';
import { useAuth } from '../../context/AuthContext.jsx';

const SOCKET_URL = resolveSocketUrl(API_URL, window.location.origin);

// Вход по QR-коду на странице входа (компьютер): QR со ссылкой на подтверждение, ожидание события
// qr:approved в комнате одноразовой сессии. Кнопка показывается, только если сервер работает с Redis.
// Функциональный блок без собственного оформления (дизайн внедряется отдельно)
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

  if (!enabled) return null;
  const expired = session && left === 0;
  const src = session && `data:image/svg+xml;charset=utf-8,${encodeURIComponent(session.qr)}`;
  return (
    <div>
      {!session && <button type="button" className="btn btn--secondary btn--block" onClick={start}>Войти по QR-коду</button>}
      {session && !expired && (
        <div>
          <p className="muted small">Отсканируйте код телефоном, на котором вы уже вошли в EventHub, и подтвердите вход. Осталось {left} с.</p>
          <img src={src} alt="QR-код для входа" style={{ display: 'block', width: '100%', maxWidth: 240, margin: '0 auto', background: '#fff' }} />
        </div>
      )}
      {expired && <button type="button" className="btn btn--secondary btn--block" onClick={start}>Код истек – показать новый</button>}
      {message && <p className="form-error" role="alert">{message}</p>}
    </div>
  );
}
