import { useEffect, useState } from 'react'
import { GRID_STATES } from './gridStates.js'

// Кот Грид: плоский векторный персонаж без растровых файлов.
// Состояния (проп state): idle, greet, thinking, found, empty. Позы и анимации заданы в styles/grid.css.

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
      <g className='gm-head'>
        {/* ушки */}
        <g className='gm-ear gm-ear--l'><path className='gm-dark' d='M26 50 L28 12 L52 32 Z' /></g>
        <g className='gm-ear gm-ear--r'><path className='gm-dark' d='M94 50 L92 12 L68 32 Z' /></g>
        {/* голова и мордочка */}
        <ellipse className='gm-dark' cx='60' cy='58' rx='37' ry='31' />
        <ellipse className='gm-light' cx='60' cy='69' rx='17' ry='12' />
        <g className='gm-face'>
          <g className='gm-eyes'>
            <ellipse className='gm-eye' cx='46' cy='54' rx='5.5' ry='6' />
            <ellipse className='gm-eye' cx='74' cy='54' rx='5.5' ry='6' />
            <g className='gm-pupils'>
              <ellipse className='gm-pupil' cx='46' cy='54' rx='2.2' ry='4.8' />
              <ellipse className='gm-pupil' cx='74' cy='54' rx='2.2' ry='4.8' />
            </g>
          </g>
          <path className='gm-nose' d='M56 63 L64 63 L60 68 Z' />
          <path className='gm-mouth' d='M54 73 Q57 76.5 60 72 Q63 76.5 66 73' />
        </g>
      </g>
      {/* ошейник и жетон: единственная цветная деталь */}
      <path className='gm-collar' d='M33 84 Q60 102 87 84' />
      <rect className='gm-badge' x='51' y='95' width='18' height='14' rx='3' />
      {/* три точки рядом, пока идёт запрос */}
      <g className='gm-dots'>
        <circle cx='100' cy='12' r='2.6' />
        <circle cx='108' cy='12' r='2.6' />
        <circle cx='116' cy='12' r='2.6' />
      </g>
    </svg>
  )
}
