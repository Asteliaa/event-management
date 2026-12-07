import { Heart } from 'lucide-react'
import { useFetch } from '../../hooks/useFetch.js'
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js'
import { authApi } from '../../api/index.js'
import EventRow from '../../components/events/EventCard.jsx'
import { EmptyState, ErrorState, Spinner } from '../../components/ui/index.jsx'

export default function MyFavorites () {
  useDocumentTitle('Избранное')
  const { data, loading, error, reload } = useFetch(() => authApi.favorites(), [])
  if (loading && !data) return <Spinner />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data.length) return <EmptyState icon={Heart} title='В избранном пусто' text='Нажмите «В избранное» на странице мероприятия.' />
  return <div className='agenda'>{data.map((e) => <EventRow key={e.id} event={e} />)}</div>
}
