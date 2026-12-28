import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Download, Images, Loader2, MapPin, RotateCcw, SwitchCamera, Trash2, X } from 'lucide-react'
import { Alert, Button, cx } from './ui'
import { useConfirm } from '../lib/ConfirmationContext'
import { LIVE } from '../lib/liveUpdates'
import { cameraPhotoApi, placeName } from '../lib/cameraPhotoApi'
import { useLoad } from '../Pages/Employee_Account/employeeUi'
import { isNativeApp, saveBlob } from '../lib/nativeApp'
import { loadPhoto } from '../lib/loadPhoto'

/*
  Phone camera with a watermark burned into every photo:

    TAFI  Dec 19, 2026 · 3:42:15 PM
    P-7, Bancasi, Butuan City, Agusan del Norte
    8.95123, 125.56789 (±12 m)

  "Save" puts the photo in the phone (download, or the share sheet on iPhone) and uploads it.
  The gallery lists the person's own photos; Branch Admin, Store Manager and TAFI Admin can also
  switch to every photo they are allowed to see (their branch, or all branches for TAFI Admin).
*/

const FULL_SIZE = 2000
const FULL_QUALITY = 0.85
const THUMB_SIZE = 360
const THUMB_QUALITY = 0.7
const MOVE_FOR_NEW_PLACE_M = 60

const stampTime = (date) => date.toLocaleString('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', second: '2-digit',
})
const coords = (place) => place?.latitude == null
  ? ''
  : `${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}${place.accuracy ? ` (±${Math.round(place.accuracy)} m)` : ''}`
const placeLine = (place) => {
  if (place?.state === 'denied') return 'Location off'
  if (place?.latitude == null) return 'Finding location…'
  return place.label || 'Location found'
}

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(new Error('The photo could not be read.'))
  reader.readAsDataURL(blob)
})
const canvasBlob = (canvas, quality) => new Promise((resolve, reject) =>
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The photo could not be prepared.'))), 'image/jpeg', quality))

const distanceM = (a, b) => {
  const rad = Math.PI / 180
  const x = (b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad)
  const y = (b.latitude - a.latitude) * rad
  return Math.sqrt(x * x + y * y) * 6371000
}

// Watches the phone's position and looks up the place name when it moves.
function usePlace(active) {
  const [place, setPlace] = useState({ state: 'finding' })
  const lookedUp = useRef(null)
  useEffect(() => {
    if (!active) return undefined
    if (!navigator.geolocation) {
      setPlace({ state: 'denied' })
      return undefined
    }
    let cancelled = false
    const id = navigator.geolocation.watchPosition(
      ({ coords: c }) => {
        const next = { latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy }
        setPlace((current) => ({ ...current, ...next, state: 'found' }))
        if (lookedUp.current && distanceM(lookedUp.current, next) < MOVE_FOR_NEW_PLACE_M) return
        lookedUp.current = next
        placeName(next.latitude, next.longitude).then((label) => {
          if (!cancelled && label) setPlace((current) => ({ ...current, label }))
        })
      },
      (error) => !cancelled && setPlace((current) => (current.latitude == null
        ? { state: error.code === error.PERMISSION_DENIED ? 'denied' : 'finding' }
        : current)),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    )
    return () => {
      cancelled = true
      navigator.geolocation.clearWatch(id)
    }
  }, [active])
  return place
}

function wrapText(context, text, maxWidth) {
  const words = String(text).split(/\s+/)
  const lines = []
  let line = ''
  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    if (context.measureText(test).width > maxWidth && line) {
      lines.push(line)
      line = word
    } else line = test
  }
  if (line) lines.push(line)
  return lines
}

