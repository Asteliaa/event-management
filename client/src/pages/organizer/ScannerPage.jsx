import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft, Camera, CameraOff } from 'lucide-react'
import jsQR from 'jsqr'
import { eventsApi } from '../../api/index.js'
import { getErrorMessage } from '../../api/client.js'
import { useSocket } from '../../context/SocketContext.jsx'
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js'
import { ErrorState, Spinner } from '../../components/ui/index.jsx'
import { formatDateTime } from '../../utils/format.js'
import { track } from '../../analytics/plausible.js'

// Пауза между распознаваниями кадров и защита от повторной отправки того же кода
const SCAN_INTERVAL_MS = 250
const SAME_CODE_PAUSE_MS = 3000

// Распознавание QR-кода в кадре видео: встроенный BarcodeDetector (Chrome, Edge, Android),
// если его нет – библиотека jsQR по пикселям кадра на canvas
async function createDecoder () {
  if ('BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats()
      if (formats.includes('qr_code')) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
        return {
          name: 'BarcodeDetector',
          decode: async (video) => (await detector.detect(video))[0]?.rawValue ?? null,
        }
      }
    } catch {
      // переход на jsQR
    }
  }
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  return {
    name: 'jsQR',
    decode: async (video) => {
      if (!video.videoWidth) return null
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      ctx.drawImage(video, 0, 0)
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
      return jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' })?.data ?? null
    },
  }
}

// Результат отметки: впущен, уже отмечен, отказ с причиной
function ResultView ({ result }) {
  if (!result) return <p className='muted'>Наведите камеру на QR-код билета или введите код вручную.</p>
  if (result.kind === 'admitted') {
    return <p className='notice notice--success'><strong>Впущен:</strong> {result.name}. Пришло {result.arrived} из {result.registered}.</p>
  }
  if (result.kind === 'already') {
    return <p className='notice'><strong>Уже отмечен:</strong> {result.name}, первая отметка {formatDateTime(result.at)}.</p>
  }
  return <p className='notice notice--danger'><strong>Отказ:</strong> {result.reason}</p>
}

