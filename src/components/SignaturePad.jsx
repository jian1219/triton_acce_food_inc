import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Eraser, Loader2, PenLine, RotateCw, X } from 'lucide-react'
import { signatureApi } from '../lib/workflowApi'

const INK = '#0b1f4d'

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
  // At most 600 × 300 px keeps the image small for the database and sharp on paper.
  const cropWidth = right - left + 1
  const cropHeight = bottom - top + 1
  const scale = Math.min(1, 600 / cropWidth, 300 / cropHeight)
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(cropWidth * scale))
  out.height = Math.max(1, Math.round(cropHeight * scale))
  out.getContext('2d').drawImage(canvas, left, top, cropWidth, cropHeight, 0, 0, out.width, out.height)
  return out.toDataURL('image/png')
}

// A saved or drawn signature, always kept inside its box whatever its shape.
export function SignaturePreview({ src, alt = 'Signature', className = 'h-28' }) {
  return (
    <div className={`flex items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 ${className}`}>
      <img src={src} alt={alt} className="block h-auto max-h-full w-auto max-w-full object-contain" />
    </div>
  )
}

/*
  The drawing surface. It fills its parent and follows size changes (turning the phone keeps
  the drawing). onChange gets a PNG data URL, or '' when empty.
*/
function SignatureCanvas({ onChange, clearRef }) {
  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const drawing = useRef(null)
  const size = useRef({ width: 0, height: 0 })
  const [empty, setEmpty] = useState(true)
  const onChangeRef = useRef(onChange)
  useEffect(() => { onChangeRef.current = onChange }, [onChange])

  const setup = useCallback(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const { width, height } = wrap.getBoundingClientRect()
    if (width < 1 || height < 1) return
    if (Math.round(width) === size.current.width && Math.round(height) === size.current.height) return
    const ratio = Math.max(window.devicePixelRatio || 1, 2)
    // Keep what is already drawn, scaled to the new size.
    let previous = null
    if (canvas.width && canvas.height) {
      previous = document.createElement('canvas')
      previous.width = canvas.width
      previous.height = canvas.height
      previous.getContext('2d').drawImage(canvas, 0, 0)
    }
    const oldSize = size.current
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    size.current = { width: Math.round(width), height: Math.round(height) }
    const context = canvas.getContext('2d')
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.strokeStyle = INK
    context.fillStyle = INK
    context.lineWidth = 2.8
    if (previous && oldSize.width) {
      const fit = Math.min(width / oldSize.width, height / oldSize.height)
      const drawWidth = oldSize.width * fit
      const drawHeight = oldSize.height * fit
      context.drawImage(previous, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight)
    }
  }, [])

  useEffect(() => {
    setup()
    const observer = new ResizeObserver(() => setup())
    observer.observe(wrapRef.current)
    return () => observer.disconnect()
  }, [setup])

  // The signing page's Clear button calls this.
  useEffect(() => {
    if (!clearRef) return undefined
    clearRef.current = () => {
      const canvas = canvasRef.current
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height)
      setEmpty(true)
      onChangeRef.current('')
    }
    return () => { clearRef.current = null }
  }, [clearRef])

  const point = (event) => {
    const box = canvasRef.current.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const start = (event) => {
    event.preventDefault()
    canvasRef.current.setPointerCapture?.(event.pointerId)
    const p = point(event)
    drawing.current = p
    const context = canvasRef.current.getContext('2d')
    context.beginPath()
    context.arc(p.x, p.y, 1.3, 0, Math.PI * 2)
    context.fill()
    if (empty) setEmpty(false)
  }
  const move = (event) => {
    if (!drawing.current) return
    event.preventDefault()
    const context = canvasRef.current.getContext('2d')
    // Phones report several points per frame; drawing each keeps fast strokes smooth.
    const events = event.nativeEvent.getCoalescedEvents?.() ?? [event]
    for (const item of events.length ? events : [event]) {
      const p = point(item)
      context.beginPath()
      context.moveTo(drawing.current.x, drawing.current.y)
      context.lineTo(p.x, p.y)
      context.stroke()
      drawing.current = p
    }
  }
  const end = () => {
    if (!drawing.current) return
    drawing.current = null
    onChange(trimmedPng(canvasRef.current))
  }

  return (
    <div ref={wrapRef} className="relative size-full">
      <canvas
        ref={canvasRef}
        style={{ touchAction: 'none' }}
        className="absolute inset-0 block size-full cursor-crosshair"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        aria-label="Sign here"
      />
      <span className="pointer-events-none absolute inset-x-[8%] bottom-[22%] border-b-2 border-slate-300" aria-hidden="true" />
      <span className="pointer-events-none absolute bottom-[22%] left-[8%] mb-1 text-lg font-semibold text-slate-300" aria-hidden="true">×</span>
      {empty && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-base text-slate-400">
          <PenLine className="size-5" aria-hidden="true" /> Sign here with your finger
        </span>
      )}
    </div>
  )
}

