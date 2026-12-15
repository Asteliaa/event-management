// Афиша мероприятия: рисуется на клиенте по id, формату и тегам, ничего не хранится.
// Одно и то же мероприятие всегда получает одну и ту же афишу, у другого мероприятия она другая.
// Если организатор указал свою https-обложку (coverUrl), показывается она.
import { safeHref } from '../../utils/safeHref.js'

const FORMAT_VAR = { conference: 'conf', webinar: 'web', meeting: 'meet' }
const FORMATS = ['conference', 'webinar', 'meeting']

function hashString (text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

// Детерминированный генератор чисел (mulberry32)
function rng (seed) {
  let a = seed
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const fill = (name) => ({ fill: `var(--${name})` })

function posterShapes ({ id, type, tags = [] }) {
  const own = FORMAT_VAR[type] ? type : 'conference'
  const rand = rng(hashString(`${id}|${own}|${[...tags].sort().join(',')}`))
  // второй цвет афиши – один из двух других форматов, третий – чернила
  const others = FORMATS.filter((f) => f !== own)
  const second = FORMAT_VAR[others[Math.floor(rand() * 2)]]
  const main = FORMAT_VAR[own]
  const shapes = []

  if (own === 'conference') {
    // сетка 40 px (клетки), часть закрашена, часть – в рамке; сетка уходит за правый край
    const cell = 32
    const ox = Math.floor(rand() * 4) * 8 - 16
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 11; col += 1) {
        const roll = rand()
        const x = ox + 120 + col * cell
        const y = row * cell
        if (roll < 0.34) shapes.push({ k: 'rect', x, y, w: cell, h: cell, style: fill(main) })
        else if (roll < 0.5) shapes.push({ k: 'rect', x, y, w: cell, h: cell, style: fill(second) })
        else if (roll < 0.6) shapes.push({ k: 'rect', x: x + 6, y: y + 6, w: cell - 12, h: cell - 12, style: fill('ink') })
      }
    }
  } else if (own === 'webinar') {
    // «эфир»: столбики разной высоты, как звуковая дорожка, и один круг-«лампочка» эфира
    const bar = 14
    const gap = 6
    const count = 15
    const x0 = 24 + Math.floor(rand() * 4) * 8
    for (let i = 0; i < count; i += 1) {
      const h = 16 + Math.floor(rand() * 9) * 8
      const pick = rand()
      shapes.push({ k: 'rect', x: x0 + i * (bar + gap), y: 96 - h, w: bar, h, rx: 7, style: pick < 0.62 ? fill(main) : pick < 0.88 ? fill(second) : fill('ink') })
    }
    shapes.push({ k: 'circle', cx: x0 + Math.floor(rand() * count) * (bar + gap) + bar / 2, cy: 18, r: 9, style: fill('ink') })
  } else {
    // встреча: пересекающиеся круги-«люди»
    const count = 4 + Math.floor(rand() * 3)
    for (let i = 0; i < count; i += 1) {
      const r = 22 + Math.floor(rand() * 4) * 8
      const cx = 40 + (i * 260) / count + Math.floor(rand() * 3) * 8
      const cy = 16 + Math.floor(rand() * 6) * 14
      shapes.push({ k: 'circle', cx, cy, r, style: i % 3 === 2 ? fill('ink') : i % 2 ? fill(main) : fill(second) })
    }
  }
  return shapes
}

export default function Poster ({ event, className = '', generatedOnly = false }) {
  const cover = generatedOnly ? null : safeHref(event.coverUrl)
  if (cover) return <span className={`poster poster--img ${className}`} aria-hidden='true'><img src={cover} alt='' loading='lazy' /></span>
  const tags = Array.isArray(event.tags) ? event.tags : []
  const shapes = posterShapes({ id: event.id, type: event.type, tags })
  return (
    <span className={`poster poster--${event.type} ${className}`} aria-hidden='true'>
      <svg viewBox='0 0 320 96' preserveAspectRatio='xMaxYMid slice' focusable='false'>
        {shapes.map((s, i) => (s.k === 'rect'
          ? <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.rx} style={s.style} />
          : <circle key={i} cx={s.cx} cy={s.cy} r={s.r} style={s.style} />))}
      </svg>
    </span>
  )
}
