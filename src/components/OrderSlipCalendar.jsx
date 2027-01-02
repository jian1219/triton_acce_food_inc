import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cx } from './ui'

/*
  The month calendar on top of Order Slips: green days have slips, with each branch and its photos.
  days: [{ branch_id, branch_name, slip_date, photo_count }]. Click a day to open it below.
*/

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const monthOf = (dateKey) => dateKey.slice(0, 7)
const moveMonth = (month, step) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 7)
}
const monthLabel = (month) => new Date(`${month}-01T12:00:00`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
const dayLabel = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const shortBranch = (name) => name.replace('Tuna Republik ', '')

export default function OrderSlipCalendar({ days, loading, error, date, today, onSelectDate }) {
  // The month follows the chosen day until someone turns the page to another month.
  const [turned, setTurned] = useState({ date, month: monthOf(date) })
  const month = turned.date === date ? turned.month : monthOf(date)
  const showMonth = (next) => setTurned({ date, month: next })

  const byDate = useMemo(() => {
    const map = new Map()
    days.forEach((row) => map.set(row.slip_date, [...(map.get(row.slip_date) ?? []), row]))
    return map
  }, [days])
  const inMonth = [...byDate.entries()].filter(([key]) => monthOf(key) === month)
  const latest = [...byDate.keys()].sort().at(-1)
  const [year, number] = month.split('-').map(Number)
  const blanks = new Date(Date.UTC(year, number - 1, 1)).getUTCDay()
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate()

  return (
    <section aria-labelledby="order-slip-calendar" className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h3 id="order-slip-calendar" className="font-semibold text-slate-900">Days with order slips</h3>
          <p className="text-sm text-slate-500">Green days have slips. The number is the photos sent. Click a day to open it.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => showMonth(moveMonth(month, -1))} className="rounded-xl p-2 text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50" aria-label="Previous month"><ChevronLeft className="size-4" /></button>
          <span className="min-w-32 text-center text-sm font-semibold text-slate-900" aria-live="polite">{monthLabel(month)}</span>
          <button type="button" disabled={month >= monthOf(today)} onClick={() => showMonth(moveMonth(month, 1))} className="rounded-xl p-2 text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-40" aria-label="Next month"><ChevronRight className="size-4" /></button>
        </div>
      </div>

      {error ? <p className="mt-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p> : (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 text-sm text-slate-600">
          {loading ? 'Loading the days with slips…'
            : inMonth.length ? `${plural(inMonth.length, 'day')} with slips this month · ${plural(inMonth.reduce((sum, [, rows]) => sum + rows.reduce((n, row) => n + row.photo_count, 0), 0), 'photo')}`
              : 'No slips in this month.'}
          {!loading && !inMonth.length && latest && (
            <button type="button" onClick={() => onSelectDate(latest)} className="font-semibold text-brand-700 hover:underline">Go to the latest slips: {dayLabel(latest)}</button>
          )}
        </p>
      )}

      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs font-semibold text-slate-500 sm:gap-1.5">
        {WEEKDAYS.map((day) => <div key={day}>{day}</div>)}
      </div>
      <div className="mt-1.5 grid grid-cols-7 gap-1 sm:gap-1.5">
        {Array.from({ length }, (_, index) => {
          const key = `${month}-${String(index + 1).padStart(2, '0')}`
          const rows = byDate.get(key) ?? []
          const total = rows.reduce((sum, row) => sum + row.photo_count, 0)
          const summary = rows.length ? rows.map((row) => `${shortBranch(row.branch_name)} ${plural(row.photo_count, 'photo')}`).join(', ') : 'No slips'
          const selected = key === date
          return (
            <button
              key={key}
              type="button"
              disabled={key > today}
              onClick={() => onSelectDate(key)}
              style={index === 0 ? { gridColumnStart: blanks + 1 } : undefined}
              title={summary}
              aria-label={`${dayLabel(key)}: ${summary}`}
              aria-pressed={selected}
              className={cx('flex min-h-14 min-w-0 flex-col rounded-lg p-1.5 text-left transition disabled:opacity-40 sm:min-h-[4.5rem]',
                rows.length ? 'bg-emerald-100 hover:bg-emerald-200' : 'bg-white enabled:hover:bg-slate-50',
                selected ? 'shadow-md ring-[3px] ring-brand-800' : rows.length ? 'ring-1 ring-emerald-300' : 'ring-1 ring-slate-200')}
            >
              <span className={cx('self-start text-sm font-semibold', key === today ? 'rounded-full bg-brand-800 px-1.5 text-white' : rows.length ? 'text-emerald-900' : 'text-slate-500')}>{index + 1}</span>
              {rows.length > 0 && <span className="mt-auto text-sm font-bold tabular-nums text-emerald-900 sm:hidden">{total}</span>}
              {rows.length > 0 && (
                <span className="mt-auto hidden w-full space-y-0.5 sm:block">
                  {rows.map((row) => (
                    <span key={row.branch_id} className="flex justify-between gap-1 text-xs leading-tight text-emerald-900">
                      <span className="truncate">{shortBranch(row.branch_name)}</span>
                      <strong className="tabular-nums">{row.photo_count}</strong>
                    </span>
                  ))}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}
