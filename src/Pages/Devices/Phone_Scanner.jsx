import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownToLine, ArrowUpFromLine, Camera, CameraOff, CheckCircle2, ChevronDown, Keyboard, LogOut, Minus,
  PackageSearch, Plus, RefreshCw, ScanBarcode, Search, XCircle,
} from 'lucide-react'
import DeviceGate from '../../components/DeviceGate'
import { cx } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { listBranchInventoryRef, scanBranchInventoryIn, scanBranchInventoryOut } from '../../lib/supabase'

// Separate link for the cellphone: /scanner
// Scan In moves stock from the branch's Main Inventory to Ref Inventory.
// Scan Out removes stock from Ref Inventory. A scanner-device session can only call these.

const DUPLICATE_WINDOW_MS = 2500

function feedback(ok) {
  try {
    navigator.vibrate?.(ok ? 60 : [80, 60, 80])
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = ok ? 1046 : 220
    gain.gain.value = 0.08
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + (ok ? 0.09 : 0.25))
    osc.onended = () => ctx.close()
  } catch {
    // Sound and vibration are optional.
  }
}

const fmt = (n) => Number(n ?? 0).toLocaleString('en-PH', { maximumFractionDigits: 2 })

function ScannerApp({ workspace }) {
  const { signOut } = useAuth()
  const token = workspace.profile.session_token
  const [mode, setMode] = useState('in')
  const [quantity, setQuantity] = useState(1)
  const [items, setItems] = useState([])
  const [itemsError, setItemsError] = useState('')
  const [loadingItems, setLoadingItems] = useState(true)
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [pending, setPending] = useState(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [history, setHistory] = useState([])
  const [manualCode, setManualCode] = useState('')
  const [showItems, setShowItems] = useState(false)
  const [itemQuery, setItemQuery] = useState('')
  const videoRef = useRef(null)
  const controlsRef = useRef(null)
  const lastDecodeRef = useRef({ code: '', at: 0 })
  const pendingRef = useRef(null)
  pendingRef.current = pending

  const itemsByBarcode = useMemo(() => {
    const map = new Map()
    for (const item of items) if (item.barcode) map.set(item.barcode.trim(), item)
    return map
  }, [items])

  const loadItems = useCallback(async () => {
    setLoadingItems(true)
    const { data, error } = await listBranchInventoryRef(token)
    setLoadingItems(false)
    if (error) return setItemsError(error.message)
    setItemsError('')
    setItems(data ?? [])
  }, [token])

  useEffect(() => { loadItems() }, [loadItems])

  const stopCamera = useCallback(() => {
    controlsRef.current?.stop()
    controlsRef.current = null
    setCameraOn(false)
  }, [])

  const startCamera = useCallback(async () => {
    setCameraError('')
    if (!window.isSecureContext) {
      setCameraError('The camera needs a secure (https://) link. Use the barcode box below, or open the scanner over https.')
      return
    }
    try {
      const { BrowserMultiFormatReader } = await import('@zxing/browser')
      const reader = new BrowserMultiFormatReader()
      controlsRef.current = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
        videoRef.current,
        (decoded) => {
          if (!decoded || pendingRef.current) return
          const code = decoded.getText().trim()
          const now = Date.now()
          if (code === lastDecodeRef.current.code && now - lastDecodeRef.current.at < DUPLICATE_WINDOW_MS) return
          lastDecodeRef.current = { code, at: now }
          navigator.vibrate?.(30)
          setPending({ barcode: code, source: 'camera' })
        },
      )
      setCameraOn(true)
    } catch (error) {
      setCameraOn(false)
      setCameraError(
        /denied|NotAllowed/i.test(String(error?.name ?? error?.message))
          ? 'Camera permission was blocked. Allow the camera for this site in the browser settings.'
          : `Could not start the camera: ${error?.message ?? error}`,
      )
    }
  }, [])

  useEffect(() => () => controlsRef.current?.stop(), [])

  const submitScan = async (barcode) => {
    const qty = Number(quantity)
    if (!Number.isSafeInteger(qty) || qty <= 0) {
      setResult({ ok: false, message: 'Enter a whole-number quantity greater than zero.' })
      return
    }
    setBusy(true)
    const scan = mode === 'in' ? scanBranchInventoryIn : scanBranchInventoryOut
    const { data, error } = await scan(token, barcode, qty)
    setBusy(false)
    setPending(null)
    const row = data?.[0]
    if (error || !row) {
      feedback(false)
      const message = error?.message ?? 'No confirmation was returned. Check the item before scanning again.'
      setResult({ ok: false, message, barcode })
      setHistory((h) => [{ id: crypto.randomUUID(), ok: false, mode, barcode, message, at: new Date() }, ...h].slice(0, 30))
      return
    }
    feedback(true)
    const changed = mode === 'in' ? row.quantity_in : row.quantity_out
    const entry = {
      id: crypto.randomUUID(), ok: true, mode, barcode, at: new Date(),
      name: row.item_description, unit: row.unit_of_measure, qty: changed,
      ref: row.remaining_quantity, main: row.main_remaining_quantity,
    }
    setResult(entry)
    setHistory((h) => [entry, ...h].slice(0, 30))
    loadItems()
  }

  const handleManualSubmit = (event) => {
    event.preventDefault()
    const code = manualCode.trim()
    if (!code || busy) return
    setManualCode('')
    // Typed codes and USB/Bluetooth scanner guns are recorded straight away, like the counter scanner.
    submitScan(code)
  }

  const pendingItem = pending ? itemsByBarcode.get(pending.barcode) : null
  const filteredItems = items.filter((item) =>
    `${item.item_description} ${item.barcode ?? ''} ${item.stock_no ?? ''}`.toLowerCase().includes(itemQuery.trim().toLowerCase()))

  const isIn = mode === 'in'

  return (
    <div className="min-h-screen bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] pb-[var(--bottom-clear)] text-white">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-white/5 bg-brand-900/90 px-4 py-3 backdrop-blur">
        <span className="grid size-9 place-items-center rounded-xl bg-gold-400 text-brand-950"><ScanBarcode className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{workspace.branch_name ?? workspace.profile.branch_name}</p>
          <p className="truncate text-xs text-brand-100/75">{workspace.full_name}</p>
        </div>
        <button type="button" onClick={() => { stopCamera(); signOut() }} className="rounded-xl p-2 text-brand-100/75 hover:bg-white/5 hover:text-white" aria-label="Sign out">
          <LogOut className="size-5" />
        </button>
      </header>

      <main className="mx-auto max-w-md space-y-4 px-4 pt-4">
        {/* Mode */}
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-white/5 p-1.5 ring-1 ring-white/10" role="radiogroup" aria-label="Scan direction">
          {[
            { id: 'in', label: 'Stock IN', sub: 'Main → Ref', icon: ArrowDownToLine, on: 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/30' },
            { id: 'out', label: 'Stock OUT', sub: 'Remove from Ref', icon: ArrowUpFromLine, on: 'bg-rose-500 text-white shadow-lg shadow-rose-500/30' },
          ].map(({ id, label, sub, icon: Icon, on }) => (
            <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)}
              className={cx('flex flex-col items-center rounded-xl py-3 transition', mode === id ? on : 'text-slate-400 hover:text-white')}>
              <Icon className="size-5" />
              <span className="mt-1 text-sm font-bold tracking-wide">{label}</span>
              <span className="text-[11px] opacity-80">{sub}</span>
            </button>
          ))}
        </div>

        {/* Quantity */}
        <div className="flex items-center justify-between rounded-2xl bg-white/5 px-4 py-3 ring-1 ring-white/10">
          <span className="text-sm text-slate-300">Quantity per scan</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setQuantity((q) => Math.max(1, Number(q) - 1))} className="grid size-10 place-items-center rounded-xl bg-white/10 active:scale-95" aria-label="Decrease quantity"><Minus className="size-4" /></button>
            <input
              type="number" inputMode="numeric" min="1" step="1" value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-16 rounded-xl border-0 bg-white/10 py-2 text-center text-lg font-semibold text-white focus:ring-2 focus:ring-gold-400 focus:outline-none"
              aria-label="Quantity"
            />
            <button type="button" onClick={() => setQuantity((q) => Number(q) + 1)} className="grid size-10 place-items-center rounded-xl bg-white/10 active:scale-95" aria-label="Increase quantity"><Plus className="size-4" /></button>
          </div>
        </div>

        {/* Camera */}
        <div className="relative overflow-hidden rounded-3xl bg-black ring-1 ring-white/10">
          <video ref={videoRef} className={cx('aspect-[4/3] w-full object-cover', !cameraOn && 'hidden')} muted playsInline />
          {cameraOn && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <div className={cx('h-28 w-4/5 rounded-2xl border-2', isIn ? 'border-emerald-400' : 'border-rose-400')}>
                <div className={cx('mx-auto mt-[54px] h-0.5 w-11/12 animate-pulse', isIn ? 'bg-emerald-400' : 'bg-rose-400')} />
              </div>
            </div>
          )}
          {!cameraOn && (
            <div className="flex aspect-[4/3] flex-col items-center justify-center gap-3 px-6 text-center">
              <Camera className="size-10 text-slate-500" />
              <p className="text-sm text-slate-400">Point the back camera at an item barcode.</p>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 flex justify-center p-3">
            <button type="button" onClick={cameraOn ? stopCamera : startCamera}
              className={cx('inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold shadow-lg', cameraOn ? 'bg-white/90 text-slate-900' : 'bg-gold-400 text-brand-950')}>
              {cameraOn ? <><CameraOff className="size-4" /> Stop camera</> : <><Camera className="size-4" /> Start camera</>}
            </button>
          </div>
        </div>
        {cameraError && <p className="rounded-xl bg-amber-400/10 px-3 py-2 text-xs text-amber-200 ring-1 ring-amber-400/20">{cameraError}</p>}

        {/* Manual / scanner gun */}
        <form onSubmit={handleManualSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Keyboard className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
            <input
              value={manualCode} onChange={(e) => setManualCode(e.target.value)} placeholder="Type barcode or use scanner gun"
              className="w-full rounded-xl border-0 bg-white/5 py-3 pl-9 pr-3 text-sm text-white ring-1 ring-white/10 placeholder:text-slate-500 focus:ring-2 focus:ring-gold-400 focus:outline-none"
              autoComplete="off" autoCapitalize="off" enterKeyHint="send" aria-label="Barcode"
            />
          </div>
          <button type="submit" disabled={busy || !manualCode.trim()} className={cx('rounded-xl px-4 text-sm font-semibold disabled:opacity-40', isIn ? 'bg-emerald-500' : 'bg-rose-500')}>
            {isIn ? 'In' : 'Out'}
          </button>
        </form>

        {/* Result */}
        {result && (
          <div className={cx('rounded-2xl p-4 ring-1', result.ok ? 'bg-emerald-500/10 ring-emerald-400/30' : 'bg-rose-500/10 ring-rose-400/30')} role="status">
            <div className="flex items-start gap-3">
              {result.ok ? <CheckCircle2 className="size-6 shrink-0 text-emerald-400" /> : <XCircle className="size-6 shrink-0 text-rose-400" />}
              <div className="min-w-0 flex-1">
                {result.ok ? (
                  <>
                    <p className="font-semibold">{result.mode === 'in' ? 'Stocked in' : 'Stocked out'} {fmt(result.qty)} {result.unit}</p>
                    <p className="truncate text-sm text-slate-300">{result.name}</p>
                    <div className="mt-2 flex gap-4 text-xs text-slate-400">
                      <span>Ref: <b className="text-white">{fmt(result.ref)}</b></span>
                      {result.mode === 'in' && <span>Main: <b className="text-white">{fmt(result.main)}</b></span>}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="font-semibold">Scan not recorded</p>
                    <p className="text-sm text-slate-300">{result.message}</p>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Recent scans */}
        {history.length > 0 && (
          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">This session</h2>
            <ul className="divide-y divide-white/5 overflow-hidden rounded-2xl bg-white/5 ring-1 ring-white/10">
              {history.map((h) => (
                <li key={h.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className={cx('rounded-md px-1.5 py-0.5 text-[10px] font-bold', !h.ok ? 'bg-rose-500/20 text-rose-300' : h.mode === 'in' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300')}>
                    {h.ok ? h.mode.toUpperCase() : 'FAIL'}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm">{h.ok ? h.name : h.barcode}</span>
                  <span className="text-sm tabular-nums text-slate-300">{h.ok ? `${h.mode === 'in' ? '+' : '−'}${fmt(h.qty)}` : ''}</span>
                  <span className="text-[11px] tabular-nums text-slate-500">{h.at.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Items on hand */}
        <section className="rounded-2xl bg-white/5 ring-1 ring-white/10">
          <button type="button" onClick={() => setShowItems((v) => !v)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
            <PackageSearch className="size-5 text-gold-400" />
            <span className="flex-1 text-sm font-medium">Scan items on hand <span className="text-slate-500">({items.length})</span></span>
            <ChevronDown className={cx('size-4 text-slate-400 transition', showItems && 'rotate-180')} />
          </button>
          {showItems && (
            <div className="border-t border-white/5 p-3">
              <div className="mb-2 flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                  <input value={itemQuery} onChange={(e) => setItemQuery(e.target.value)} placeholder="Search items"
                    className="w-full rounded-xl border-0 bg-white/5 py-2 pl-9 pr-3 text-sm text-white ring-1 ring-white/10 placeholder:text-slate-500 focus:outline-none focus:ring-gold-400" />
                </div>
                <button type="button" onClick={loadItems} className="rounded-xl bg-white/5 px-3 ring-1 ring-white/10" aria-label="Reload items">
                  <RefreshCw className={cx('size-4', loadingItems && 'animate-spin')} />
                </button>
              </div>
              {itemsError && <p className="px-1 py-2 text-xs text-rose-300">{itemsError}</p>}
              {!itemsError && filteredItems.length === 0 && (
                <p className="px-1 py-4 text-center text-xs text-slate-500">
                  {loadingItems ? 'Loading…' : 'No items with a barcode yet. The Branch Admin assigns barcodes in Branch Inventory → Ref Inventory.'}
                </p>
              )}
              <ul className="max-h-80 divide-y divide-white/5 overflow-y-auto">
                {filteredItems.map((item) => (
                  <li key={item.stock_inventory_id} className="flex items-center gap-3 px-1 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{item.item_description}</p>
                      <p className="truncate font-mono text-[11px] text-slate-500">{item.barcode || 'No barcode'}</p>
                    </div>
                    <span className="text-sm tabular-nums">{fmt(item.available)} <span className="text-xs text-slate-500">{item.unit_of_measure}</span></span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </main>

      {/* Confirm sheet for camera scans */}
      {pending && (
        <div className="fixed inset-0 z-40 flex items-end bg-slate-950/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Confirm scan">
          <div className="w-full rounded-t-3xl bg-white p-5 pb-[var(--bottom-clear)] text-slate-900 shadow-2xl">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-200" />
            <p className={cx('text-xs font-bold uppercase tracking-wider', isIn ? 'text-emerald-600' : 'text-rose-600')}>
              {isIn ? 'Stock IN · Main → Ref' : 'Stock OUT · remove from Ref'}
            </p>
            <p className="mt-1 text-xl font-semibold">{pendingItem?.item_description ?? 'Unknown barcode'}</p>
            <p className="font-mono text-xs text-slate-500">{pending.barcode}</p>
            {pendingItem ? (
              <p className="mt-2 text-sm text-slate-600">On hand (Ref): <b>{fmt(pendingItem.available)} {pendingItem.unit_of_measure}</b></p>
            ) : (
              <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">This barcode is not on this branch's scan list. It will probably be rejected.</p>
            )}
            <div className="mt-4 flex items-center justify-between rounded-2xl bg-slate-100 px-4 py-3">
              <span className="text-sm text-slate-600">Quantity</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setQuantity((q) => Math.max(1, Number(q) - 1))} className="grid size-10 place-items-center rounded-xl bg-white shadow-sm" aria-label="Decrease quantity"><Minus className="size-4" /></button>
                <span className="w-12 text-center text-xl font-semibold tabular-nums">{quantity}</span>
                <button type="button" onClick={() => setQuantity((q) => Number(q) + 1)} className="grid size-10 place-items-center rounded-xl bg-white shadow-sm" aria-label="Increase quantity"><Plus className="size-4" /></button>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-[1fr_2fr] gap-3">
              <button type="button" onClick={() => setPending(null)} disabled={busy} className="rounded-2xl bg-slate-100 py-4 text-sm font-semibold text-slate-700">Cancel</button>
              <button type="button" onClick={() => submitScan(pending.barcode)} disabled={busy}
                className={cx('rounded-2xl py-4 text-sm font-bold text-white shadow-lg disabled:opacity-60', isIn ? 'bg-emerald-500 shadow-emerald-500/30' : 'bg-rose-500 shadow-rose-500/30')}>
                {busy ? 'Recording…' : `Confirm ${isIn ? 'IN' : 'OUT'} ${quantity}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function PhoneScanner() {
  return (
    <DeviceGate
      roles={['scanner_device', 'branch_admin']}
      icon={ScanBarcode}
      title="Stock scanner"
      description="Sign in with this branch's scanner account to scan items in and out of inventory with the phone camera."
      manifest="/scanner.webmanifest"
    >
      {(workspace) => <ScannerApp key={workspace.profile.session_token} workspace={workspace} />}
    </DeviceGate>
  )
}
