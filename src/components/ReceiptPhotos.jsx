/* eslint-disable react-refresh/only-export-components */
import { useEffect, useRef, useState } from 'react'
import { Camera, Download, ImagePlus, Loader2, ReceiptText, Trash2, X } from 'lucide-react'
import FormModal from './FormModal'
import { useConfirm } from '../lib/ConfirmationContext'
import { loadPhoto } from '../lib/loadPhoto'
import { saveUrl } from '../lib/nativeApp'
import { getReceiptPhoto, linkReceiptPhotos, saveReceiptPhoto, unlinkReceiptPhoto } from '../lib/supabase'

// Photos of the receipt (DR, invoice) of stock TAFI receives. TAFI Admin adds them, the Accountant
// sees them. Migration 20261228230000_stock_receipt_photos.

const MAX_SIDE = 2200 // a receipt's small print stays readable
export const MAX_PHOTOS = 10

const canvasBlob = (canvas) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The photo could not be prepared.'))), 'image/jpeg', 0.85)
})

async function toPhoto(source, width, height) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const blob = await canvasBlob(canvas)
  return { id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob), uploaded: false }
}

async function photoFromFile(file) {
  const { image, width, height, release } = await loadPhoto(file)
  try {
    return await toPhoto(image, width, height)
  } finally {
    release()
  }
}

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(new Error('The photo could not be read.'))
  reader.readAsDataURL(blob)
})

// Sends the photos that were not sent yet. Safe to call again after a lost connection.
export async function uploadReceiptPhotos(sessionToken, photos) {
  for (const photo of photos) {
    if (photo.uploaded) continue
    const { error } = await saveReceiptPhoto(sessionToken, photo.id, 'image/jpeg', await toBase64(photo.blob))
    if (error) throw new Error(`The receipt photo was not saved: ${error.message}`)
    photo.uploaded = true
  }
}

const buttonClass = 'inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2.5 text-sm font-semibold text-brand-800 ring-1 ring-brand-200 hover:bg-brand-50 disabled:opacity-50'

function LiveCamera({ onPhoto, onClose }) {
  const videoRef = useRef(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let stream
    let closed = false
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported')
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } } })
        if (closed) return stream.getTracks().forEach((track) => track.stop())
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {})
        setReady(true)
      } catch (err) {
        if (!closed) setError(err?.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in the browser, or choose a photo file.' : 'No camera could be started. Choose a photo file instead.')
      }
    }
    start()
    return () => {
      closed = true
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])
  const shoot = async () => {
    const video = videoRef.current
    if (!video?.videoWidth) return
    try {
      onPhoto(await toPhoto(video, video.videoWidth, video.videoHeight))
    } catch (err) {
      setError(err.message)
    }
  }
  return (
    <div className="mt-2 overflow-hidden rounded-xl bg-slate-950">
      {error ? <p className="p-4 text-sm text-white" role="alert">{error}</p>
        : <video ref={videoRef} playsInline muted className="max-h-80 w-full object-contain" aria-label="Camera view" />}
      <div className="flex justify-center gap-2 p-3">
        {!error && <button type="button" className={buttonClass} disabled={!ready} onClick={shoot}><Camera className="size-4" aria-hidden="true" /> Take the photo</button>}
        <button type="button" className={buttonClass} onClick={onClose}><X className="size-4" aria-hidden="true" /> Close camera</button>
      </div>
    </div>
  )
}

