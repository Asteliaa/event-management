import Grid from './Grid.jsx'
import { useAssistant } from '../../context/AssistantContext.jsx'

// Кнопка «Спросить Грида» в шапке каталога
export default function AskGridButton () {
  const { openChat } = useAssistant()
  return (
    <button type='button' className='btn btn--secondary ask-grid' onClick={(e) => openChat('catalog', e.currentTarget)}>
      <Grid size={24} />
      <span>Спросить Грида</span>
    </button>
  )
}