// Экран «Сканер» организатора: камера, ручной ввод, результат, живой счетчик и список пришедших.
// Функциональный экран без собственного оформления (дизайн внедряется отдельно)
export default function ScannerPage () {
  const { id } = useParams()
  const { socket } = useSocket()
  const [summary, setSummary] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [result, setResult] = useState(null)
  const [manual, setManual] = useState('')
  const [busy, setBusy] = useState(false)
  const [camera, setCamera] = useState({ on: false, error: null, decoder: null })
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const lastRef = useRef({ code: null, at: 0 })
  const busyRef = useRef(false)
  useDocumentTitle('Сканер билетов')

  const load = useCallback(async () => {
    try {
      setSummary(await eventsApi.checkInSummary(id))
      setLoadError(null)
    } catch (err) {
      setLoadError(getErrorMessage(err))
    }
  }, [id])
  useEffect(() => {
    let alive = true
    eventsApi.checkInSummary(id)
      .then((data) => { if (alive) { setSummary(data); setLoadError(null) } })
      .catch((err) => { if (alive) setLoadError(getErrorMessage(err)) })
    return () => { alive = false }
  }, [id])

  // Живой счетчик: отметки с других сканеров и экземпляров приходят событием checkin:new
  useEffect(() => {
    if (!socket) return undefined
    const onCheckIn = (p) => {
      if (String(p.eventId) !== String(id)) return
      setSummary((s) => s && ({
        ...s,
        arrived: p.arrived,
        registered: p.registered,
        list: s.list.some((x) => x.registration === p.registration)
          ? s.list
          : [{ registration: p.registration, participant: p.participant, checkedInAt: p.checkedInAt }, ...s.list],
      }))
    }
    socket.on('checkin:new', onCheckIn)
    // после переподключения сокета сводка перечитывается: события за время разрыва не потеряются
    socket.on('connect', load)
    return () => {
      socket.off('checkin:new', onCheckIn)
      socket.off('connect', load)
    }
  }, [socket, id, load])

  const submit = useCallback(async (code, method = 'camera') => {
    const token = code.trim()
    if (!token || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      const r = await eventsApi.checkIn(id, token, method)
      setResult(r.alreadyCheckedIn
        ? { kind: 'already', name: r.participant.name, at: r.checkedInAt }
        : { kind: 'admitted', name: r.participant.name, arrived: r.arrived, registered: r.registered })
      setSummary((s) => s && ({ ...s, arrived: r.arrived, registered: r.registered }))
      if (!r.alreadyCheckedIn) {
        // аналитика: успешный чек-ин (только id мероприятия, без данных участника)
        track('Check In', { eventId: id })
        load()
      }
    } catch (err) {
      setResult({ kind: 'refused', reason: getErrorMessage(err) })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [id, load])

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setCamera((c) => ({ ...c, on: false }))
  }, [])

  async function startCamera () {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      streamRef.current = stream
      videoRef.current.srcObject = stream
      await videoRef.current.play()
      setCamera({ on: true, error: null, decoder: await createDecoder() })
    } catch (err) {
      setCamera({ on: false, error: `Камера недоступна: ${err.message}. Введите код вручную.`, decoder: null })
    }
  }

  // Цикл распознавания, пока камера включена
  useEffect(() => {
    if (!camera.on || !camera.decoder) return undefined
    let stopped = false
    const timer = setInterval(async () => {
      if (stopped || busyRef.current || !videoRef.current) return
      const code = await camera.decoder.decode(videoRef.current).catch(() => null)
      if (!code) return
      const now = Date.now()
      if (code === lastRef.current.code && now - lastRef.current.at < SAME_CODE_PAUSE_MS) return
      lastRef.current = { code, at: now }
      submit(code)
    }, SCAN_INTERVAL_MS)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [camera.on, camera.decoder, submit])

  useEffect(() => stopCamera, [stopCamera])

  if (loadError) return <div className='container page'><ErrorState message={loadError} onRetry={load} /></div>
  if (!summary) return <Spinner />

  return (
    <div className='container page'>
      <p><Link to='/organizer' className='link-btn'><ArrowLeft size={16} /> Мои мероприятия</Link></p>
      <h1>Сканер: {summary.event.title}</h1>
      <p><strong>Пришло {summary.arrived} из {summary.registered}</strong></p>
      {summary.window.opensAt && (
        <p className='muted small'>Отметка открыта с {formatDateTime(summary.window.opensAt)} до {formatDateTime(summary.window.closesAt)}.</p>
      )}

      <section className='card panel'>
        <div className='row'>
          {camera.on
            ? <button type='button' className='btn btn--soft' onClick={stopCamera}><CameraOff size={16} /> Выключить камеру</button>
            : <button type='button' className='btn btn--primary' onClick={startCamera}><Camera size={16} /> Включить камеру</button>}
          {camera.decoder && <small className='muted'>Распознавание: {camera.decoder.name}</small>}
        </div>
        {camera.error && <p className='notice notice--danger'>{camera.error}</p>}
        <video ref={videoRef} muted playsInline style={{ width: '100%', maxWidth: 480, display: camera.on ? 'block' : 'none' }} />
        <form className='form' onSubmit={(e) => { e.preventDefault(); submit(manual, 'manual'); setManual('') }}>
          <label htmlFor='ticket-code'>Код билета вручную</label>
          <div className='row'>
            <input id='ticket-code' value={manual} onChange={(e) => setManual(e.target.value)} placeholder='EH1.…' autoComplete='off' />
            <button type='submit' className='btn btn--primary' disabled={busy || !manual.trim()}>Отметить</button>
          </div>
        </form>
        <div aria-live='polite'><ResultView result={result} /></div>
      </section>

      <section className='card panel'>
        <h2 className='panel__title'>Пришедшие ({summary.list.length})</h2>
        {summary.list.length === 0 && <p className='muted'>Пока никто не отмечен.</p>}
        <ol>
          {summary.list.map((x) => (
            <li key={x.registration}>{x.participant.name} – {formatDateTime(x.checkedInAt)}</li>
          ))}
        </ol>
      </section>
    </div>
  )
}