// photos: [{ id, blob, url, uploaded }]
export function ReceiptPicker({ photos, onChange, disabled, room = MAX_PHOTOS }) {
  const fileRef = useRef(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [error, setError] = useState('')
  const full = photos.length >= room

  const add = (added) => {
    setError('')
    onChange((current) => [...current, ...added].slice(0, room))
  }
  const pick = async (event) => {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    try {
      const added = []
      for (const file of files.slice(0, room - photos.length)) added.push(await photoFromFile(file))
      add(added)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div>
      {photos.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {photos.map((photo, index) => (
            <li key={photo.id} className="relative">
              <img src={photo.url} alt={`Receipt photo ${index + 1}`} className="h-24 w-20 rounded-lg object-cover ring-1 ring-slate-300" />
              <button type="button" disabled={disabled} onClick={() => onChange((current) => current.filter((item) => item.id !== photo.id))}
                className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-white text-rose-700 shadow ring-1 ring-slate-300" aria-label={`Remove receipt photo ${index + 1}`}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} disabled={disabled || full || cameraOpen} onClick={() => setCameraOpen(true)}><Camera className="size-4" aria-hidden="true" /> Take photo</button>
        <button type="button" className={buttonClass} disabled={disabled || full} onClick={() => fileRef.current?.click()}><ImagePlus className="size-4" aria-hidden="true" /> Choose photo</button>
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={pick} aria-label="Receipt photo files" />
      {cameraOpen && <LiveCamera onPhoto={(photo) => { add([photo]); setCameraOpen(false) }} onClose={() => setCameraOpen(false)} />}
      {error && <p className="mt-2 text-sm text-rose-700" role="alert">{error}</p>}
    </div>
  )
}

const when = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

function SavedPhoto({ sessionToken, batch, photo, number, onRemove, removing }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    getReceiptPhoto(sessionToken, photo.photo_id).then(({ data, error: loadError }) => {
      if (!active) return
      const row = data?.[0]
      if (loadError || !row) setError(loadError?.message ?? 'The photo was not found.')
      else setUrl(`data:${row.content_type};base64,${row.file_base64}`)
    })
    return () => { active = false }
  }, [sessionToken, photo.photo_id])
  return (
    <li className="overflow-hidden rounded-xl ring-1 ring-slate-200">
      <div className="grid min-h-40 place-items-center bg-slate-100">
        {error ? <p className="p-4 text-sm text-rose-700" role="alert">{error}</p>
          : url ? <img src={url} alt={`Receipt photo ${number} of ${batch.batch_no}`} className="max-h-[70vh] w-full object-contain" />
            : <Loader2 className="size-6 animate-spin text-slate-400" aria-label="Loading photo" />}
      </div>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <p className="min-w-0 flex-1 text-sm text-slate-600">{when(photo.uploaded_at)}{photo.uploaded_by ? `, by ${photo.uploaded_by}` : ''}</p>
        {url && <button type="button" className={buttonClass} onClick={() => saveUrl(url, `Receipt-${batch.batch_no}-${number}.jpg`)}><Download className="size-4" aria-hidden="true" /> Download</button>}
        {photo.can_remove && (
          <button data-write type="button" className="inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50" disabled={removing} onClick={() => onRemove(photo)}>
            <Trash2 className="size-4" aria-hidden="true" /> Remove
          </button>
        )}
      </div>
    </li>
  )
}

// The receipt photos of one batch; with canAdd (TAFI Admin), more can be added.
export function ReceiptDialog({ sessionToken, batch, photos, canAdd, onChanged, onClose }) {
  const confirm = useConfirm()
  const [added, setAdded] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await uploadReceiptPhotos(sessionToken, added)
      const { error: linkError } = await linkReceiptPhotos(sessionToken, batch.batch_id, added.map((photo) => photo.id))
      if (linkError) throw new Error(linkError.message)
      setAdded([])
      await onChanged()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async (photo) => {
    if (!await confirm({ title: 'Remove this receipt photo?', message: `It is taken off ${batch.batch_no}. Other batches with the same photo keep it.`, confirmLabel: 'Remove photo' })) return
    setBusy(true)
    setError('')
    const { error: removeError } = await unlinkReceiptPhoto(sessionToken, batch.batch_id, photo.photo_id)
    if (removeError) setError(removeError.message)
    else await onChanged()
    setBusy(false)
  }

  return (
    <FormModal title={`Receipt of ${batch.batch_no}`} subtitle={`${batch.item_description}${batch.reference ? ` · ${batch.reference}` : ''}`} icon={ReceiptText} busy={busy} onClose={onClose}>
      <div className="space-y-4">
        {photos.length ? (
          <ul className="space-y-4">
            {photos.map((photo, index) => <SavedPhoto key={photo.photo_id} sessionToken={sessionToken} batch={batch} photo={photo} number={index + 1} onRemove={remove} removing={busy} />)}
          </ul>
        ) : <p className="text-sm text-slate-600">There is no receipt photo for this batch yet.</p>}
        {canAdd && photos.length < MAX_PHOTOS && (
          <div>
            <p className="mb-2 text-sm font-semibold text-slate-900">Add a photo</p>
            <ReceiptPicker photos={added} onChange={setAdded} disabled={busy} room={MAX_PHOTOS - photos.length} />
          </div>
        )}
        {error && <p className="accountant-inventory-error" role="alert">{error}</p>}
        <div className="fm-actions">
          <button type="button" onClick={onClose} disabled={busy}>Close</button>
          {added.length > 0 && <button type="button" className="accountant-inventory-submit" onClick={save} disabled={busy}>{busy ? 'Saving…' : `Save photo${added.length === 1 ? '' : 's'}`}</button>}
        </div>
      </div>
    </FormModal>
  )
}
