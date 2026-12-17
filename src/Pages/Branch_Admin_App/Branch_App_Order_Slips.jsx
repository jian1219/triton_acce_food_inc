import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle2, ChevronLeft, ChevronRight, Download, ImagePlus, Images, Loader2, RotateCcw, Trash2, X } from 'lucide-react'
import { Alert, Button, cx } from '../../components/ui'
import { useConfirm } from '../../lib/ConfirmationContext'
import { manilaToday } from '../../lib/branchFinance'
import { LIVE } from '../../lib/liveUpdates'
import { Panel, useLoad } from '../Employee_Account/employeeUi'
import { orderSlipApi } from './branchAppData'

/*
  Daily order slip photos. The in-app camera takes many photos in a row; each one is shrunk on
  the phone (sharp enough to read the slip) with a small preview, then saved to the database
  under the chosen date.
*/

const FULL_SIZE = 2000
const FULL_QUALITY = 0.82
const THUMB_SIZE = 360
const THUMB_QUALITY = 0.7

const shiftDay = (dateKey, days) => {
  const date = new Date(`${dateKey}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
const dateLabel = (dateKey, today) => {
  if (dateKey === today) return 'Today'
  if (dateKey === shiftDay(today, -1)) return 'Yesterday'
  return new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })
}
const longDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-PH', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })
const timeLabel = (value) => new Date(value).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(new Error('The photo could not be read.'))
  reader.readAsDataURL(blob)
})

async function drawScaled(blob, maxSide, quality) {
  let source
  let url = null
  try {
    try {
      source = await createImageBitmap(blob, { imageOrientation: 'from-image' })
    } catch {
      url = URL.createObjectURL(blob)
      source = new Image()
      source.src = url
      await source.decode()
    }
    const width = source.width
    const height = source.height
    const scale = Math.min(1, maxSide / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(source, 0, 0, canvas.width, canvas.height)
    const out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!out) throw new Error('The photo could not be prepared.')
    return blobToBase64(out)
  } catch (error) {
    throw new Error(error?.message?.includes('photo') ? error.message : 'This file is not a photo the app can open.')
  } finally {
    source?.close?.()
    if (url) URL.revokeObjectURL(url)
  }
}

async function preparePhoto(blob) {
  const [full, thumb] = await Promise.all([drawScaled(blob, FULL_SIZE, FULL_QUALITY), drawScaled(blob, THUMB_SIZE, THUMB_QUALITY)])
  return { full, thumb }
}

// Full-screen camera that keeps taking photos until "Done".
function SlipCamera({ onDone, onCancel, onFallback }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [shots, setShots] = useState([])
  const [state, setState] = useState('starting')
  const [flash, setFlash] = useState(false)

  useEffect(() => {
    let cancelled = false
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported')
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        })
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => {})
        }
        setState('ready')
      } catch (error) {
        if (!cancelled) setState(error?.name === 'NotAllowedError' ? 'denied' : 'failed')
      }
    }
    start()
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      cancelled = true
      streamRef.current?.getTracks().forEach((track) => track.stop())
      document.body.style.overflow = overflow
    }
  }, [])

  const shoot = () => {
    const video = videoRef.current
    if (!video?.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d').drawImage(video, 0, 0)
    canvas.toBlob((blob) => {
      if (!blob) return
      setShots((list) => [...list, { id: `${Date.now()}-${list.length}`, blob, url: URL.createObjectURL(blob) }])
    }, 'image/jpeg', 0.92)
    setFlash(true)
    window.setTimeout(() => setFlash(false), 120)
    navigator.vibrate?.(20)
  }

  const removeShot = (id) => setShots((list) => {
    const shot = list.find((item) => item.id === id)
    if (shot) URL.revokeObjectURL(shot.url)
    return list.filter((item) => item.id !== id)
  })

  const cancel = () => {
    shots.forEach((shot) => URL.revokeObjectURL(shot.url))
    onCancel()
  }

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="Take order slip photos">
      <div className="flex items-center justify-between px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={cancel} className="rounded-full bg-white/10 p-2" aria-label="Close camera"><X className="size-5" /></button>
        <p className="text-sm font-semibold">{shots.length ? `${shots.length} photo${shots.length === 1 ? '' : 's'}` : 'Order slips'}</p>
        <button type="button" disabled={!shots.length} onClick={() => onDone(shots)}
          className="rounded-full bg-gold-400 px-4 py-1.5 text-sm font-bold text-brand-950 disabled:opacity-40">
          Done
        </button>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted className="size-full object-contain" />
        {flash && <div className="absolute inset-0 bg-white/70" />}
        {state === 'starting' && (
          <p className="absolute inset-0 grid place-items-center text-sm text-white/70"><Loader2 className="size-6 animate-spin" /></p>
        )}
        {(state === 'denied' || state === 'failed') && (
          <div className="absolute inset-0 grid place-items-center p-8 text-center">
            <div className="space-y-4">
              <Camera className="mx-auto size-10 text-white/50" />
              <p className="text-sm text-white/80">
                {state === 'denied'
                  ? 'The camera is blocked for this app. Allow camera access in your phone settings, or use the phone camera instead.'
                  : 'The camera could not start here. Use the phone camera instead.'}
              </p>
              <Button tone="primary" icon={Camera} onClick={onFallback}>Use phone camera</Button>
            </div>
          </div>
        )}
        {state === 'ready' && shots.length === 0 && (
          <p className="pointer-events-none absolute inset-x-0 top-3 text-center text-xs text-white/70">Fit the whole slip in the frame, then tap the button</p>
        )}
      </div>

      {shots.length > 0 && (
        <div className="flex gap-2 overflow-x-auto px-4 py-3">
          {shots.map((shot, index) => (
            <div key={shot.id} className="relative shrink-0">
              <img src={shot.url} alt={`Photo ${index + 1}`} className="size-16 rounded-xl object-cover ring-2 ring-white/30" />
              <button type="button" onClick={() => removeShot(shot.id)} aria-label={`Remove photo ${index + 1}`}
                className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-rose-500 text-white shadow">
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-center pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2">
        <button type="button" onClick={shoot} disabled={state !== 'ready'} aria-label="Take photo"
          className="grid size-20 place-items-center rounded-full border-4 border-white/80 disabled:opacity-40 active:scale-95">
          <span className="size-16 rounded-full bg-white" />
        </button>
      </div>
    </div>
  )
}

// One saved photo, full screen, with previous / next, download and (within 24 hours) delete.
function SlipViewer({ token, photos, index, onIndex, onClose, onDeleted }) {
  const confirm = useConfirm()
  const photo = photos[index]
  const image = useLoad(() => orderSlipApi.get(token, photo.photo_id), [token, photo.photo_id])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const remove = async () => {
    const ok = await confirm({
      title: 'Remove this photo?',
      message: 'The order slip photo will be deleted. You can take it again.',
      confirmLabel: 'Remove',
    })
    if (!ok) return
    setBusy(true)
    setError('')
    try {
      await orderSlipApi.remove(token, photo.photo_id)
      onDeleted()
    } catch (removeError) {
      setError(removeError.message)
      setBusy(false)
    }
  }

  const src = image.data ? `data:${image.data.content_type};base64,${image.data.file_base64}` : `data:image/jpeg;base64,${photo.thumb_base64}`

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="Order slip photo">
      <div className="flex items-center gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2" aria-label="Close"><X className="size-5" /></button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">Photo {index + 1} of {photos.length}</p>
          <p className="truncate text-xs text-white/60">{timeLabel(photo.uploaded_at)}{photo.uploaded_by ? ` · ${photo.uploaded_by}` : ''}</p>
        </div>
        {image.data && (
          <a href={src} download={photo.file_name} className="rounded-full bg-white/10 p-2" aria-label="Download photo"><Download className="size-5" /></a>
        )}
        {photo.can_delete && (
          <button type="button" onClick={remove} disabled={busy} className="rounded-full bg-white/10 p-2 text-rose-300" aria-label="Remove photo">
            {busy ? <Loader2 className="size-5 animate-spin" /> : <Trash2 className="size-5" />}
          </button>
        )}
      </div>
      {error && <p className="mx-4 rounded-xl bg-rose-500/20 px-3 py-2 text-xs text-rose-200">{error}</p>}
      <div className="relative min-h-0 flex-1">
        <img src={src} alt={`Order slip ${index + 1}`} className={cx('size-full object-contain', image.loading && 'blur-sm')} />
        {image.loading && <Loader2 className="absolute left-1/2 top-1/2 size-7 -translate-x-1/2 -translate-y-1/2 animate-spin text-white/80" />}
        {image.error && <p className="absolute inset-x-4 bottom-4 rounded-xl bg-rose-500/20 px-3 py-2 text-center text-xs text-rose-200">{image.error}</p>}
      </div>
      <div className="flex items-center justify-between px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        <button type="button" disabled={index === 0} onClick={() => onIndex(index - 1)} className="rounded-full bg-white/10 p-3 disabled:opacity-30" aria-label="Previous photo"><ChevronLeft className="size-5" /></button>
        <p className="text-xs text-white/60">{photo.can_delete ? 'Can be removed within 24 hours of saving' : 'Saved record'}</p>
        <button type="button" disabled={index >= photos.length - 1} onClick={() => onIndex(index + 1)} className="rounded-full bg-white/10 p-3 disabled:opacity-30" aria-label="Next photo"><ChevronRight className="size-5" /></button>
      </div>
    </div>
  )
}

export default function BranchAppOrderSlips({ token }) {
  const [today] = useState(manilaToday)
  const [slipDate, setSlipDate] = useState(today)
  const [viewDate, setViewDate] = useState(today)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [queue, setQueue] = useState([])
  const [message, setMessage] = useState('')
  const [viewerIndex, setViewerIndex] = useState(null)
  const queueRef = useRef([])
  const pumping = useRef(false)
  const galleryInput = useRef(null)
  const cameraInput = useRef(null)

  const dates = useLoad(() => orderSlipApi.dates(token), [token], { live: [LIVE.orderSlips] })
  const day = useLoad(() => orderSlipApi.list(token, viewDate), [token, viewDate], { live: [LIVE.orderSlips] })
  const photos = day.data ?? []

  const changeQueue = useCallback((update) => {
    queueRef.current = update(queueRef.current)
    setQueue(queueRef.current)
  }, [])
  const setItem = useCallback((id, patch) => changeQueue((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item))), [changeQueue])

  const { reload: reloadDates } = dates
  const { reload: reloadDay } = day
  const pump = useCallback(async () => {
    if (pumping.current) return
    pumping.current = true
    let saved = 0
    let savedDate = null
    try {
      for (;;) {
        const next = queueRef.current.find((item) => item.status === 'waiting')
        if (!next) break
        setItem(next.id, { status: 'saving', error: '' })
        try {
          const { full, thumb } = await preparePhoto(next.blob)
          await orderSlipApi.upload(token, { date: next.date, fileName: next.name, contentType: 'image/jpeg', fileBase64: full, thumbBase64: thumb })
          setItem(next.id, { status: 'saved' })
          saved += 1
          savedDate = next.date
        } catch (error) {
          setItem(next.id, { status: 'failed', error: error.message || 'Could not save this photo.' })
        }
      }
    } finally {
      pumping.current = false
    }
    changeQueue((list) => {
      list.filter((item) => item.status === 'saved').forEach((item) => URL.revokeObjectURL(item.url))
      return list.filter((item) => item.status !== 'saved')
    })
    if (saved) {
      const failed = queueRef.current.length
      setMessage(`${saved} photo${saved === 1 ? '' : 's'} saved for ${longDate(savedDate)}.${failed ? ` ${failed} could not be saved — tap Try again.` : ''}`)
      setViewDate(savedDate)
      reloadDates()
      reloadDay()
    }
  }, [changeQueue, reloadDates, reloadDay, setItem, token])

  const addPhotos = (blobs) => {
    if (!blobs.length) return
    setMessage('')
    const stamp = new Date().toTimeString().slice(0, 8).replaceAll(':', '')
    const added = blobs.map((blob, index) => ({
      id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
      blob,
      url: blob.url ?? URL.createObjectURL(blob),
      date: slipDate,
      name: `order-slip-${slipDate}-${stamp}-${index + 1}.jpg`,
      status: 'waiting',
      error: '',
    }))
    changeQueue((list) => [...list, ...added])
    pump()
  }

  const onCameraDone = (shots) => {
    setCameraOpen(false)
    addPhotos(shots.map((shot) => Object.assign(shot.blob, { url: shot.url })))
  }
  const onFiles = (event) => {
    addPhotos(Array.from(event.target.files ?? []))
    event.target.value = ''
  }
  const retryFailed = () => {
    changeQueue((list) => list.map((item) => (item.status === 'failed' ? { ...item, status: 'waiting', error: '' } : item)))
    pump()
  }
  const dropFailed = () => changeQueue((list) => {
    list.filter((item) => item.status === 'failed').forEach((item) => URL.revokeObjectURL(item.url))
    return list.filter((item) => item.status !== 'failed')
  })

  // Revoke preview URLs still waiting if the screen closes.
  useEffect(() => () => queueRef.current.forEach((item) => URL.revokeObjectURL(item.url)), [])

  const saving = queue.some((item) => item.status === 'waiting' || item.status === 'saving')
  const failedCount = queue.filter((item) => item.status === 'failed').length
  const dateChips = [today, ...(dates.data ?? []).map((row) => row.slip_date).filter((date) => date !== today)]
  const countFor = (date) => (dates.data ?? []).find((row) => row.slip_date === date)?.photo_count ?? 0
  const todayCount = countFor(today)

  return (
    <div className="space-y-4">
      <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gold-100 text-gold-700"><Images className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-slate-900">Daily order slips</p>
            <p className="text-xs text-slate-500">
              {dates.loading ? 'Loading…' : todayCount ? `${todayCount} photo${todayCount === 1 ? '' : 's'} saved today` : 'No photos saved today yet'}
            </p>
          </div>
        </div>

        <label className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
          <span className="text-sm font-medium text-slate-700">Slip date</span>
          <input type="date" value={slipDate} max={today} min={shiftDay(today, -60)} onChange={(event) => setSlipDate(event.target.value || today)}
            className="bg-transparent text-right text-sm font-semibold text-slate-900 outline-none" />
        </label>

        <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
          <button type="button" onClick={() => setCameraOpen(true)}
            className="flex items-center justify-center gap-2 rounded-2xl bg-brand-800 px-4 py-3.5 text-sm font-semibold text-white shadow-sm active:scale-[0.99]">
            <Camera className="size-5 text-gold-300" /> Take photos
          </button>
          <button type="button" onClick={() => galleryInput.current?.click()}
            className="flex items-center justify-center gap-2 rounded-2xl bg-white px-4 py-3.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 active:scale-[0.99]">
            <ImagePlus className="size-5 text-gold-600" /> Gallery
          </button>
        </div>
        <input ref={galleryInput} type="file" accept="image/*" multiple hidden onChange={onFiles} />
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={onFiles} />
        {slipDate !== today && <p className="mt-2 text-xs text-gold-700">New photos will be saved under {longDate(slipDate)}.</p>}
      </section>

      {queue.length > 0 && (
        <Panel title={saving ? 'Saving photos… keep this screen open' : 'Not saved'} action={failedCount > 0 && !saving && (
          <div className="flex gap-2">
            <button type="button" onClick={dropFailed} className="text-xs font-semibold text-slate-500">Discard</button>
            <button type="button" onClick={retryFailed} className="inline-flex items-center gap-1 text-xs font-semibold text-gold-700"><RotateCcw className="size-3.5" /> Try again</button>
          </div>
        )}>
          <div className="grid grid-cols-4 gap-2">
            {queue.map((item) => (
              <div key={item.id} className="relative aspect-square overflow-hidden rounded-xl bg-slate-100">
                <img src={item.url} alt="" className={cx('size-full object-cover', item.status !== 'failed' && 'opacity-60')} />
                <span className="absolute inset-0 grid place-items-center">
                  {item.status === 'saving' && <Loader2 className="size-6 animate-spin text-white drop-shadow" />}
                  {item.status === 'failed' && <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">Failed</span>}
                </span>
              </div>
            ))}
          </div>
          {failedCount > 0 && !saving && <p className="mt-2 text-xs text-rose-600">{queue.find((item) => item.error)?.error}</p>}
        </Panel>
      )}

      {message && <Alert tone="green">{message}</Alert>}

      <Panel title="Saved order slips">
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {dateChips.map((date) => (
            <button key={date} type="button" onClick={() => setViewDate(date)}
              className={cx('shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition',
                viewDate === date ? 'bg-brand-800 text-white ring-brand-800' : 'bg-white text-slate-600 ring-slate-200')}>
              {dateLabel(date, today)} <span className={viewDate === date ? 'text-gold-300' : 'text-slate-400'}>· {countFor(date)}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs font-medium text-slate-500">{longDate(viewDate)}</p>
        {day.loading && !day.data ? <p className="mt-2 text-sm text-slate-500">Loading…</p>
          : day.error ? <p className="mt-2 text-sm text-rose-600">{day.error}</p>
            : photos.length === 0 ? (
              <div className="mt-2 rounded-2xl border border-dashed border-slate-200 p-6 text-center">
                <Images className="mx-auto size-7 text-slate-300" />
                <p className="mt-2 text-sm text-slate-500">No order slips for this day.</p>
              </div>
            ) : (
              <div className="mt-2 grid grid-cols-3 gap-2">
                {photos.map((photo, index) => (
                  <button key={photo.photo_id} type="button" onClick={() => setViewerIndex(index)}
                    className="group relative aspect-[3/4] overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200">
                    <img src={`data:image/jpeg;base64,${photo.thumb_base64}`} alt={`Order slip ${index + 1}`} className="size-full object-cover" loading="lazy" />
                    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-1.5 pb-1 pt-4 text-left text-[10px] font-medium text-white">
                      {timeLabel(photo.uploaded_at)}
                    </span>
                  </button>
                ))}
              </div>
            )}
        {photos.length > 0 && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><CheckCircle2 className="size-3.5 text-emerald-500" /> {photos.length} photo{photos.length === 1 ? '' : 's'} saved</p>
        )}
      </Panel>

      {cameraOpen && (
        <SlipCamera
          onDone={onCameraDone}
          onCancel={() => setCameraOpen(false)}
          onFallback={() => {
            setCameraOpen(false)
            cameraInput.current?.click()
          }}
        />
      )}
      {viewerIndex !== null && photos[viewerIndex] && (
        <SlipViewer
          token={token}
          photos={photos}
          index={viewerIndex}
          onIndex={setViewerIndex}
          onClose={() => setViewerIndex(null)}
          onDeleted={() => {
            setViewerIndex(null)
            reloadDay()
            reloadDates()
          }}
        />
      )}
    </div>
  )
}
