import { safeHref } from '../../utils/safeHref.js'

export default function EventCover ({ event }) {
  const src = safeHref(event.coverUrl)
  if (!src) return null
  return <img className='cover-img' src={src} alt='' loading='lazy' />
}
