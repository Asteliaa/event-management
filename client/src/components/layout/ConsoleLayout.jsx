import { Suspense, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { CalendarRange, ChartColumn, List, ScanLine, Tags, Users } from 'lucide-react'
import { useFetch } from '../../hooks/useFetch.js'
import { eventsApi } from '../../api/index.js'
import { useAuth } from '../../context/AuthContext.jsx'
import Toasts from '../ui/Toasts.jsx'
import { Spinner } from '../ui/index.jsx'
import { Logo } from '../ui/Star.jsx'

const ORGANIZER = [{ to: '/organizer', label: 'Мои мероприятия', icon: List, end: true }]
const ADMIN = [
  { to: '/admin', label: 'Обзор', icon: ChartColumn, end: true },
  { to: '/admin/events', label: 'Мероприятия', icon: CalendarRange },
  { to: '/admin/users', label: 'Пользователи', icon: Users },
  { to: '/admin/categories', label: 'Категории', icon: Tags },
]

function Group ({ title, links, children }) {
  return (
    <div className='console__group'>
      <p className='console__group-title'>{title}</p>
      {links.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className='console__link'><Icon size={20} /> {label}</NavLink>
      ))}
      {children}
    </div>
  )
}

// Пункт «Сканер билетов»: ведёт в сканер ближайшего опубликованного мероприятия организатора,
// если такого нет – к списку мероприятий, где сканер открывается кнопкой в строке
function ScannerLink () {
  const { data } = useFetch((signal) => eventsApi.managed({ limit: 50 }, signal), [])
  const [now] = useState(() => Date.now()) // момент открытия страницы, чтобы отрисовка оставалась чистой
  const target = (data?.data || [])
    .filter((e) => e.status === 'published' && e.startsAt && new Date(e.endsAt || e.startsAt).getTime() > now)
    .sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt))[0]
  return (
    <NavLink to={target ? `/organizer/events/${target.id}/scanner` : '/organizer'} className='console__link'>
      <ScanLine size={20} /> Сканер билетов
    </NavLink>
  )
}

// Каркас кабинета организатора и админ-панели: графитовая боковая панель 240 px, пункты меню по роли
export default function ConsoleLayout () {
  const { user, isAdmin } = useAuth()
  const tabs = useRef(null)
  const { pathname } = useLocation()
  // на телефоне разделы идут полосой вкладок: активный раздел прокручивается в видимую область
  useEffect(() => {
    const strip = tabs.current
    const active = strip?.querySelector('.console__link.active')
    if (strip && active) strip.scrollTo({ left: active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2 })
  }, [pathname])
  const initials = user?.name?.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()
  return (
    <div className='console'>
      <aside className='console__nav' aria-label='Боковая панель кабинета'>
        <Link to='/' className='logo' aria-label='MeetGrid, на афишу'><Logo /><span className='logo__name'>MeetGrid</span></Link>
        <nav aria-label='Разделы кабинета' ref={tabs}>
          <Group title='Организатор' links={ORGANIZER}><ScannerLink /></Group>
          {isAdmin && <Group title='Администратор' links={ADMIN} />}
        </nav>
        <div className='console__foot'>
          <Link to='/events'>Вернуться к афише</Link>
          <Link to='/profile/settings' className='console__user' aria-label={`${user?.name} ${isAdmin ? 'Администратор' : 'Организатор'}, профиль`}>
            <span className='avatar' aria-hidden='true' data-initials={initials} />
            <span><b>{user?.name}</b>{' '}<small>{isAdmin ? 'Администратор' : 'Организатор'}</small></span>
          </Link>
        </div>
      </aside>
      <main className='console__main' id='content'>
        <Suspense fallback={<Spinner />}><Outlet /></Suspense>
      </main>
      <Toasts />
    </div>
  )
}
