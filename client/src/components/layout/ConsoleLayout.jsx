import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { CalendarRange, ChartColumn, List, Tags, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import Toasts from '../ui/Toasts.jsx';
import { Spinner } from '../ui/index.jsx';
import { Logo } from '../ui/Star.jsx';

const ORGANIZER = [{ to: '/organizer', label: 'Мои мероприятия', icon: List, end: true }];
const ADMIN = [
  { to: '/admin', label: 'Обзор', icon: ChartColumn, end: true },
  { to: '/admin/events', label: 'Мероприятия', icon: CalendarRange },
  { to: '/admin/users', label: 'Пользователи', icon: Users },
  { to: '/admin/categories', label: 'Категории', icon: Tags },
];

function Group({ title, links }) {
  return (
    <div className="console__group">
      <p className="console__group-title">{title}</p>
      {links.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className="console__link"><Icon size={18} strokeWidth={1.9} /> {label}</NavLink>
      ))}
    </div>
  );
}

// Каркас кабинета организатора и админ-панели: графитовая боковая панель 240 px, пункты меню по роли
export default function ConsoleLayout() {
  const { user, isAdmin } = useAuth();
  const initials = user?.name?.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="console">
      <aside className="console__nav">
        <Link to="/" className="logo" aria-label="MeetGrid, на афишу"><Logo /><span className="logo__name">MeetGrid</span></Link>
        <nav aria-label="Разделы кабинета">
          <Group title="Организатор" links={ORGANIZER} />
          {isAdmin && <Group title="Администратор" links={ADMIN} />}
        </nav>
        <div className="console__foot">
          <Link to="/events">Вернуться к афише</Link>
          <Link to="/profile/settings" className="console__user">
            <span className="avatar">{initials}</span>
            <span><b>{user?.name}</b><small>{isAdmin ? 'Администратор' : 'Организатор'}</small></span>
          </Link>
        </div>
      </aside>
      <main className="console__main" id="content">
        <Suspense fallback={<Spinner />}><Outlet /></Suspense>
      </main>
      <Toasts />
    </div>
  );
}
