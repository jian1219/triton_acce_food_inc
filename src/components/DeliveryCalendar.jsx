import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Pencil } from 'lucide-react'
import { formatQuantity } from '../lib/stockFlow'

/*
  Delivery calendar (same look as the FIFO receiving calendar).
  Each day a stock request (HOITF) was delivered to a branch is shaded: darker = more items.
  Click a day to see which branch got which items on that day.
  `records` come from groupDeliveryRecords().
*/

const MANILA = 'Asia/Manila'
const dayKeyOf = (value) => new Intl.DateTimeFormat('en-CA', { timeZone: MANILA }).format(new Date(value))
const todayKey = () => dayKeyOf(Date.now())
const timeOf = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: MANILA, hour: 'numeric', minute: '2-digit' }).format(new Date(value))
const longDay = (key) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}
const monthLabel = (y, m) => new Date(y, m, 1).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
const pluralWord = (n, word) => (Number(n) === 1 ? word : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : word.endsWith('ch') ? `${word}es` : `${word}s`)
const plural = (n, word) => `${formatQuantity(n)} ${pluralWord(n, word)}`
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const SHADES = [
  'bg-sky-100 border-sky-300',
  'bg-sky-200 border-sky-400',
  'bg-sky-300 border-sky-500',
  'bg-sky-400 border-sky-600',
]
const shadeFor = (value, max) => SHADES[Math.min(SHADES.length - 1, Math.floor((value / Math.max(max, 1)) * SHADES.length))]

// onEditDate(record): Super Admin only, adds a button to correct the delivery date. openDay: the day to
// show first ('2026-12-26').
export default function DeliveryCalendar({ records = [], onEditDate, openDay }) {
  const [month, setMonth] = useState(() => {
    const [y, m] = (openDay ?? todayKey()).split('-').map(Number)
    return { y, m: m - 1 }
  })
  const [selectedDay, setSelectedDay] = useState(() => openDay ?? todayKey())

  const days = useMemo(() => {
    const map = new Map()
    records.forEach((record) => {
      if (!record.deliveredAt) return
      const key = dayKeyOf(record.deliveredAt)
      const day = map.get(key) ?? { quantity: 0, lines: 0, branches: new Set(), deliveries: [] }
      record.items.forEach((item) => { day.quantity += Number(item.quantity_delivered ?? 0) })
      day.lines += record.items.length
      day.branches.add(record.branchName)
      day.deliveries.push(record)
      map.set(key, day)
    })
    map.forEach((day) => day.deliveries.sort((a, b) => String(a.deliveredAt).localeCompare(String(b.deliveredAt))))
    return map
  }, [records])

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
    return {
      cells,
      max: Math.max(0, ...inMonth.map((c) => c.info?.quantity ?? 0)),
      quantity: inMonth.reduce((sum, c) => sum + (c.info?.quantity ?? 0), 0),
      deliveries: inMonth.reduce((sum, c) => sum + (c.info?.deliveries.length ?? 0), 0),
      deliveryDays: inMonth.filter((c) => c.info).length,
    }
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

  const selected = days.get(selectedDay)
  const today = todayKey()

  return (
    <section aria-labelledby="delivery-calendar-title" className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="delivery-calendar-title" className="text-lg font-semibold text-slate-900">Delivery calendar</h2>
          <p className="text-sm text-slate-500">
            Blue days are days stock requests were delivered to branches. Click a day to see what items went out.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {monthLabel(month.y, month.m)}: {plural(calendar.quantity, 'item')} delivered in {plural(calendar.deliveries, 'delivery')} on {plural(calendar.deliveryDays, 'day')}
          </p>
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

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div>
          <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold uppercase tracking-wide text-slate-500">
            {WEEKDAYS.map((w) => <div key={w} className="py-1">{w}</div>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1.5">
            {calendar.cells.map((cell, index) => {
              if (!cell) return <div key={`blank-${index}`} aria-hidden="true" />
              const info = cell.info
              const isSelected = cell.key === selectedDay
              const tone = info ? shadeFor(info.quantity, calendar.max) : 'bg-white border-slate-200'
              const summary = info
                ? `${plural(info.quantity, 'item')} delivered to ${plural(info.branches.size, 'branch')}`
                : ''
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDay(cell.key)}
                  title={summary || 'No deliveries'}
                  aria-label={`${longDay(cell.key)}: ${summary || 'no deliveries'}`}
                  aria-pressed={isSelected}
                  className={`flex min-h-20 flex-col items-start rounded-xl border p-1.5 text-left transition hover:border-sky-600 sm:min-h-24 sm:p-2 ${tone} ${isSelected ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`}
                >
                  <span className={`text-sm font-semibold ${cell.key === today ? 'rounded-full bg-slate-900 px-1.5 text-white' : 'text-slate-700'}`}>{cell.d}</span>
                  {info && (
                    <span className="mt-auto w-full">
                      <span className="block text-sm font-bold leading-tight text-slate-900">{formatQuantity(info.quantity)}</span>
                      <span className="block text-[11px] leading-tight text-slate-700">
                        items · {plural(info.branches.size, 'branch')}
                      </span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600" aria-label="Calendar legend">
            <span className="flex items-center gap-1.5">
              Fewer
              {SHADES.map((s) => <span key={s} className={`inline-block h-3.5 w-5 rounded border ${s}`} aria-hidden="true" />)}
              More items delivered
            </span>
            <span className="flex items-center gap-1.5"><span className="rounded-full bg-slate-900 px-1.5 text-white">{Number(today.slice(8))}</span>Today</span>
          </div>
        </div>

        <aside aria-live="polite" className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <h3 className="font-semibold text-slate-900">{longDay(selectedDay)}</h3>
          {!selected ? (
            <p className="mt-2 text-sm text-slate-500">No stock requests were delivered on this day.</p>
          ) : (
            <>
              <p className="mt-1 text-sm text-slate-600">
                <strong className="text-slate-900">{plural(selected.quantity, 'item')}</strong> delivered in {plural(selected.deliveries.length, 'delivery')}
              </p>
              <ul className="mt-3 max-h-[480px] space-y-3 overflow-y-auto pr-1">
                {selected.deliveries.map((record) => (
                  <li key={record.preparationId} className="rounded-lg border border-slate-200 bg-white p-2.5 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-900">{record.branchName}</span>
                      <span className="whitespace-nowrap text-xs text-slate-500">{timeOf(record.deliveredAt)}</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      HOITF {record.hoitfNumber ?? '—'} · {record.isAutoReceived ? 'Received automatically, not counted' : record.isReceived ? 'Counted by branch' : 'Waiting for branch count'}
                    </div>
                    {onEditDate && (
                      <button
                        type="button"
                        onClick={() => onEditDate(record)}
                        aria-label={`Change delivery date of HOITF ${record.hoitfNumber ?? ''}`}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50"
                      >
                        <Pencil size={13} aria-hidden="true" /> Change date
                      </button>
                    )}
                    <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
                      {record.items.map((item) => (
                        <li key={item.request_id} className="flex items-start justify-between gap-2 py-1.5 text-xs">
                          <span>
                            <span className="block font-medium text-slate-800">{item.item_description}</span>
                            <span className="block text-slate-500">{item.stock_no}</span>
                          </span>
                          <span className="whitespace-nowrap font-bold text-slate-900">
                            {formatQuantity(item.quantity_delivered)} <span className="font-normal text-slate-500">{item.unit_of_measure}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </section>
  )
}
