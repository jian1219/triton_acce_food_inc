import { useEffect, useRef, useState } from 'react'
import { Eraser, PenLine } from 'lucide-react'
import { signatureApi } from '../lib/workflowApi'

// Crops the drawing to its ink (plus a small margin) and returns it as a PNG data URL.
function trimmedPng(canvas) {
  const context = canvas.getContext('2d')
  const { width, height } = canvas
  const pixels = context.getImageData(0, 0, width, height).data
  let top = height
  let left = width
  let right = -1
  let bottom = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] > 10) {
        if (x < left) left = x
        if (x > right) right = x
        if (y < top) top = y
        if (y > bottom) bottom = y
      }
    }
  }
  if (right < 0) return ''
  const pad = 8
  left = Math.max(0, left - pad)
  top = Math.max(0, top - pad)
  right = Math.min(width - 1, right + pad)
  bottom = Math.min(height - 1, bottom + pad)
  // At most 600 px wide keeps the image small for the database and sharp on paper.
  const scale = Math.min(1, 600 / (right - left + 1))
  const out = document.createElement('canvas')
  out.width = Math.round((right - left + 1) * scale)
  out.height = Math.round((bottom - top + 1) * scale)
  out.getContext('2d').drawImage(canvas, left, top, right - left + 1, bottom - top + 1, 0, 0, out.width, out.height)
  return out.toDataURL('image/png')
}

// A box to sign with a finger, stylus or mouse. onChange gets a PNG data URL, or '' when empty.
export function SignaturePad({ onChange, height = 150 }) {
  const canvasRef = useRef(null)
  const drawing = useRef(null)
  const [empty, setEmpty] = useState(true)

  useEffect(() => {
    const canvas = canvasRef.current
    const ratio = Math.max(window.devicePixelRatio || 1, 2)
    const { width } = canvas.getBoundingClientRect()
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    const context = canvas.getContext('2d')
    context.scale(ratio, ratio)
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.strokeStyle = '#0b1f4d'
    context.lineWidth = 2.4
  }, [height])

  const point = (event) => {
    const box = canvasRef.current.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const start = (event) => {
    event.preventDefault()
    canvasRef.current.setPointerCapture(event.pointerId)
    const p = point(event)
    drawing.current = p
    const context = canvasRef.current.getContext('2d')
    context.beginPath()
    context.arc(p.x, p.y, 1.1, 0, Math.PI * 2)
    context.fillStyle = '#0b1f4d'
    context.fill()
  }
  const move = (event) => {
    if (!drawing.current) return
    event.preventDefault()
    const p = point(event)
    const context = canvasRef.current.getContext('2d')
    context.beginPath()
    context.moveTo(drawing.current.x, drawing.current.y)
    context.lineTo(p.x, p.y)
    context.stroke()
    drawing.current = p
  }
  const end = () => {
    if (!drawing.current) return
    drawing.current = null
    setEmpty(false)
    onChange(trimmedPng(canvasRef.current))
  }
  const clear = () => {
    const canvas = canvasRef.current
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height)
    setEmpty(true)
    onChange('')
  }

  return (
    <div>
      <div className="relative rounded-2xl border-2 border-dashed border-slate-300 bg-white">
        <canvas
          ref={canvasRef}
          style={{ height, touchAction: 'none' }}
          className="block w-full cursor-crosshair rounded-2xl"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onPointerLeave={end}
          aria-label="Sign here"
        />
        <span className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-slate-300" aria-hidden="true" />
        {empty && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-slate-400">
            <PenLine className="size-4" aria-hidden="true" /> Sign here
          </span>
        )}
      </div>
      <button type="button" onClick={clear} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
        <Eraser className="size-3.5" aria-hidden="true" /> Clear
      </button>
    </div>
  )
}

/**
 * Signature for a form: uses the saved signature when there is one, or lets the person draw one
 * (and save it for next time). onChange gets { image, save } where image is a PNG data URL or ''.
 */
