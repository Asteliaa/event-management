import { useEffect } from 'react'

export function useDocumentTitle (title) {
  useEffect(() => {
    document.title = title ? `${title} | MeetGrid` : 'MeetGrid — афиша мероприятий с билетами и напоминаниями'
  }, [title])
}
