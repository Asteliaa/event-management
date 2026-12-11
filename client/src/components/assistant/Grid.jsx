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
      height={size}
      viewBox='0 0 120 120'
      role='img'
      aria-label='Кот Грид'
    >
      {/* хвост: кончик выглядывает справа; в found поднимается трубой */}
      <g className='gm-tail gm-tail--up'>
        <path className='gm-edge' d='M92 118 C114 116 112 82 104 62' />
        <path d='M92 118 C114 116 112 82 104 62' />
      </g>
      <g className='gm-tail gm-tail--wrap'>
        <path className='gm-edge' d='M92 118 C102 118 108 112 107 104' />
        <path d='M92 118 C102 118 108 112 107 104' />
        <g className='gm-tail-tip'>
          <path className='gm-edge' d='M107 104 C106.5 100 104.5 97 102 96' />
          <path d='M107 104 C106.5 100 104.5 97 102 96' />
        </g>
      </g>
      {/* поднятая лапа: показывается в greet */}
      <g className='gm-paw'>
        <rect className='gm-dark' x='95' y='84' width='11' height='36' rx='5.5' />
        <ellipse className='gm-light' cx='100.5' cy='84' rx='7' ry='6' />
      </g>
      {/* ушки */}
      <g className='gm-ear gm-ear--l'><path className='gm-dark' d='M26 52 L28 14 L52 34 Z' /></g>
      <g className='gm-ear gm-ear--r'><path className='gm-dark' d='M94 52 L92 14 L68 34 Z' /></g>
      {/* плечи и светлая грудка */}
      <path className='gm-dark' d='M24 120 C24 100 40 92 60 92 C80 92 96 100 96 120 Z' />
      <path className='gm-light' d='M60 94 C52 96 48 108 50 120 L70 120 C72 108 68 96 60 94 Z' />
      {/* голова и мордочка */}
      <ellipse className='gm-dark' cx='60' cy='60' rx='36' ry='30' />
      <ellipse className='gm-light' cx='60' cy='70' rx='17' ry='12' />
      <g className='gm-face'>
        <g className='gm-eyes'>
          <ellipse className='gm-eye' cx='47' cy='56' rx='5' ry='5.6' />
          <ellipse className='gm-eye' cx='73' cy='56' rx='5' ry='5.6' />
          <g className='gm-pupils'>
            <ellipse className='gm-pupil' cx='47' cy='56' rx='2' ry='4.4' />
            <ellipse className='gm-pupil' cx='73' cy='56' rx='2' ry='4.4' />
          </g>
        </g>
        <path className='gm-nose' d='M56 65 L64 65 L60 69.5 Z' />
        <path className='gm-mouth' d='M54 74 Q57 77.5 60 73 Q63 77.5 66 74' />
      </g>
      {/* ошейник и жетон-билет: единственная цветная деталь */}
      <path className='gm-collar' d='M32 94 Q60 108 88 94' />
      <g className='gm-badge'>
        <rect x='50' y='99' width='20' height='19' rx='3' />
        <g className='gm-qr'>
          {QR.map((row, y) => row.split('').map((c, x) => (c === '1'
            ? <rect key={`${x}-${y}`} x={55 + x * 2} y={103 + y * 2} width='1.7' height='1.7' />
            : null)))}
        </g>
      </g>
      {/* три точки рядом, пока идёт запрос */}
      <g className='gm-dots'>
        <circle cx='100' cy='14' r='2.6' />
        <circle cx='108' cy='14' r='2.6' />
        <circle cx='116' cy='14' r='2.6' />
      </g>
    </svg>
  )
}
