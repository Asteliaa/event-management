import { useEffect } from 'react';

// Заголовок вкладки браузера для каждой страницы
export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} | MeetGrid` : 'MeetGrid — афиша мероприятий с билетами и напоминаниями';
  }, [title]);
}