// Draws the source (video frame or photo) at most FULL_SIZE wide/high, with the watermark.
function stamp(source, sourceWidth, sourceHeight, { takenAt, place }) {
  const scale = Math.min(1, FULL_SIZE / Math.max(sourceWidth, sourceHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(sourceWidth * scale))
  canvas.height = Math.max(1, Math.round(sourceHeight * scale))
  const context = canvas.getContext('2d')
  context.drawImage(source, 0, 0, canvas.width, canvas.height)

  const unit = Math.min(canvas.width, canvas.height) / 100
  const pad = unit * 3.5
  const brandSize = unit * 6.2
  const timeSize = unit * 3.6
  const placeSize = unit * 3.2
  const coordSize = unit * 2.6
  const font = (weight, size) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`

  context.font = font(600, placeSize)
  const placeLines = wrapText(context, placeLine(place), canvas.width - pad * 2).slice(0, 2)
  const coordText = coords(place)
  const blockHeight = brandSize * 1.15 + placeLines.length * placeSize * 1.3 + (coordText ? coordSize * 1.4 : 0) + pad

  const gradient = context.createLinearGradient(0, canvas.height - blockHeight - pad * 3, 0, canvas.height)
  gradient.addColorStop(0, 'rgba(0,0,0,0)')
  gradient.addColorStop(1, 'rgba(0,0,0,0.72)')
  context.fillStyle = gradient
  context.fillRect(0, canvas.height - blockHeight - pad * 3, canvas.width, blockHeight + pad * 3)

  context.shadowColor = 'rgba(0,0,0,0.6)'
  context.shadowBlur = unit * 0.8
  context.textBaseline = 'alphabetic'
  let y = canvas.height - blockHeight
  y += brandSize
  context.font = font(800, brandSize)
  context.fillStyle = '#facc15'
  context.fillText('TAFI', pad, y)
  const brandWidth = context.measureText('TAFI').width
  context.fillStyle = 'rgba(255,255,255,0.85)'
  context.fillRect(pad + brandWidth + unit * 2, y - brandSize * 0.78, Math.max(1, unit * 0.35), brandSize * 0.82)
  context.font = font(700, timeSize)
  context.fillStyle = '#ffffff'
  context.fillText(stampTime(takenAt), pad + brandWidth + unit * 4, y - brandSize * 0.12)

  context.font = font(600, placeSize)
  for (const line of placeLines) {
    y += placeSize * 1.3
    context.fillText(line, pad, y)
  }
  if (coordText) {
    y += coordSize * 1.4
    context.font = font(500, coordSize)
    context.fillStyle = 'rgba(255,255,255,0.85)'
    context.fillText(coordText, pad, y)
  }
  return canvas
}

async function preparePhoto(canvas) {
  const full = await canvasBlob(canvas, FULL_QUALITY)
  const scale = Math.min(1, THUMB_SIZE / Math.max(canvas.width, canvas.height))
  const thumbCanvas = document.createElement('canvas')
  thumbCanvas.width = Math.max(1, Math.round(canvas.width * scale))
  thumbCanvas.height = Math.max(1, Math.round(canvas.height * scale))
  thumbCanvas.getContext('2d').drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height)
  const thumb = await canvasBlob(thumbCanvas, THUMB_QUALITY)
  return { full, thumb }
}

const fileNameFor = (date) => {
  const local = new Date(date.getTime() + 8 * 3600 * 1000).toISOString()
  return `TAFI_${local.slice(0, 10)}_${local.slice(11, 19).replace(/:/g, '')}.jpg`
}

// Into the phone: the share sheet on iPhone ("Save Image"), a download elsewhere.
// Call it straight from the tap, before any await, so the browser allows it.
function saveToPhone(blob, fileName) {
  if (isNativeApp()) return saveBlob(blob, fileName)
  const file = new File([blob], fileName, { type: 'image/jpeg' })
  if (isIos() && navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file] }).catch((error) => {
      if (error?.name !== 'AbortError') throw error
    })
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
  return Promise.resolve()
}

function useBodyLock() {
  useEffect(() => {
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = overflow }
  }, [])
}

function CameraScreen({ onClose, onGallery }) {
  useBodyLock()
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const fileRef = useRef(null)
  const [facing, setFacing] = useState('environment')
  const [state, setState] = useState('starting')
  const [restarts, setRestarts] = useState(0)
  const [now, setNow] = useState(() => new Date())
  const [shot, setShot] = useState(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const place = usePlace(true)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let cancelled = false
    setState('starting')
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported')
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } },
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
      } catch (err) {
        if (!cancelled) setState(err?.name === 'NotAllowedError' ? 'denied' : 'failed')
      }
    }
    start()
    return () => {
      cancelled = true
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }, [facing, restarts])

  // Phones stop the camera while the app is in the background: start it again on return.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !streamRef.current) return
      if (streamRef.current.getVideoTracks().some((track) => track.readyState === 'live' && !track.muted)) {
        videoRef.current?.play().catch(() => {})
      } else {
        setRestarts((count) => count + 1)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])

  const keep = async (canvas, takenAt) => {
    const { full, thumb } = await preparePhoto(canvas)
    setShot({ full, thumb, takenAt, place, url: URL.createObjectURL(full), fileName: fileNameFor(takenAt) })
  }

  const shoot = async () => {
    const video = videoRef.current
    if (!video?.videoWidth) return
    navigator.vibrate?.(20)
    setMessage('')
    setError('')
    try {
      const takenAt = new Date()
      await keep(stamp(video, video.videoWidth, video.videoHeight, { takenAt, place }), takenAt)
    } catch (err) {
      setError(err.message)
    }
  }

  // Phone camera fallback: the watermark is added to the picked photo with the current time and place.
  const onFile = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setMessage('')
    setError('')
    try {
      const { image, width, height, release } = await loadPhoto(file)
      const takenAt = new Date()
      const canvas = stamp(image, width, height, { takenAt, place })
      release()
      await keep(canvas, takenAt)
    } catch {
      setError('This file is not a photo the app can open.')
    }
  }

  const save = async () => {
    if (!shot || saving) return
    setSaving(true)
    setError('')
    const phone = saveToPhone(shot.full, shot.fileName).then(() => '', (err) => err?.message || 'not saved')
    try {
      const [fileBase64, thumbBase64] = await Promise.all([blobToBase64(shot.full), blobToBase64(shot.thumb)])
      await cameraPhotoApi.upload({
        takenAt: shot.takenAt.toISOString(),
        latitude: shot.place?.latitude,
        longitude: shot.place?.longitude,
        accuracy: shot.place?.accuracy,
        locationLabel: shot.place?.label,
        fileBase64,
        thumbBase64,
      })
      const phoneError = await phone
      setMessage(phoneError ? `Uploaded. It could not be saved to the phone (${phoneError}).` : 'Saved to your phone and uploaded.')
      setShot(null)
    } catch (err) {
      await phone
      setError(`Saved to your phone, but the upload failed: ${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="Camera">
      <div className="flex items-center justify-between px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2" aria-label="Close camera"><X className="size-5" /></button>
        <p className="text-sm font-semibold">{shot ? 'Check the photo' : 'Camera'}</p>
        <button type="button" onClick={onGallery} className="rounded-full bg-white/10 p-2" aria-label="My photos"><Images className="size-5" /></button>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {/* The live view stays in the page while a photo is checked: a new video element would have no
            camera attached, which left the screen black after Save or Retake. */}
        <video ref={videoRef} playsInline muted className={cx('size-full object-contain', facing === 'user' && '-scale-x-100', shot && 'invisible')} />
        {shot ? (
          <img src={shot.url} alt="Photo with watermark" className="absolute inset-0 size-full object-contain" />
        ) : (
          <>
            {state === 'ready' && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-4 pb-3 pt-10 [text-shadow:0_1px_3px_rgba(0,0,0,0.7)]">
                <p className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-yellow-400">TAFI</span>
                  <span className="text-sm font-bold">{stampTime(now)}</span>
                </p>
                <p className="mt-0.5 flex items-start gap-1 text-xs font-semibold"><MapPin className="mt-0.5 size-3 shrink-0" />{placeLine(place)}</p>
                {coords(place) && <p className="text-[10px] text-white/80">{coords(place)}</p>}
              </div>
            )}
            {state === 'starting' && <p className="absolute inset-0 grid place-items-center"><Loader2 className="size-6 animate-spin text-white/70" /></p>}
            {(state === 'denied' || state === 'failed') && (
              <div className="absolute inset-0 grid place-items-center p-8 text-center">
                <div className="space-y-4">
                  <Camera className="mx-auto size-10 text-white/50" />
                  <p className="text-sm text-white/80">
                    {state === 'denied'
                      ? 'The camera is blocked for this app. Allow camera access in your phone settings, or use the phone camera instead.'
                      : 'The camera could not start here. Use the phone camera instead.'}
                  </p>
                  <Button icon={Camera} onClick={() => fileRef.current?.click()}>Use phone camera</Button>
                </div>
              </div>
            )}
          </>
        )}
        <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} />
      </div>

      {(message || error || place.state === 'denied') && (
        <div className="px-4 pt-2 text-center text-xs">
          {error ? <p className="text-rose-300">{error}</p>
            : message ? <p className="text-emerald-300">{message}</p>
              : <p className="text-amber-200">Location is off. Allow location for this app to show the place on the photo.</p>}
        </div>
      )}

      <div className="flex items-center justify-center gap-3 px-6 pb-[var(--bottom-clear,1.5rem)] pt-3">
        {shot ? (
          <>
            <Button tone="subtle" icon={RotateCcw} className="flex-1" disabled={saving} onClick={() => setShot(null)}>Retake</Button>
            <Button icon={Download} className="flex-1" loading={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</Button>
          </>
        ) : (
          <div className="grid w-full grid-cols-3 items-center">
            <span />
            <button type="button" onClick={shoot} disabled={state !== 'ready'} aria-label="Take photo"
              className="mx-auto grid size-20 place-items-center rounded-full border-4 border-white/80 disabled:opacity-40 active:scale-95">
              <span className="size-16 rounded-full bg-white" />
            </button>
            <button type="button" onClick={() => setFacing((side) => (side === 'environment' ? 'user' : 'environment'))}
              disabled={state === 'starting'} aria-label="Switch camera" className="mx-auto rounded-full bg-white/10 p-3 disabled:opacity-40">
              <SwitchCamera className="size-6" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function PhotoViewer({ photo, onClose, onDeleted }) {
  const confirm = useConfirm()
  const image = useLoad(() => cameraPhotoApi.get(photo.photo_id), [photo.photo_id])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const src = image.data ? `data:${image.data.content_type};base64,${image.data.file_base64}` : `data:image/jpeg;base64,${photo.thumb_base64}`
  const fileName = fileNameFor(new Date(photo.taken_at))

  const remove = async () => {
    const ok = await confirm({ title: 'Delete this photo?', message: 'It is removed from the system. A copy already saved in your phone stays there.', confirmLabel: 'Delete' })
    if (!ok) return
    setBusy(true)
    setError('')
    try {
      await cameraPhotoApi.remove(photo.photo_id)
      onDeleted()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="Photo">
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2" aria-label="Close photo"><X className="size-5" /></button>
        <div className="min-w-0 text-center">
          <p className="truncate text-sm font-semibold">{photo.uploader_name}</p>
          <p className="truncate text-xs text-white/70">{stampTime(new Date(photo.taken_at))}</p>
        </div>
        <div className="flex gap-2">
          <a href={src} download={fileName} className={cx('rounded-full bg-white/10 p-2', !image.data && 'pointer-events-none opacity-40')} aria-label="Download photo"><Download className="size-5" /></a>
          {photo.can_delete && (
            <button type="button" onClick={remove} disabled={busy} className="rounded-full bg-white/10 p-2 text-rose-300" aria-label="Delete photo"><Trash2 className="size-5" /></button>
          )}
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <img src={src} alt={`Photo by ${photo.uploader_name}`} className="size-full object-contain" />
        {image.loading && <Loader2 className="absolute right-4 top-4 size-5 animate-spin text-white/70" />}
      </div>
      <div className="space-y-1 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 text-xs text-white/80">
        {photo.location_label && <p className="flex gap-1"><MapPin className="mt-0.5 size-3 shrink-0" />{photo.location_label}</p>}
        {photo.latitude != null && (
          <a className="underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${photo.latitude},${photo.longitude}`}>
            Open in Maps ({photo.latitude.toFixed(5)}, {photo.longitude.toFixed(5)})
          </a>
        )}
        <Alert>{error || image.error}</Alert>
      </div>
    </div>
  )
}

function Gallery({ canSeeOthers, onClose, onCamera }) {
  useBodyLock()
  const [scope, setScope] = useState('mine')
  const [open, setOpen] = useState(null)
  const [more, setMore] = useState([])
  const [loadingMore, setLoadingMore] = useState(false)
  const photos = useLoad(() => cameraPhotoApi.list({ scope }), [scope], { live: [LIVE.cameraPhotos] })
  const list = [...(photos.data ?? []), ...more]
  const [hasMore, setHasMore] = useState(true)

  useEffect(() => { setMore([]); setHasMore(true) }, [scope, photos.data])

  const loadMore = async () => {
    const last = list[list.length - 1]
    if (!last) return
    setLoadingMore(true)
    try {
      const next = await cameraPhotoApi.list({ scope, before: last.taken_at })
      setMore((current) => [...current, ...(next ?? [])])
      if (!next?.length || next.length < 30) setHasMore(false)
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-100" role="dialog" aria-modal="true" aria-label="Photos">
      <div className="bg-brand-800 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2" aria-label="Close photos"><X className="size-5" /></button>
          <p className="text-sm font-semibold">Photos</p>
          <button type="button" onClick={onCamera} className="rounded-full bg-white/10 p-2" aria-label="Open camera"><Camera className="size-5" /></button>
        </div>
        {canSeeOthers && (
          <div className="mx-auto mt-3 grid max-w-xl grid-cols-2 gap-1 rounded-2xl bg-white/10 p-1 text-sm font-semibold" role="tablist">
            {[['mine', 'My photos'], ['all', 'All photos']].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={scope === id} onClick={() => setScope(id)}
                className={cx('rounded-xl py-1.5', scope === id ? 'bg-white text-brand-900' : 'text-white/80')}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
        <div className="mx-auto max-w-xl">
          <Alert>{photos.error}</Alert>
          {photos.loading ? <p className="py-10 text-center text-sm text-slate-500">Loading…</p>
            : !list.length ? (
              <div className="py-12 text-center">
                <Camera className="mx-auto size-10 text-slate-300" />
                <p className="mt-2 text-sm text-slate-500">No photos yet.</p>
                <Button icon={Camera} className="mt-4" onClick={onCamera}>Take a photo</Button>
              </div>
            ) : (
              <>
                <ul className="grid grid-cols-3 gap-1.5">
                  {list.map((photo) => (
                    <li key={photo.photo_id}>
                      <button type="button" onClick={() => setOpen(photo)} className="relative block aspect-square w-full overflow-hidden rounded-xl bg-slate-200">
                        <img src={`data:image/jpeg;base64,${photo.thumb_base64}`} alt={`Photo ${stampTime(new Date(photo.taken_at))}`} className="size-full object-cover" loading="lazy" />
                        {scope === 'all' && !photo.is_mine && (
                          <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1.5 py-0.5 text-left text-[10px] text-white">{photo.uploader_name}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
                {hasMore && list.length >= 30 && (
                  <Button tone="subtle" className="mt-4 w-full" loading={loadingMore} onClick={loadMore}>Load older photos</Button>
                )}
              </>
            )}
        </div>
      </div>
      {open && (
        <PhotoViewer photo={open} onClose={() => setOpen(null)} onDeleted={() => { setOpen(null); photos.reload() }} />
      )}
    </div>
  )
}

// Header button for the phone apps. canSeeOthers: Branch Admin, Store Manager, TAFI Admin.
export default function CameraButton({ canSeeOthers = false }) {
  const [view, setView] = useState('')
  const close = useCallback(() => setView(''), [])
  return (
    <>
      <button type="button" onClick={() => setView('camera')} aria-label="Camera"
        className="grid size-9 shrink-0 place-items-center rounded-full bg-white/10 text-white transition active:scale-95">
        <Camera className="size-5" aria-hidden="true" />
      </button>
      {view === 'camera' && <CameraScreen onClose={close} onGallery={() => setView('gallery')} />}
      {view === 'gallery' && <Gallery canSeeOthers={canSeeOthers} onClose={close} onCamera={() => setView('camera')} />}
    </>
  )
}