export default function SignatureField({ onChange, label = 'Your signature' }) {
  const [saved, setSaved] = useState(undefined) // undefined = loading, '' = none
  const [mode, setMode] = useState('saved')
  const [drawn, setDrawn] = useState('')
  const [remember, setRemember] = useState(true)
  const onChangeRef = useRef(onChange)
  useEffect(() => { onChangeRef.current = onChange }, [onChange])

  useEffect(() => {
    let current = true
    signatureApi.mine().then((image) => { if (current) setSaved(image || '') }).catch(() => { if (current) setSaved('') })
    return () => { current = false }
  }, [])

  const usingSaved = Boolean(saved) && mode === 'saved'
  useEffect(() => {
    if (saved === undefined) return
    onChangeRef.current(usingSaved ? { image: saved, save: false } : { image: drawn, save: remember && Boolean(drawn) })
  }, [saved, usingSaved, drawn, remember])

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-700">{label}</p>
        {saved && (
          <button type="button" onClick={() => setMode(usingSaved ? 'draw' : 'saved')} className="text-xs font-semibold text-amber-700 hover:underline">
            {usingSaved ? 'Sign again' : 'Use my saved signature'}
          </button>
        )}
      </div>
      {saved === undefined ? (
        <p className="rounded-2xl bg-slate-50 px-3 py-6 text-center text-xs text-slate-400">Loading your signature…</p>
      ) : usingSaved ? (
        <div className="grid h-28 place-items-center rounded-2xl border border-slate-200 bg-white p-2">
          <img src={saved} alt="Your saved signature" className="max-h-full max-w-full object-contain" />
        </div>
      ) : (
        <>
          <SignaturePad onChange={setDrawn} />
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} className="size-4 rounded border-slate-300" />
            Save as my signature for next time
          </label>
        </>
      )}
      <p className="text-[11px] text-slate-400">Your signature is printed on the PDF form for this request.</p>
    </div>
  )
}

// Manage the saved signature (Account / Profile pages).
export function MySignature() {
  const [saved, setSaved] = useState(undefined)
  const [editing, setEditing] = useState(false)
  const [drawn, setDrawn] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let current = true
    signatureApi.mine().then((image) => { if (current) setSaved(image || '') }).catch(() => { if (current) setSaved('') })
    return () => { current = false }
  }, [])

  const save = async () => {
    setBusy(true)
    setMessage('')
    try {
      await signatureApi.save(drawn)
      setSaved(drawn)
      setEditing(false)
      setMessage('Signature saved.')
    } catch (err) {
      setMessage(err.message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    setBusy(true)
    try {
      await signatureApi.remove()
      setSaved('')
      setMessage('Saved signature removed.')
    } catch (err) {
      setMessage(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (saved === undefined) return <p className="text-sm text-slate-500">Loading…</p>
  return (
    <div className="space-y-3">
      {editing || !saved ? (
        <>
          <SignaturePad onChange={setDrawn} />
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={!drawn || busy} className="flex-1 rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
              {busy ? 'Saving…' : 'Save signature'}
            </button>
            {saved && <button type="button" onClick={() => setEditing(false)} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 ring-1 ring-slate-200">Cancel</button>}
          </div>
        </>
      ) : (
        <>
          <div className="grid h-28 place-items-center rounded-2xl border border-slate-200 bg-white p-2">
            <img src={saved} alt="Your saved signature" className="max-h-full max-w-full object-contain" />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setDrawn(''); setEditing(true) }} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">Change</button>
            <button type="button" onClick={remove} disabled={busy} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-rose-600 ring-1 ring-rose-200 disabled:opacity-40">Remove</button>
          </div>
        </>
      )}
      {message && <p className="text-xs text-slate-500" role="status">{message}</p>}
      <p className="text-[11px] text-slate-400">Used when you approve or file a request. Each signed form keeps its own copy.</p>
    </div>
  )
}