/*
  Full-screen signing page used to create or change a signature. onDone(image) may be async; if
  it throws, its message is shown and the page stays open.
*/
export function SignatureScreen({ title = 'Your signature', doneLabel = 'Use this signature', onDone, onCancel }) {
  const [image, setImage] = useState('')
  const clearRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [portrait, setPortrait] = useState(() => window.matchMedia?.('(orientation: portrait) and (max-width: 640px)').matches ?? false)

  useEffect(() => {
    const query = window.matchMedia?.('(orientation: portrait) and (max-width: 640px)')
    const onChange = () => setPortrait(query.matches)
    query?.addEventListener?.('change', onChange)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    const onKey = (event) => { if (event.key === 'Escape' && !busy) onCancel() }
    window.addEventListener('keydown', onKey)
    return () => {
      query?.removeEventListener?.('change', onChange)
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
    }
  }, [busy, onCancel])

  const finish = async () => {
    if (!image) return
    setBusy(true)
    setError('')
    try {
      await onDone(image)
    } catch (err) {
      setError(err?.message || 'The signature could not be saved.')
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-slate-100" role="dialog" aria-modal="true" aria-label={title}>
      <header className="flex items-center gap-3 bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <button type="button" onClick={onCancel} disabled={busy} className="grid size-10 place-items-center rounded-full bg-white/10 disabled:opacity-40" aria-label="Cancel">
          <X className="size-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{title}</p>
          <p className="truncate text-xs text-brand-100/80">Sign big and clear inside the white area</p>
        </div>
      </header>

      {portrait && (
        <p className="flex items-center justify-center gap-1.5 bg-gold-50 px-4 py-2 text-xs font-medium text-gold-800">
          <RotateCw className="size-3.5" /> Tip: turn your phone sideways for more room
        </p>
      )}

      <div className="flex min-h-0 flex-1 items-stretch justify-center p-3">
        <div className="w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200">
          <SignatureCanvas onChange={setImage} clearRef={clearRef} />
        </div>
      </div>

      {error && <p className="mx-3 mb-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">{error}</p>}

      <div className="mx-auto flex w-full max-w-4xl gap-2 px-3 pb-[var(--bottom-clear)] pt-1">
        <button type="button" onClick={() => clearRef.current?.()} disabled={busy || !image}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-white px-5 py-3.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 disabled:opacity-40">
          <Eraser className="size-4" /> Clear
        </button>
        <button type="button" onClick={finish} disabled={busy || !image}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-brand-800 px-5 py-3.5 text-sm font-semibold text-white shadow-sm disabled:opacity-40">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4 text-gold-300" />}
          {busy ? 'Saving…' : doneLabel}
        </button>
      </div>
    </div>
  )
}

