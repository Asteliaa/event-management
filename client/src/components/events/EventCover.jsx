import { safeHref } from '../../utils/safeHref.js'

// Обложка показывается, только если организатор указал https-ссылку на изображение
export default function EventCover ({ event }) {
  const src = safeHref(event.coverUrl)
  if (!src) return null
  return <img className='cover-img' src={src} alt='' loading='lazy' />
}
