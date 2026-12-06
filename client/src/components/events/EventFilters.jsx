import { Search } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { categoriesApi, eventsApi } from '../../api/index.js';
import { TYPE_LABELS } from '../../utils/format.js';

export const PERIODS = [
  { value: '', label: 'Любой период' },
  { value: 'week', label: 'Эта неделя' },
  { value: 'next-week', label: 'Следующая неделя' },
  { value: 'month', label: 'Этот месяц' },
];

// Границы периода для параметров from/to запроса (понедельник – воскресенье, локальное время)
export function periodRange(period, now = new Date()) {
  if (!period) return {};
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = new Date(day);
  monday.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  let from;
  let to;
  if (period === 'week') { from = day; to = new Date(monday); to.setDate(monday.getDate() + 7); }
  else if (period === 'next-week') { from = new Date(monday); from.setDate(monday.getDate() + 7); to = new Date(from); to.setDate(from.getDate() + 7); }
  else if (period === 'month') { from = day; to = new Date(day.getFullYear(), day.getMonth() + 1, 1); }
  else return {};
  return { from: from.toISOString(), to: to.toISOString() };
}

function Pill({ active, onClick, children }) {
  return <button type="button" className={active ? 'is-active' : ''} aria-pressed={active} onClick={onClick}>{children}</button>;
}

// Панель фильтров афиши в голубой шапке страницы. Значения хранятся в адресной строке (?type=webinar&page=2),
// поэтому ссылкой на отфильтрованный список можно поделиться
export default function EventFilters({ values, search, onSearch, onChange, onReset }) {
  const { data: categories } = useFetch(() => categoriesApi.list(), []);
  const { data: cities } = useFetch(() => eventsApi.cities(), []);
  const when = values.when || 'upcoming';
  const active = ['type', 'category', 'city', 'online', 'period', 'search'].some((k) => values[k]) || when !== 'upcoming';

  return (
    <div className="filters" role="search">
      <div className="filters__top">
        <label className="filters__search">
          <Search size={18} aria-hidden="true" />
          <input type="search" placeholder="Название, описание или тег" value={search} onChange={(e) => onSearch(e.target.value)} aria-label="Поиск" maxLength={100} />
        </label>
        <select value={values.category || ''} onChange={(e) => onChange('category', e.target.value)} aria-label="Категория">
          <option value="">Все категории</option>
          {categories?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.eventsCount})</option>)}
        </select>
        <select value={values.city || ''} onChange={(e) => onChange('city', e.target.value)} aria-label="Город">
          <option value="">Все города</option>
          {cities?.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={values.period || ''} onChange={(e) => onChange('period', e.target.value)} aria-label="Период">
          {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
        <select value={values.sort || 'date'} onChange={(e) => onChange('sort', e.target.value)} aria-label="Сортировка">
          <option value="date">По дате</option>
          <option value="-date">Сначала поздние</option>
          <option value="popular">Популярные</option>
          <option value="new">Новые</option>
        </select>
      </div>
      <div className="filters__pills">
        <div className="pills" role="group" aria-label="Формат">
          <Pill active={!values.type} onClick={() => onChange('type', '')}>Все форматы</Pill>
          {Object.entries(TYPE_LABELS).map(([v, l]) => (
            <Pill key={v} active={values.type === v} onClick={() => onChange('type', v)}>{l === 'Встреча' ? 'Встречи' : l === 'Вебинар' ? 'Вебинары' : 'Конференции'}</Pill>
          ))}
        </div>
        <div className="pills" role="group" aria-label="Когда и где">
          <Pill active={when === 'upcoming'} onClick={() => onChange('when', 'upcoming')}>Предстоящие</Pill>
          <Pill active={when === 'past'} onClick={() => onChange('when', 'past')}>Прошедшие</Pill>
          <span className="pills__sep" aria-hidden="true" />
          <Pill active={values.online === 'true'} onClick={() => onChange('online', values.online === 'true' ? '' : 'true')}>Только онлайн</Pill>
          <Pill active={values.online === 'false'} onClick={() => onChange('online', values.online === 'false' ? '' : 'false')}>Только офлайн</Pill>
          {active && <button type="button" className="filters__reset" onClick={onReset}>Сбросить</button>}
        </div>
      </div>
    </div>
  );
}
