import { Link, NavLink } from 'react-router'
import { User } from 'lucide-react'
import { useAuth } from '../../context/AuthContext.jsx'
import NotificationBell from './NotificationBell.jsx'
import { Logo } from '../ui/Star.jsx'

// Шапка сайта: белая плашка 56 px. Активный пункт графитовый, «Войти» – текстовая ссылка
export default function Header () {
  const { user, isAuthenticated, isAdmin, isOrganizer } = useAuth()
  const initials = user?.name?.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()

  return (
    <header className='header'>
      <div className='header__inner'>
        <Link to='/' className='logo' aria-label='MeetGrid, на главную'>
          <Logo />
          <span className='logo__name'>MeetGrid</span>
        </Link>

        <nav className='nav' aria-label='Основная навигация'>
          <NavLink to='/events' className='nav__link'>Афиша</NavLink>
          {isAuthenticated && <NavLink to='/profile' end className='nav__link nav__link--tickets'>Мои билеты</NavLink>}
          {isOrganizer && <NavLink to='/organizer' className='nav__link'>Организаторам</NavLink>}
          {isAdmin && <NavLink to='/admin' className='nav__link'>Администратору</NavLink>}
          <NavLink to='/about' className='nav__link nav__link--about'>О сервисе</NavLink>
        </nav>

        <div className='header__actions'>
          {isAuthenticated
            ? (
                <>
                  <NotificationBell />
                  <NavLink to='/profile/settings' className='avatar-link' title='Профиль'>
                    <span className='avatar' aria-hidden='true'>{initials || <User size={16} />}</span>
                    <span className='avatar-link__name'><span className='sr-only'>Профиль: </span>{user.name.split(' ')[0]}</span>
                  </NavLink>
                </>
              )
            : (
                <>
                  <Link to='/login' className='header__login'>Войти</Link>
                  <Link to='/register' className='btn btn--primary'>Создать аккаунт</Link>
                </>
              )}
        </div>
      </div>
    </header>
  )
}