// The button that opens the signing page when there is no signature yet.
function SignHereButton({ onClick, label = 'Tap to sign' }) {
  return (
    <button type="button" onClick={onClick}
      className="flex h-28 w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-slate-300 bg-white text-slate-500 transition hover:border-gold-400 hover:text-gold-700 active:scale-[0.99]">
      <PenLine className="size-6" aria-hidden="true" />
      <span className="text-sm font-semibold">{label}</span>
      <span className="text-[11px] text-slate-400">Opens a full screen to sign</span>
    </button>
  )
}

/**
 * Signature for a form: uses the saved signature when there is one, or lets the person sign
 * (and save it for next time). onChange gets { image, save } where image is a PNG data URL or ''.
 */
export default function SignatureField({ onChange, label = 'Your signature' }) {
  const [saved, setSaved] = useState(undefined) // undefined = loading, '' = none
  const [mode, setMode] = useState('saved')
  const [drawn, setDrawn] = useState('')
  const [remember, setRemember] = useState(true)
  const [signing, setSigning] = useState(false)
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

  const signAgain = () => {
    setMode('draw')
    setSigning(true)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-700">{label}</p>
        {saved && !usingSaved && (
          <button type="button" onClick={() => { setMode('saved'); setDrawn('') }} className="text-xs font-semibold text-gold-700 hover:underline">
            Use my saved signature
          </button>
        )}
        {(usingSaved || drawn) && (
          <button type="button" onClick={signAgain} className="text-xs font-semibold text-gold-700 hover:underline">Sign again</button>
        )}
      </div>
      {saved === undefined ? (
        <p className="rounded-2xl bg-slate-50 px-3 py-6 text-center text-xs text-slate-400">Loading your signature…</p>
      ) : usingSaved ? (
        <SignaturePreview src={saved} alt="Your saved signature" />
      ) : drawn ? (
        <>
          <SignaturePreview src={drawn} alt="Your signature" />
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} className="size-4 rounded border-slate-300" />
            Save as my signature for next time
          </label>
        </>
      ) : (
        <SignHereButton onClick={() => setSigning(true)} />
      )}
      <p className="text-[11px] text-slate-400">Your signature is printed on the PDF form for this request.</p>
      {signing && (
        <SignatureScreen
          title={label}
          onDone={(image) => {
            setDrawn(image)
            setMode('draw')
            setSigning(false)
          }}
          onCancel={() => setSigning(false)}
        />
      )}
    </div>
  )
}

// Manage the saved signature (Account / Profile pages).
export function MySignature() {
  const [saved, setSaved] = useState(undefined)
  const [signing, setSigning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let current = true
    signatureApi.mine().then((image) => { if (current) setSaved(image || '') }).catch(() => { if (current) setSaved('') })
    return () => { current = false }
  }, [])

  const save = async (image) => {
    await signatureApi.save(image)
    setSaved(image)
    setSigning(false)
    setMessage('Signature saved.')
  }
  const remove = async () => {
    setBusy(true)
    setMessage('')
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
  const open = () => {
    setMessage('')
    setSigning(true)
  }

  if (saved === undefined) return <p className="text-sm text-slate-500">Loading…</p>
  return (
    <div className="space-y-3">
      {saved ? (
        <>
          <SignaturePreview src={saved} alt="Your saved signature" />
          <div className="flex gap-2">
            <button type="button" onClick={open} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">
              <PenLine className="size-4 text-gold-600" /> Change
            </button>
            <button type="button" onClick={remove} disabled={busy} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-rose-600 ring-1 ring-rose-200 disabled:opacity-40">Remove</button>
          </div>
        </>
      ) : (
        <SignHereButton onClick={open} label="Create my signature" />
      )}
      {message && <p className="text-xs text-slate-500" role="status">{message}</p>}
      <p className="text-[11px] text-slate-400">Used when you approve or file a request. Each signed form keeps its own copy.</p>
      {signing && (
        <SignatureScreen
          title={saved ? 'Change my signature' : 'Create my signature'}
          doneLabel="Save signature"
          onDone={save}
          onCancel={() => setSigning(false)}
        />
      )}
    </div>
  )
}
