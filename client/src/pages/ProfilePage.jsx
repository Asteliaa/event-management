import { Suspense } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { BellRing, CalendarCheck, Heart, Hourglass, LogOut, Settings } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { Spinner } from '../components/ui/index.jsx'

const TABS = [
  { to: '/profile', label: 'Регистрации', icon: CalendarCheck, end: true },
  { to: '/profile/waitlist', label: 'Лист ожидания', icon: Hourglass },
  { to: '/profile/favorites', label: 'Избранное', icon: Heart },
  { to: '/profile/reminders', label: 'Напоминания', icon: BellRing },
  { to: '/profile/settings', label: 'Настройки', icon: Settings },
]

// Личный кабинет: вложенные маршруты /profile/* отображаются в <Outlet />
export default function ProfileLayout () {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  return (
    <div className='container page'>
      <header className='page-hero profile-head'>
        <span className='avatar avatar--lg'>{user.name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}</span>
        <div className='profile-head__text'>
          <h1>{user.name}</h1>
          <p>{[user.email, user.city, user.role === 'admin' && 'администратор', user.role === 'organizer' && 'организатор'].filter(Boolean).join(', ')}</p>
        </div>
        <button type='button' className='btn btn--white' onClick={() => { logout(); navigate('/') }}><LogOut size={20} /> Выйти</button>
      </header>
      <nav className='tabs' aria-label='Разделы кабинета'>
        {TABS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className='tabs__link'><Icon size={16} /> {label}</NavLink>
        ))}
      </nav>
      <Suspense fallback={<Spinner />}><Outlet /></Suspense>
    </div>
  )
}
