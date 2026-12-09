import { useState } from 'react'
import { X } from 'lucide-react'
import Grid from './Grid.jsx'
import { useAssistant } from '../../context/AssistantContext.jsx'

const KEY = 'meetgrid:grid-bubble-closed'

const wasClosed = () => {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}
const remember = () => {
  try { localStorage.setItem(KEY, '1') } catch { /* хранилище недоступно: облачко просто появится снова */ }
}

// Блок на главной: Грид и облачко «Помочь с выбором?». Крестик прячет облачко, но не Грида
export default function GridIntro () {
  const { openChat } = useAssistant()
  const [closed, setClosed] = useState(wasClosed)

  const close = () => { remember(); setClosed(true) }

  return (
    <section className='grid-intro' aria-label='Помощник Грид'>
      <Grid size={104} state={closed ? 'idle' : 'greet'} />
      {closed
        ? <button type='button' className='btn btn--secondary' onClick={(e) => openChat('home', e.currentTarget)}>Спросить Грида</button>
        : (
            <div className='grid-intro__bubble'>
              <p>Помочь с выбором?</p>
              <button type='button' className='btn btn--primary' onClick={(e) => openChat('home', e.currentTarget)}>Да, давай</button>
              <button type='button' className='btn btn--quiet btn--icon btn--sm' aria-label='Скрыть подсказку' onClick={close}><X size={18} aria-hidden='true' /></button>
            </div>
          )}
    </section>
  )
}
