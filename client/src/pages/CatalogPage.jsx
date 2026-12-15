import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarX2 } from 'lucide-react'
import { useFetch } from '../hooks/useFetch.js'
import { useDebounce } from '../hooks/useDebounce.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { eventsApi } from '../api/index.js'
import AskGridButton from '../components/assistant/AskGridButton.jsx'
import EventRow, { EventRowSkeleton } from '../components/events/EventCard.jsx'
import EventFilters from '../components/events/EventFilters.jsx'
import { periodRange } from '../utils/period.js'
import { EmptyState, ErrorState, Pagination } from '../components/ui/index.jsx'
import { plural } from '../utils/format.js'

const FILTER_KEYS = ['search', 'type', 'category', 'city', 'online', 'when', 'period', 'from', 'to', 'sort', 'page']

// Каталог: параметры фильтров хранятся в URL (useSearchParams), поиск – с задержкой (debounce)
export default function CatalogPage () {
  useDocumentTitle('Мероприятия')
  const [params, setParams] = useSearchParams()
  const values = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || '']))
  const [search, setSearch] = useState(values.search)
  const debouncedSearch = useDebounce(search, 400)

  // введенный текст попадает в URL через 400 мс после последнего нажатия
  useEffect(() => {
    if (debouncedSearch !== values.search) update('search', debouncedSearch)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- эффект должен срабатывать только при изменении текста поиска, update и values берутся актуальные
  }, [debouncedSearch])

  function update (key, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value); else next.delete(key)
    if (key !== 'page') next.delete('page')
    setParams(next, { replace: key === 'search' })
  }

  const { period, from, to, ...rest } = values
  // from/to из ссылки главной (YYYY-MM-DD) – границы суток по местному времени; период из списка имеет приоритет
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`).toISOString() : '')
  const range = period ? periodRange(period) : { from: day(from), to: day(to) }
  const query = Object.fromEntries(Object.entries({ ...rest, ...range, limit: 12 }).filter(([, v]) => v))
  const { data, loading, error, reload } = useFetch((signal) => eventsApi.list(query, signal), [params.toString()])

  return (
    <div className='container page'>
      <section className='page-hero page-hero--catalog'>
        <div className='page-hero__row'>
          <h1 className='display-title'>Афиша</h1>
          <div className='page-hero__tools'>
            {data && <p aria-live='polite'>Найдено {data.meta.total} {plural(data.meta.total, ['мероприятие', 'мероприятия', 'мероприятий'])}</p>}
            <AskGridButton />
          </div>
        </div>
        <EventFilters
          values={values}
          search={search}
          onSearch={setSearch}
          onChange={update}
          onReset={() => { setSearch(''); setParams({}) }}
        />
      </section>

      {error && <ErrorState message={error} onRetry={reload} />}
      {!error && (
        <div className={`ev-grid ${loading && data ? 'is-loading' : ''}`}>
          {loading && !data && Array.from({ length: 6 }, (_, i) => <EventRowSkeleton key={i} />)}
          {data?.data.map((e) => <EventRow key={e.id} event={e} />)}
        </div>
      )}
      {data && data.data.length === 0 && !loading && (
        <EmptyState icon={CalendarX2} title='Ничего не найдено' text='Попробуйте изменить фильтры или поисковый запрос.' />
      )}
      {data && (
        <Pagination page={data.meta.page} pages={data.meta.pages} onChange={(p) => { update('page', String(p)); window.scrollTo({ top: 0, behavior: 'smooth' }) }} />
      )}
    </div>
  )
}
