import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { SocketProvider } from './context/SocketContext.jsx';
import { FavoritesProvider } from './context/FavoritesContext.jsx';
import { NotificationProvider } from './context/NotificationContext.jsx';
import App from './App.jsx';
import { loadPlausible } from './analytics/plausible.js';
import './styles/index.css';

// Веб-аналитика: только в production-сборке с VITE_PLAUSIBLE_DOMAIN (src/analytics/plausible.js)
loadPlausible();

// Порядок провайдеров важен: уведомлениям нужен сокет, сокету – данные входа
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <SocketProvider>
            <NotificationProvider>
              <FavoritesProvider>
                <App />
              </FavoritesProvider>
            </NotificationProvider>
          </SocketProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>,
);
