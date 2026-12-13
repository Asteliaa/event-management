import { lazy } from 'react'
import { Route, Routes } from 'react-router'
import ConsoleLayout from './components/layout/ConsoleLayout.jsx'
import Layout from './components/layout/Layout.jsx'
import ProtectedRoute, { GuestRoute } from './routes/ProtectedRoute.jsx'
import HomePage from './pages/HomePage.jsx'
import CatalogPage from './pages/CatalogPage.jsx'
import EventPage from './pages/EventPage.jsx'
import { LoginPage, RegisterPage } from './pages/AuthPages.jsx'
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordRecoveryPages.jsx'
import ProfileLayout from './pages/ProfilePage.jsx'
import { AboutPage, NotFoundPage } from './pages/MiscPages.jsx'
import NotificationsPage from './pages/NotificationsPage.jsx'
import TicketPage from './pages/tickets/TicketPage.jsx'
import QrApprovePage from './pages/QrApprovePage.jsx'

// Вкладки личного кабинета загружаются по требованию
const MyRegistrations = lazy(() => import('./pages/profile/MyRegistrations.jsx'))
const MyWaitlist = lazy(() => import('./pages/profile/MyWaitlist.jsx'))
const MyFavorites = lazy(() => import('./pages/profile/MyFavorites.jsx'))
const MyReminders = lazy(() => import('./pages/profile/MyReminders.jsx'))
const ProfileSettings = lazy(() => import('./pages/profile/ProfileSettings.jsx'))
// Страницы администратора загружаются отдельными частями сборки (code splitting)
const Dashboard = lazy(() => import('./pages/admin/Dashboard.jsx'))
const AdminEvents = lazy(() => import('./pages/admin/AdminEvents.jsx'))
const EventFormPage = lazy(() => import('./pages/admin/EventFormPage.jsx'))
const AdminCategories = lazy(() => import('./pages/admin/AdminCategories.jsx'))
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers.jsx'))
const OrganizerEvents = lazy(() => import('./pages/organizer/OrganizerEvents.jsx'))
// сканер билетов загружается отдельно: в него входит библиотека распознавания QR (jsQR)
const ScannerPage = lazy(() => import('./pages/organizer/ScannerPage.jsx'))

// Карта маршрутов приложения: публичные, только для гостей, для вошедших и для администраторов
export default function App () {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path='events' element={<CatalogPage />} />
        <Route path='events/:id' element={<EventPage />} />
        <Route path='about' element={<AboutPage />} />
        {/* восстановление пароля доступно и вошедшему пользователю: ссылка из письма открывается где угодно */}
        <Route path='forgot-password' element={<ForgotPasswordPage />} />
        <Route path='reset-password' element={<ResetPasswordPage />} />

        <Route element={<GuestRoute />}>
          <Route path='login' element={<LoginPage />} />
          <Route path='register' element={<RegisterPage />} />
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route path='notifications' element={<NotificationsPage />} />
          {/* QR-билет на весь экран – вне вкладок кабинета */}
          <Route path='tickets/:id' element={<TicketPage />} />
          {/* подтверждение входа по QR-коду на телефоне */}
          <Route path='qr-login/:id' element={<QrApprovePage />} />
          <Route path='profile' element={<ProfileLayout />}>
            <Route index element={<MyRegistrations />} />
            <Route path='waitlist' element={<MyWaitlist />} />
            <Route path='favorites' element={<MyFavorites />} />
            <Route path='reminders' element={<MyReminders />} />
            <Route path='settings' element={<ProfileSettings />} />
          </Route>
        </Route>

        <Route path='*' element={<NotFoundPage />} />
      </Route>

      {/* кабинет организатора и админ-панель: общий каркас с графитовой боковой панелью, без шапки сайта */}
      <Route element={<ProtectedRoute roles={['organizer', 'admin']} />}>
        <Route element={<ConsoleLayout />}>
          <Route path='organizer' element={<OrganizerEvents />} />
          <Route path='organizer/events/new' element={<EventFormPage />} />
          <Route path='organizer/events/:id/edit' element={<EventFormPage />} />
          <Route path='organizer/events/:id/scanner' element={<ScannerPage />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute adminOnly />}>
        <Route element={<ConsoleLayout />}>
          <Route path='admin' element={<Dashboard />} />
          <Route path='admin/events' element={<AdminEvents />} />
          <Route path='admin/events/new' element={<EventFormPage />} />
          <Route path='admin/events/:id/edit' element={<EventFormPage />} />
          <Route path='admin/categories' element={<AdminCategories />} />
          <Route path='admin/users' element={<AdminUsers />} />
        </Route>
      </Route>
    </Routes>
  )
}
