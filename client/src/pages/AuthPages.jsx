import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Eye, EyeOff } from 'lucide-react';
import { Logo, HeroStar } from '../components/ui/Star.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useNotifications } from '../context/NotificationContext.jsx';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { getErrorMessage, getFieldErrors } from '../api/client.js';
import { Field } from '../components/ui/index.jsx';
import { demoAccountsHint } from '../utils/demoAccounts.js';
import QrLogin from '../components/auth/QrLogin.jsx';

function PasswordInput(props) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="input-group">
      <input type={visible ? 'text' : 'password'} {...props} />
      <button type="button" className="icon-btn icon-btn--sm" onClick={() => setVisible((v) => !v)} aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}>
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

// Простая проверка на клиенте; окончательная валидация выполняется на сервере
function validate({ name, email, password }, isRegister) {
  const errors = {};
  if (isRegister && (!name || name.trim().length < 2)) errors.name = 'Имя не короче 2 символов';
  if (!/^\S+@\S+\.\S+$/.test(email)) errors.email = 'Некорректный email';
  if (isRegister) {
    if (password.length < 8) errors.password = 'Пароль не короче 8 символов';
    else if (!/\d/.test(password) || !/[A-Za-zА-Яа-яЁё]/.test(password)) errors.password = 'Пароль должен содержать букву и цифру';
  } else if (!password) errors.password = 'Введите пароль';
  return errors;
}

function AuthForm({ mode }) {
  const demoHint = demoAccountsHint();
  const isRegister = mode === 'register';
  useDocumentTitle(isRegister ? 'Регистрация' : 'Вход');
  const { login, register } = useAuth();
  const { notify } = useNotifications();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function handleSubmit(e) {
    e.preventDefault();
    const clientErrors = validate(form, isRegister);
    setErrors(clientErrors);
    setFormError('');
    if (Object.keys(clientErrors).length) return;
    setBusy(true);
    try {
      const { user, reactivated } = isRegister
        ? { user: await register(form) }
        : await login({ email: form.email, password: form.password });
      if (reactivated) notify(`Аккаунт восстановлен. С возвращением, ${user.name}! Регистрации и напоминания снова активны.`, 'success');
      else notify(isRegister ? `Добро пожаловать, ${user.name}!` : `С возвращением, ${user.name}!`, 'success');
      // возврат на страницу, с которой пользователь пришел на вход (useNavigate)
      navigate(location.state?.from?.pathname || (user.role === 'admin' ? '/admin' : '/profile'), { replace: true });
    } catch (err) {
      setErrors(getFieldErrors(err));
      setFormError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const goAfter = (user) => navigate(location.state?.from?.pathname || (user.role === 'admin' ? '/admin' : '/profile'), { replace: true });
  return (
    <div className="auth">
      <form className="auth__card" onSubmit={handleSubmit} noValidate>
        <h1 className="display-title">{isRegister ? 'Регистрация' : 'Вход'}</h1>
        <p className="auth__sub">{isRegister ? 'Чтобы записываться на мероприятия и хранить билеты' : 'Чтобы записываться и хранить билеты'}</p>

        {isRegister && (
          <Field label="Имя и фамилия" error={errors.name}>
            <input value={form.name} onChange={set('name')} autoComplete="name" placeholder="Анна Петрова" maxLength={100} />
          </Field>
        )}
        <Field label="Почта" error={errors.email}>
          <input type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@example.com" maxLength={254} />
        </Field>
        <Field label="Пароль" error={errors.password} hint={isRegister ? 'Не короче 8 символов, буква и цифра' : undefined}>
          <PasswordInput value={form.password} onChange={set('password')} autoComplete={isRegister ? 'new-password' : 'current-password'} maxLength={128} />
        </Field>

        {formError && <p className="form-error" role="alert">{formError}</p>}
        <button type="submit" className="btn btn--primary btn--block btn--lg" disabled={busy}>
          {busy ? 'Подождите…' : isRegister ? 'Зарегистрироваться' : 'Войти'}
        </button>
        {!isRegister && <p className="auth__switch"><Link to="/forgot-password">Забыли пароль?</Link></p>}

        <p className="auth__switch">
          {isRegister
            ? <>Уже есть аккаунт? <Link to="/login" state={location.state}>Войти</Link></>
            : <>Нет аккаунта? <Link to="/register" state={location.state}>Создать</Link></>}
        </p>
        {!isRegister && demoHint && <p className="demo-hint">{demoHint}</p>}
      </form>
      <aside className="auth__side page-hero">
        <HeroStar size={220} />
        {isRegister ? (
          <div className="auth__side-text">
            <h2 className="display-title">Билеты и напоминания в одном месте</h2>
            <p>Запишитесь на мероприятие, получите QR-билет и напоминание за день до начала.</p>
          </div>
        ) : <QrLogin onDone={goAfter} />}
      </aside>
    </div>
  );
}

export const LoginPage = () => <AuthForm mode="login" />;
export const RegisterPage = () => <AuthForm mode="register" />;
