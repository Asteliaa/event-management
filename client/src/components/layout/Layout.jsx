import { Suspense } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { CalendarDays, Ticket, User } from 'lucide-react'
import Header from './Header.jsx'
import Toasts from '../ui/Toasts.jsx'
import { Spinner } from '../ui/index.jsx'
import { Logo } from '../ui/Star.jsx'
import { AssistantProvider } from '../../context/AssistantContext.jsx'
import AssistantPanel from '../assistant/AssistantPanel.jsx'
import { useAuth } from '../../context/AuthContext.jsx'

// Общий каркас всех страниц: шапка, содержимое текущего маршрута (Outlet), подвал,
// на телефоне – нижняя панель «Афиша / Билеты / Профиль»
export default function Layout () {
  const { isAuthenticated } = useAuth()
  return (
    <AssistantProvider>
      <div className='app'>
        <a href='#content' className='skip-link'>К содержимому</a>
        <Header />
        <main className='main' id='content'>
          <Suspense fallback={<div className='container'><Spinner /></div>}>
            <Outlet />
          </Suspense>
        </main>
        <footer className='footer'>
          <div className='footer__grid'>
            <div>
              <span className='footer__brand'><Logo /> <span className='logo__name'>MeetGrid</span></span>
              <p className='footer__about'>Афиша и билеты для мероприятий студенческих сообществ</p>
            </div>
            <nav aria-label='Афиша'>
              <b>Афиша</b>
              <Link to='/events'>Все мероприятия</Link>
              <Link to={isAuthenticated ? '/profile' : '/login'}>Мои билеты</Link>
            </nav>
            <nav aria-label='MeetGrid'>
              <b>MeetGrid</b>
              <Link to='/about'>О сервисе</Link>
            </nav>
          </div>
          <div className='footer__bottom'>
            <span>© 2026 MeetGrid. Все права защищены.</span>
          </div>
        </footer>
        <nav className='tabbar' aria-label='Нижняя панель'>
          <NavLink to='/events'><CalendarDays size={20} /><span>Афиша</span></NavLink>
          <NavLink to={isAuthenticated ? '/profile' : '/login'} end={isAuthenticated}><Ticket size={20} /><span>Билеты</span></NavLink>
          <NavLink to={isAuthenticated ? '/profile/settings' : '/login'}><User size={20} /><span>Профиль</span></NavLink>
        </nav>
        <AssistantPanel />
        <Toasts />
      </div>
    </AssistantProvider>
  )
}
