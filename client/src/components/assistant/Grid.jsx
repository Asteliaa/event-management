import { useEffect, useState } from 'react'
import { GRID_STATES } from './gridStates.js'

// Пингвин Грид: плоский векторный персонаж без растровых файлов.
// Состояния (проп state): idle, greet, thinking, found, empty. Позы и анимации заданы в styles/grid.css.

// Рисунок QR на бейдже: 1 — тёмная клетка
const QR = ['1110111', '1010101', '1110111', '0001000', '1101011', '0111010', '1010111']

function reducedMotion () {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

export default function Grid ({ state = 'idle', size = 96, className = '' }) {
  const current = GRID_STATES.includes(state) ? state : 'idle'
  const [blink, setBlink] = useState(false)

  // Моргание раз в несколько секунд, только в покое и без запрета на анимации
  useEffect(() => {
    if (current !== 'idle' || reducedMotion()) return undefined
    let timer
    let off
    const schedule = () => {
      timer = setTimeout(() => {
        setBlink(true)
        off = setTimeout(() => { setBlink(false); schedule() }, 250)
      }, 3000 + Math.random() * 2500)
    }
    schedule()
    return () => { clearTimeout(timer); clearTimeout(off); setBlink(false) }
  }, [current])

  return (
    <svg
      className={`grid-mascot grid-mascot--${current}${blink ? ' is-blink' : ''} ${className}`.trim()}
      data-state={current}
      width={size}
      height={Math.round(size * 7 / 6)}
      viewBox='0 0 120 140'
      role='img'
      aria-label='Пингвин Грид'
    >
      {/* лапы */}
      <g className='gm-feet'>
        <ellipse cx='42' cy='134' rx='10' ry='4' />
        <ellipse cx='68' cy='134' rx='10' ry='4' />
      </g>
      <g className='gm-body'>
        {/* крылья */}
        <path className='gm-wing gm-wing--l' d='M40 58 C30 72 28 94 32 108 C37 103 41 84 44 68 Z' />
        <path className='gm-wing gm-wing--r' d='M70 58 C80 72 82 94 78 108 C73 103 69 84 66 68 Z' />
        {/* туловище и голова */}
        <path className='gm-black' d='M55 20 C42 20 38 30 38 40 C38 46 40 50 41 53 C36 70 36 100 42 126 C46 132 64 132 68 126 C74 100 74 70 69 53 C70 50 72 46 72 40 C72 30 68 20 55 20 Z' />
        {/* белое брюшко и лицо */}
        <path className='gm-white' d='M55 60 C47 62 45 82 47 104 C49 118 61 118 63 104 C65 82 63 62 55 60 Z' />
        <g className='gm-face'>
          <path className='gm-white' d='M55 28 C47 28 43 33 43 39 C43 45 48 49 55 49 C62 49 67 45 67 39 C67 33 63 28 55 28 Z' />
          <g className='gm-eyes'>
            <circle cx='50' cy='37' r='2.6' />
            <circle cx='60' cy='37' r='2.6' />
          </g>
          <path className='gm-beak' d='M52 42 L58 42 L55 47 Z' />
        </g>
        {/* ленточка и бейдж участника: единственная цветная деталь */}
        <path className='gm-ribbon' d='M47 52 L55 66 L63 52' />
        <g className='gm-badge'>
          <rect x='45' y='66' width='20' height='26' rx='3' />
          <g className='gm-qr'>
            {QR.map((row, y) => row.split('').map((c, x) => (c === '1'
              ? <rect key={`${x}-${y}`} x={47.5 + x * 2.2} y={71 + y * 2.2} width='1.8' height='1.8' />
              : null)))}
          </g>
        </g>
      </g>
      {/* три точки рядом, пока идёт запрос */}
      <g className='gm-dots'>
        <circle cx='88' cy='24' r='2.6' />
        <circle cx='98' cy='24' r='2.6' />
        <circle cx='108' cy='24' r='2.6' />
      </g>
    </svg>
  )
}
