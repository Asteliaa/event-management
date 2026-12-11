import { useEffect, useState } from 'react'
import { GRID_STATES } from './gridStates.js'

// Кот Грид: плоский векторный персонаж без растровых файлов.
// Состояния (проп state): idle, greet, thinking, found, empty. Позы и анимации заданы в styles/grid.css.

// Рисунок QR на бейдже: 1 — тёмная клетка
const QR = ['11101', '10101', '11101', '00100', '10111']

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
      aria-label='Кот Грид'
    >
      {/* хвост трубой: виден только в состоянии found */}
      <g className='gm-tail gm-tail--up'>
        <path className='gm-edge' d='M82 122 C102 120 100 90 92 70' />
        <path d='M82 122 C102 120 100 90 92 70' />
      </g>
      {/* ушки */}
      <g className='gm-ear gm-ear--l'><path className='gm-dark' d='M39 32 L41 8 L57 22 Z' /></g>
      <g className='gm-ear gm-ear--r'><path className='gm-dark' d='M81 32 L79 8 L63 22 Z' /></g>
      {/* задние лапы и туловище */}
      <ellipse className='gm-dark' cx='43' cy='118' rx='12' ry='12' />
      <ellipse className='gm-dark' cx='77' cy='118' rx='12' ry='12' />
      <path className='gm-dark' d='M44 54 C36 80 34 110 40 128 L80 128 C86 110 84 80 76 54 Z' />
      {/* светлая грудка */}
      <path className='gm-light' d='M60 56 C52 60 50 84 52 108 C54 124 66 124 68 108 C70 84 68 60 60 56 Z' />
      {/* голова и мордочка */}
      <ellipse className='gm-dark' cx='60' cy='38' rx='22' ry='18' />
      <ellipse className='gm-light' cx='60' cy='43' rx='12' ry='9' />
      <g className='gm-face'>
        <g className='gm-eyes'>
          <ellipse className='gm-eye' cx='51' cy='34' rx='3.4' ry='3.8' />
          <ellipse className='gm-eye' cx='69' cy='34' rx='3.4' ry='3.8' />
          <g className='gm-pupils'>
            <ellipse className='gm-pupil' cx='51' cy='34' rx='1.4' ry='3' />
            <ellipse className='gm-pupil' cx='69' cy='34' rx='1.4' ry='3' />
          </g>
        </g>
        <path className='gm-nose' d='M57.5 40 L62.5 40 L60 43 Z' />
        <path className='gm-mouth' d='M55.5 46 Q58 48.5 60 45 Q62 48.5 64.5 46' />
      </g>
      {/* передние лапы; правая поднимается в greet */}
      <g className='gm-leg gm-leg--l'>
        <rect className='gm-dark' x='47' y='84' width='9' height='44' rx='4.5' />
        <ellipse className='gm-light' cx='51.5' cy='129' rx='6' ry='4.5' />
      </g>
      <g className='gm-leg gm-leg--r'>
        <rect className='gm-dark' x='64' y='84' width='9' height='44' rx='4.5' />
        <ellipse className='gm-light' cx='68.5' cy='129' rx='6' ry='4.5' />
      </g>
      {/* ошейник и жетон-билет: единственная цветная деталь */}
      <path className='gm-collar' d='M45 55 Q60 67 75 55' />
      <g className='gm-badge'>
        <rect x='52' y='64' width='16' height='20' rx='3' />
        <g className='gm-qr'>
          {QR.map((row, y) => row.split('').map((c, x) => (c === '1'
            ? <rect key={`${x}-${y}`} x={55 + x * 2} y={69 + y * 2} width='1.7' height='1.7' />
            : null)))}
        </g>
      </g>
      {/* хвост вокруг лап; кончик покачивается */}
      <g className='gm-tail gm-tail--wrap'>
        <path className='gm-edge' d='M80 126 C92 134 76 138 54 136' />
        <path d='M80 126 C92 134 76 138 54 136' />
        <g className='gm-tail-tip'>
          <path className='gm-edge' d='M54 136 C48 136 44 134 42 131' />
          <path d='M54 136 C48 136 44 134 42 131' />
        </g>
      </g>
      {/* три точки рядом, пока идёт запрос */}
      <g className='gm-dots'>
        <circle cx='92' cy='22' r='2.6' />
        <circle cx='102' cy='22' r='2.6' />
        <circle cx='112' cy='22' r='2.6' />
      </g>
    </svg>
  )
}
