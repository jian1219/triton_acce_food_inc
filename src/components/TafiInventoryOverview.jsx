import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, PackageCheck, PackagePlus, Pencil, Wallet } from 'lucide-react'
import { rankBatchesByItem } from '../lib/stockFifo'
import { listAccountantStockBatches, listTafiAdminStockBatches } from '../lib/supabase'

const StockReceivedDateModal = lazy(() => import('../Pages/Super_Admin/Stock_Received_Date_Modal'))

/*
  TAFI Admin > TAFI Stock Inventory > Overview.

  1. Totals at a glance.
  2. Receiving calendar: each day stock came in is shaded (darker = more items) and says how many
     items and batches were received; click a day to see exactly what came in.
  3. All items combined: one line per stock no., adding up every barcode and every batch no matter
     when it was delivered; open a line to see its barcodes and batches (oldest first).
*/

const MANILA = 'Asia/Manila'
const dayKeyOf = (value) => new Intl.DateTimeFormat('en-CA', { timeZone: MANILA }).format(new Date(value)) // YYYY-MM-DD
const todayKey = () => dayKeyOf(Date.now())
const qty = (value) => Number(value ?? 0).toLocaleString('en-PH', { maximumFractionDigits: 3 })
const peso = (value) => `₱${Number(value ?? 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const shortDate = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: MANILA, month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value))
const timeOf = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: MANILA, hour: 'numeric', minute: '2-digit' }).format(new Date(value))
const longDay = (key) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}
const monthLabel = (y, m) => new Date(y, m, 1).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
const plural = (n, word) => `${qty(n)} ${word}${Number(n) === 1 ? '' : word.endsWith('ch') ? 'es' : 's'}`
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const SOURCE_LABEL = { opening: 'Opening stock', adjustment: 'Count correction', receive: 'Received', scan: 'Scanned in' }

// Shade of a receiving day: one hue, light to dark by how many items came in (relative to the
// busiest day of the month). The text in the cell always says the number too.
const SHADES = [
  'bg-emerald-100 border-emerald-300',
  'bg-emerald-200 border-emerald-400',
  'bg-emerald-300 border-emerald-500',
  'bg-emerald-400 border-emerald-600',
]
const shadeFor = (value, max) => SHADES[Math.min(SHADES.length - 1, Math.floor((value / Math.max(max, 1)) * SHADES.length))]

const FILTERS = [
  { id: 'all', label: 'All items' },
  { id: 'in', label: 'In stock' },
  { id: 'low', label: 'Low / re-order' },
  { id: 'out', label: 'Out of stock' },
  { id: 'noPrice', label: 'Needs price' },
  { id: 'multi', label: 'Several barcodes' },
]

// canEditDate: Super Admin only, a button to correct the day a batch came in.
// role "tafi" (TAFI Admin) or "accountant"; onOpenTab opens Batches (FIFO), where the TAFI Admin receives stock and the Accountant sets prices.
export default function TafiInventoryOverview({ sessionToken, stockItems = [], onOpenTab, role = 'tafi', canEditDate = false }) {
  const isAccountant = role === 'accountant'
  const [batches, setBatches] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [month, setMonth] = useState(() => {
    const [y, m] = todayKey().split('-').map(Number)
    return { y, m: m - 1 }
  })
  const [selectedDay, setSelectedDay] = useState(todayKey)
  const [editing, setEditing] = useState(null)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [expanded, setExpanded] = useState(() => new Set())

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error: loadError } = await (isAccountant ? listAccountantStockBatches : listTafiAdminStockBatches)(sessionToken, true)
    setLoading(false)
    if (loadError) return setError(loadError.message)
    setError('')
    setBatches(rankBatchesByItem(data ?? []))
  }, [sessionToken, isAccountant])
  useEffect(() => { load() }, [load])

  // ---- receiving calendar data: per Manila day ----
  const days = useMemo(() => {
    const map = new Map()
    batches.forEach((b) => {
      const key = dayKeyOf(b.received_at)
      const day = map.get(key) ?? { received: 0, receivedBatches: 0, opening: 0, adjusted: 0, items: new Set(), batches: [] }
      if (b.source === 'opening') day.opening += Number(b.quantity_in)
      else if (b.source === 'adjustment') day.adjusted += Number(b.quantity_in)
      else {
        day.received += Number(b.quantity_in)
        day.receivedBatches += 1
        day.items.add(b.stock_no)
      }
      day.batches.push(b)
      map.set(key, day)
    })
    map.forEach((day) => day.batches.sort((a, b) => new Date(a.received_at) - new Date(b.received_at) || a.batch_id - b.batch_id))
    return map
  }, [batches])

  const calendar = useMemo(() => {
    const first = new Date(month.y, month.m, 1)
    const count = new Date(month.y, month.m + 1, 0).getDate()
    const cells = Array.from({ length: first.getDay() }, () => null)
    for (let d = 1; d <= count; d += 1) {
      const key = `${month.y}-${String(month.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      cells.push({ d, key, info: days.get(key) })
    }
    while (cells.length % 7) cells.push(null)
    const inMonth = cells.filter(Boolean)
    const max = Math.max(0, ...inMonth.map((c) => c.info?.received ?? 0))
    const received = inMonth.reduce((sum, c) => sum + (c.info?.received ?? 0), 0)
    const receivedBatches = inMonth.reduce((sum, c) => sum + (c.info?.receivedBatches ?? 0), 0)
    const receivingDays = inMonth.filter((c) => c.info?.received).length
    return { cells, max, received, receivedBatches, receivingDays }
  }, [days, month])

  const moveMonth = (step) => setMonth(({ y, m }) => {
    const next = new Date(y, m + step, 1)
    return { y: next.getFullYear(), m: next.getMonth() }
  })
  const goToday = () => {
    const key = todayKey()
    const [y, m] = key.split('-').map(Number)
    setMonth({ y, m: m - 1 })
    setSelectedDay(key)
  }

  // ---- all items combined (per stock no.) ----
  const items = useMemo(() => {
    const map = new Map()
    const ensure = (stockNo, base) => {
      if (!map.has(stockNo)) {
        map.set(stockNo, {
          stockNo,
          description: base.item_description,
          unit: base.unit_of_measure,
          category: base.category ?? '',
          available: null,
          reorder: null,
          batches: [],
        })
      }
      return map.get(stockNo)
    }
    stockItems.forEach((s) => {
      const item = ensure(s.stock_no, s)
      item.available = (item.available ?? 0) + Number(s.available ?? 0)
      if (s.re_order_level != null) item.reorder = Math.max(item.reorder ?? 0, Number(s.re_order_level))
      if (s.category) item.category = s.category
    })
    batches.forEach((b) => ensure(b.stock_no, b).batches.push(b))

    return [...map.values()].map((item) => {
      const open = item.batches.filter((b) => Number(b.quantity_remaining) > 0)
        .sort((a, b) => new Date(a.received_at) - new Date(b.received_at) || a.batch_id - b.batch_id)
      const batchOnHand = open.reduce((sum, b) => sum + Number(b.quantity_remaining), 0)
      // The batches are loaded fresh here, so they are the count; an item with no batches uses its listed count.
      const onHand = item.batches.length ? batchOnHand : Number(item.available ?? 0)
      const prices = open.map((b) => b.unit_cost).filter((c) => c !== null).map(Number)
      const noPrice = open.filter((b) => b.unit_cost === null)
      const barcodes = new Map()
      item.batches.forEach((b) => {
        const entry = barcodes.get(b.barcode) ?? { barcode: b.barcode, onHand: 0, batches: [] }
        entry.onHand += Number(b.quantity_remaining)
        entry.batches.push(b)
        barcodes.set(b.barcode, entry)
      })
      barcodes.forEach((entry) => entry.batches.sort((a, b) => new Date(a.received_at) - new Date(b.received_at) || a.batch_id - b.batch_id))
      const lastIn = item.batches.filter((b) => b.source !== 'opening' && b.source !== 'adjustment')
        .reduce((latest, b) => (!latest || new Date(b.received_at) > new Date(latest) ? b.received_at : latest), null)
      return {
        ...item,
        onHand,
        open,
        barcodes: [...barcodes.values()].sort((a, b) => b.onHand - a.onHand),
        minPrice: prices.length ? Math.min(...prices) : null,
        maxPrice: prices.length ? Math.max(...prices) : null,
        value: open.reduce((sum, b) => sum + (b.unit_cost === null ? 0 : Number(b.quantity_remaining) * Number(b.unit_cost)), 0),
        noPriceQty: noPrice.reduce((sum, b) => sum + Number(b.quantity_remaining), 0),
        oldest: open[0]?.received_at ?? null,
        lastIn,
        low: item.reorder > 0 && onHand > 0 && onHand <= item.reorder,
      }
    }).sort((a, b) => a.stockNo.localeCompare(b.stockNo, undefined, { numeric: true }))
  }, [stockItems, batches])

  const totals = useMemo(() => ({
    itemsInStock: items.filter((i) => i.onHand > 0).length,
    items: items.length,
    onHand: items.reduce((sum, i) => sum + i.onHand, 0),
    value: items.reduce((sum, i) => sum + i.value, 0),
    noPriceQty: items.reduce((sum, i) => sum + i.noPriceQty, 0),
    noPriceItems: items.filter((i) => i.noPriceQty > 0).length,
    low: items.filter((i) => i.low).length,
    out: items.filter((i) => i.onHand <= 0).length,
  }), [items])

  const visibleItems = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return items.filter((i) => {
      if (filter === 'in' && !(i.onHand > 0)) return false
      if (filter === 'low' && !i.low) return false
      if (filter === 'out' && i.onHand > 0) return false
      if (filter === 'noPrice' && !i.noPriceQty) return false
      if (filter === 'multi' && i.barcodes.length < 2) return false
      if (!words.length) return true
      const text = `${i.stockNo} ${i.description} ${i.category} ${i.barcodes.map((b) => b.barcode).join(' ')}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
  }, [items, search, filter])

  const toggle = (stockNo) => setExpanded((current) => {
    const next = new Set(current)
    if (next.has(stockNo)) next.delete(stockNo)
    else next.add(stockNo)
    return next
  })

  const onDateSaved = ({ date, message }) => {
    const [y, m] = date.split('-').map(Number)
    setEditing(null)
    setNotice(message)
    setMonth({ y, m: m - 1 })
    setSelectedDay(date)
    load()
  }

  const selected = days.get(selectedDay)
  const today = todayKey()

  return (
    <div className="space-y-6">
      {editing && createPortal(
        <Suspense fallback={null}>
          <StockReceivedDateModal batch={editing} onClose={() => setEditing(null)} onSaved={onDateSaved}
            sameDay={(days.get(dayKeyOf(editing.received_at))?.batches ?? []).filter((b) => b.source !== 'opening')} />
        </Suspense>,
        document.body,
      )}
      {error && <p className="accountant-inventory-error" role="alert">{error}</p>}

      {/* 1. At a glance */}
      <section data-part="stock-overview#glance" aria-label="Inventory at a glance" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={PackageCheck} label="Items on hand" value={qty(totals.onHand)}
          note={`${totals.itemsInStock} of ${totals.items} items in stock`} />
        <Tile icon={Wallet} label="Stock value" value={peso(totals.value)}
          note={totals.noPriceQty
            ? `${qty(totals.noPriceQty)} pcs ${isAccountant ? 'still need your price' : 'waiting for the Accountant price'}`
            : 'Every batch has a price'}
          warn={totals.noPriceQty > 0} />
        <Tile icon={CalendarDays} label={`Received in ${monthLabel(month.y, month.m)}`} value={qty(calendar.received)}
          note={`${plural(calendar.receivedBatches, 'batch')} on ${plural(calendar.receivingDays, 'day')}`} />
        <Tile icon={AlertTriangle} label="Needs attention" value={`${totals.low + totals.out}`}
          note={`${totals.low} low / re-order · ${totals.out} out of stock`} warn={totals.low + totals.out > 0} />
      </section>

      {/* 2. Receiving calendar */}
      <section data-part="stock-overview#calendar" aria-labelledby="tafi-receiving-calendar" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="tafi-receiving-calendar" className="text-lg font-semibold text-slate-900">Receiving calendar</h2>
            <p className="text-sm text-slate-500">Green days are days stock came in. Click a day to see what was received.</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="accountant-inventory-add-toggle" onClick={() => moveMonth(-1)} aria-label="Previous month">
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span className="min-w-36 text-center font-semibold text-slate-800">{monthLabel(month.y, month.m)}</span>
            <button type="button" className="accountant-inventory-add-toggle" onClick={() => moveMonth(1)} aria-label="Next month">
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <button type="button" className="accountant-inventory-add-toggle" onClick={goToday}>Today</button>
          </div>
        </div>

        {notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div>
            <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold uppercase tracking-wide text-slate-500">
              {WEEKDAYS.map((w) => <div key={w} className="py-1">{w}</div>)}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1.5">
              {calendar.cells.map((cell, index) => {
                if (!cell) return <div key={`blank-${index}`} aria-hidden="true" />
                const info = cell.info
                const received = info?.received ?? 0
                const isSelected = cell.key === selectedDay
                const tone = received
                  ? shadeFor(received, calendar.max)
                  : info?.opening || info?.adjusted
                    ? 'bg-slate-100 border-slate-300'
                    : 'bg-white border-slate-200'
                const summary = [
                  received ? `${plural(received, 'item')} received in ${plural(info.receivedBatches, 'batch')}` : '',
                  info?.opening ? `${qty(info.opening)} opening stock` : '',
                  info?.adjusted ? `${qty(info.adjusted)} added by count correction` : '',
                ].filter(Boolean).join(', ')
                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setSelectedDay(cell.key)}
                    title={summary || 'Nothing received'}
                    aria-label={`${longDay(cell.key)}: ${summary || 'nothing received'}`}
                    aria-pressed={isSelected}
                    className={`flex min-h-20 flex-col items-start rounded-xl border p-1.5 text-left transition hover:border-emerald-600 sm:min-h-24 sm:p-2 ${tone} ${isSelected ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`}
                  >
                    <span className={`text-sm font-semibold ${cell.key === today ? 'rounded-full bg-slate-900 px-1.5 text-white' : 'text-slate-700'}`}>{cell.d}</span>
                    {received > 0 && (
                      <span className="mt-auto w-full">
                        <span className="block text-sm font-bold leading-tight text-slate-900">{qty(received)}</span>
                        <span className="block text-[11px] leading-tight text-slate-700">
                          items in · {plural(info.receivedBatches, 'batch')}
                        </span>
                      </span>
                    )}
                    {!received && info?.opening > 0 && (
                      <span className="mt-auto block text-[11px] leading-tight text-slate-600">Opening stock<br />{qty(info.opening)}</span>
                    )}
                    {!received && !info?.opening && info?.adjusted > 0 && (
                      <span className="mt-auto block text-[11px] leading-tight text-slate-600">Correction +{qty(info.adjusted)}</span>
                    )}
                  </button>
                )
              })}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600" aria-label="Calendar legend">
              <span className="flex items-center gap-1.5">
                Fewer
                {SHADES.map((s) => <span key={s} className={`inline-block h-3.5 w-5 rounded border ${s}`} aria-hidden="true" />)}
                More items received
              </span>
              <span className="flex items-center gap-1.5"><span className="inline-block h-3.5 w-5 rounded border border-slate-300 bg-slate-100" aria-hidden="true" />Opening stock / correction</span>
              <span className="flex items-center gap-1.5"><span className="rounded-full bg-slate-900 px-1.5 text-white">{Number(today.slice(8))}</span>Today</span>
            </div>
          </div>

          {/* Selected day */}
          <aside aria-live="polite" className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h3 className="font-semibold text-slate-900">{longDay(selectedDay)}</h3>
            {!selected ? (
              <p className="mt-2 text-sm text-slate-500">Nothing was received on this day.</p>
            ) : (
              <>
                <p className="mt-1 text-sm text-slate-600">
                  {selected.received > 0
                    ? <><strong className="text-slate-900">{plural(selected.received, 'item')}</strong> received in {plural(selected.receivedBatches, 'batch')} ({plural(selected.items.size, 'kind')} of item)</>
                    : 'No deliveries received.'}
                  {selected.opening > 0 && <> · {qty(selected.opening)} opening stock</>}
                </p>
                <ul className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
                  {selected.batches.map((b) => (
                    <li key={b.batch_id} className="rounded-lg border border-slate-200 bg-white p-2.5 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium text-slate-900">{b.item_description}</span>
                        <span className="whitespace-nowrap font-bold text-slate-900">+{qty(b.quantity_in)}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {b.stock_no} · {b.batch_no} · {SOURCE_LABEL[b.source] ?? b.source} {timeOf(b.received_at)}
                        {b.received_by ? ` by ${b.received_by}` : ''}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-600">
                        <span>{b.unit_cost === null ? <span className="font-semibold text-rose-600">No price</span> : `${peso(b.unit_cost)} each`}</span>
                        {b.reference && <span>DR {b.reference}</span>}
                        <span>{qty(b.quantity_remaining)} left</span>
                      </div>
                      {canEditDate && b.source !== 'opening' && (
                        <button
                          type="button"
                          onClick={() => { setNotice(''); setEditing(b) }}
                          aria-label={`Change date of ${b.item_description} ${b.batch_no}`}
                          className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50"
                        >
                          <Pencil size={13} aria-hidden="true" /> Change date
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </aside>
        </div>
      </section>

      {/* 3. All items combined */}
      <section data-part="stock-overview#items" aria-labelledby="tafi-combined-items" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="tafi-combined-items" className="text-lg font-semibold text-slate-900">All items (combined)</h2>
            <p className="text-sm text-slate-500">
              Each item adds up all its barcodes and all its batches, whenever they were delivered. Click an item to see them.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onOpenTab && (
              <button data-write type="button" className="accountant-inventory-add-toggle" onClick={() => onOpenTab(isAccountant ? 'prices' : 'batches')}>
                <PackagePlus size={16} aria-hidden="true" /> {isAccountant ? 'Set batch prices' : 'Receive stock'}
              </button>
            )}
            <button type="button" className="accountant-inventory-add-toggle" onClick={load} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search item, stock no. or barcode"
            aria-label="Search items"
            className="min-w-60 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter items">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                aria-pressed={filter === f.id}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${filter === f.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <p className="mb-2 text-xs text-slate-500">{visibleItems.length} of {items.length} items</p>

        {loading && !batches.length ? (
          <p className="accountant-inventory-empty" role="status">Loading items…</p>
        ) : visibleItems.length === 0 ? (
          <p className="accountant-inventory-empty">No items match.</p>
        ) : (
          <div className="accountant-inventory-table-wrap">
            <table className="accountant-inventory-table">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">On hand</th>
                  <th scope="col">Barcodes</th>
                  <th scope="col">Batches with stock</th>
                  <th scope="col">Price per item</th>
                  <th scope="col">Value</th>
                  <th scope="col">Oldest stock</th>
                  <th scope="col">Last received</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((i) => {
                  const open = expanded.has(i.stockNo)
                  const status = i.onHand <= 0
                    ? { label: 'Out of stock', tone: 'bg-rose-100 text-rose-800' }
                    : i.low
                      ? { label: 'Low · re-order', tone: 'bg-amber-100 text-amber-800' }
                      : { label: 'In stock', tone: 'bg-emerald-100 text-emerald-800' }
                  return (
                    <Fragment key={i.stockNo}>
                      <tr className="cursor-pointer hover:bg-slate-50" onClick={() => toggle(i.stockNo)}>
                        <td>
                          <button
                            type="button"
                            className="flex items-start gap-1.5 text-left"
                            aria-expanded={open}
                            aria-label={`${open ? 'Hide' : 'Show'} barcodes and batches of ${i.description}`}
                            onClick={(event) => { event.stopPropagation(); toggle(i.stockNo) }}
                          >
                            <ChevronDown size={16} aria-hidden="true" className={`mt-0.5 shrink-0 transition ${open ? 'rotate-180' : ''}`} />
                            <span>
                              <span className="block font-medium text-slate-900">{i.description}</span>
                              <span className="block text-xs text-slate-500">{i.stockNo}{i.category ? ` · ${i.category}` : ''}</span>
                            </span>
                          </button>
                        </td>
                        <td className="whitespace-nowrap"><strong>{qty(i.onHand)}</strong> <span className="text-xs text-slate-500">{i.unit}</span></td>
                        <td>{i.barcodes.length}</td>
                        <td>{i.open.length}</td>
                        <td className="whitespace-nowrap">
                          {i.minPrice === null
                            ? (i.noPriceQty ? <span className="font-semibold text-rose-600">No price</span> : '—')
                            : i.minPrice === i.maxPrice ? peso(i.minPrice) : `${peso(i.minPrice)} – ${peso(i.maxPrice)}`}
                          {i.minPrice !== null && i.noPriceQty > 0 && <span className="block text-xs text-rose-600">{qty(i.noPriceQty)} pcs no price</span>}
                        </td>
                        <td className="whitespace-nowrap">{i.value ? peso(i.value) : '—'}</td>
                        <td className="whitespace-nowrap">{i.oldest ? shortDate(i.oldest) : '—'}</td>
                        <td className="whitespace-nowrap">{i.lastIn ? shortDate(i.lastIn) : '—'}</td>
                        <td><span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${status.tone}`}>{status.label}</span></td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={9} className="bg-slate-50">
                            {i.barcodes.length === 0 ? (
                              <p className="p-2 text-sm text-slate-500">No barcode batches for this item yet.</p>
                            ) : (
                              <div className="space-y-3 p-2">
                                {i.barcodes.map((bc) => (
                                  <div key={bc.barcode}>
                                    <p className="mb-1 text-xs font-semibold text-slate-600">
                                      Barcode <span className="font-mono">{bc.barcode}</span> · {qty(bc.onHand)} on hand
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                      {bc.batches.map((b) => {
                                        const left = Number(b.quantity_remaining)
                                        return (
                                          <div
                                            key={b.batch_id}
                                            className={`min-w-48 rounded-lg border p-2 text-xs ${left === 0 ? 'border-slate-200 bg-white opacity-60' : b.fifo_order === 1 ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200 bg-white'}`}
                                          >
                                            <div className="flex justify-between gap-2">
                                              <span className="font-semibold text-slate-900">{b.batch_no}</span>
                                              <span className="text-slate-500">
                                                {left === 0 ? 'Used up' : b.fifo_order === 1 ? 'Goes out next' : `${b.fifo_order - 1} before it`}
                                              </span>
                                            </div>
                                            <div className="text-slate-600">{SOURCE_LABEL[b.source] ?? b.source} {shortDate(b.received_at)} {timeOf(b.received_at)}</div>
                                            <div className="mt-1 text-slate-800">
                                              <strong>{qty(left)}</strong> left of {qty(b.quantity_in)} · {b.unit_cost === null ? <span className="font-semibold text-rose-600">No price</span> : `${peso(b.unit_cost)} each`}
                                            </div>
                                            {b.reference && <div className="text-slate-500">DR {b.reference}</div>}
                                          </div>
                                        )
                                      })}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function Tile({ icon: Icon, label, value, note, warn = false }) {
  return (
    <div className={`rounded-2xl border bg-white p-4 ${warn ? 'border-amber-300' : 'border-slate-200'}`}>
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Icon size={16} aria-hidden="true" /> {label}
      </div>
      <div className="mt-1 text-2xl font-bold text-slate-900">{value}</div>
      <div className={`mt-0.5 text-xs ${warn ? 'font-semibold text-amber-700' : 'text-slate-500'}`}>{note}</div>
    </div>
  )
}

