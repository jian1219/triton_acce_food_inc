import { useMemo, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { cx } from '../../components/ui'
import { compact, dayLabel, monthKeyOf, monthTitle, pct, peso, shiftMonth } from '../../lib/financeMonth'
import { manilaToday } from '../../lib/branchFinance'

// Pieces shared by the pages of the Accountant phone app.

const SALES = '#127777' // logo teal, as on the accounting dashboard

export function MonthPicker({ month, onChange }) {
  const button = 'grid size-11 shrink-0 place-items-center rounded-2xl text-slate-600 active:bg-slate-100 disabled:opacity-30'
  return (
    <div className="flex items-center justify-between rounded-2xl bg-white p-1 ring-1 ring-slate-200/80">
      <button type="button" onClick={() => onChange(shiftMonth(month, -1))} className={button} aria-label="Previous month"><ChevronLeft className="size-5" /></button>
      <p className="text-sm font-semibold text-slate-900" aria-live="polite">{monthTitle(month)}</p>
      <button type="button" disabled={month >= monthKeyOf(manilaToday())} onClick={() => onChange(shiftMonth(month, 1))} className={button} aria-label="Next month"><ChevronRight className="size-5" /></button>
    </div>
  )
}

export function Chips({ items, value, onChange, label }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]" role="group" aria-label={label}>
      <div className="flex w-max gap-2">
        {items.map((item) => (
          <button key={item.id} type="button" onClick={() => onChange(item.id)} aria-pressed={value === item.id}
            className={cx('min-h-10 rounded-full px-4 text-sm font-semibold ring-1',
              value === item.id ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200')}>
            {item.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder }) {
  return (
    <label className="relative block">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="w-full rounded-2xl bg-white py-3 pl-10 pr-3 text-base text-slate-900 outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-brand-600" />
    </label>
  )
}

// "12.3% vs last month"; for expenses going up is not good.
export function Change({ current, previous, goodWhenUp = true, label, dark = false }) {
  if (!previous) return null
  const change = ((current - previous) / Math.abs(previous)) * 100
  const good = change >= 0 === goodWhenUp
  const Icon = change >= 0 ? ArrowUpRight : ArrowDownRight
  return (
    <span className={cx('inline-flex items-center gap-0.5 text-xs font-semibold', dark ? 'text-white' : good ? 'text-emerald-700' : 'text-rose-700')}>
      <Icon className="size-3.5" aria-hidden="true" />{Math.abs(change).toFixed(1)}% <span className={cx('font-normal', dark ? 'text-brand-100' : 'text-slate-500')}>{label}</span>
    </span>
  )
}

export function TargetBar({ total, dark = false }) {
  if (total.rate === null) return <p className={cx('text-xs', dark ? 'text-brand-100' : 'text-slate-500')}>No sales target set</p>
  return (
    <div>
      <div className={cx('flex justify-between gap-2 text-xs', dark ? 'text-brand-100' : 'text-slate-500')}>
        <span>Target achieved</span>
        <span className={cx('font-semibold tabular-nums', dark ? 'text-white' : 'text-slate-900')}>{pct(total.rate)}</span>
      </div>
      <div className={cx('mt-1.5 h-2 overflow-hidden rounded-full', dark ? 'bg-white/15' : 'bg-slate-100')} role="meter" aria-label="Target achieved" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(total.rate))}>
        <div className={cx('h-full rounded-full', dark ? 'bg-gold-400' : 'bg-brand-700')} style={{ width: `${Math.min(100, total.rate)}%` }} />
      </div>
      <p className={cx('mt-1.5 text-xs', dark ? 'text-brand-100' : 'text-slate-500')}>{peso(total.achieved)} of {peso(total.target)}</p>
    </div>
  )
}

// A month's sales, target, expenses and what is left, for all branches or one.
export function MonthCard({ title, total, previous, vsLabel, onClick }) {
  const Tag = onClick ? 'button' : 'section'
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className="block w-full rounded-3xl bg-brand-800 p-5 text-left text-white">
      <span className="flex items-center justify-between gap-2 text-sm text-brand-100"><span>{title}</span>{onClick && <ChevronRight className="size-5" aria-hidden="true" />}</span>
      <span className="mt-2 block text-xs text-brand-100">Net sales</span>
      <span className="block text-3xl font-semibold tracking-tight tabular-nums">{peso(total.net)}</span>
      <span className="mt-1 block"><Change current={total.net} previous={previous?.net} label={vsLabel} dark /></span>
      <div className="mt-4"><TargetBar total={total} dark /></div>
      <dl className="mt-4 space-y-2 border-t border-white/15 pt-4 text-sm tabular-nums">
        <div className="flex justify-between gap-3"><dt className="text-brand-100">Gross sales</dt><dd className="font-semibold">{peso(total.gross)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-brand-100">Expenses{total.expenseRatio === null ? '' : ` (${pct(total.expenseRatio)} of net sales)`}</dt><dd className="font-semibold">{peso(total.expense)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-brand-100">Sales less expenses</dt><dd className={cx('font-semibold', total.income < 0 && 'text-rose-200')}>{peso(total.income)}</dd></div>
      </dl>
    </Tag>
  )
}

// Gross sales per day; tap a day to read it. The dashed line is the daily target.
export function DailyChart({ days }) {
  const last = useMemo(() => {
    for (let i = days.length - 1; i >= 0; i -= 1) if (days[i].gross > 0) return i
    return days.length - 1
  }, [days])
  const [chosen, setChosen] = useState(null)
  const index = Math.min(chosen ?? last, days.length - 1)
  const active = days[index]
  if (!active || !days.some((day) => day.gross > 0 || day.target > 0)) return <p className="text-sm text-slate-500">No sales recorded for this month yet.</p>

  const W = 328
  const H = 150
  const top = 16
  const base = H - 20
  const max = Math.max(1, ...days.map((day) => Math.max(day.gross, day.target)))
  const band = W / days.length
  const bar = Math.min(24, Math.max(3, band - 2))
  const y = (value) => base - (value / max) * (base - top)
  const hasTarget = days.some((day) => day.target > 0)
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3" aria-live="polite">
        <p className="text-sm font-medium text-slate-600">{dayLabel(active.day)}</p>
        <p className="text-right text-sm text-slate-500"><strong className="text-base tabular-nums text-slate-900">{peso(active.gross)}</strong>{active.target > 0 && ` · ${pct(active.rate, 0)} of target`}</p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 block h-auto w-full" role="group" aria-label="Gross sales per day">
        <line x1="0" x2={W} y1={y(max)} y2={y(max)} stroke="#e2e8f0" />
        <text x="0" y={top - 5} fontSize="11" fill="#64748b">{`₱${compact(max)}`}</text>
        {days.map((day, i) => {
          const x = band * i + (band - bar) / 2
          const h = base - y(day.gross)
          const r = Math.min(4, bar / 2, h)
          return (
            <g key={day.day}>
              {h > 0 && <path fill={SALES} opacity={i === index ? 1 : 0.45} d={`M${x},${base} V${base - h + r} Q${x},${base - h} ${x + r},${base - h} H${x + bar - r} Q${x + bar},${base - h} ${x + bar},${base - h + r} V${base} Z`} />}
              {day.target > 0 && <line x1={band * i} x2={band * (i + 1)} y1={y(day.target)} y2={y(day.target)} stroke="#64748b" strokeWidth="1.5" strokeDasharray="3 2" />}
              {(i === 0 || i === days.length - 1 || (i + 1) % 5 === 0) && !(i !== days.length - 1 && days.length - 1 - i < 3 && i !== 0) && (
                <text x={Math.min(W - 7, Math.max(5, band * i + band / 2))} y={H - 5} textAnchor="middle" fontSize="11" fill="#64748b">{Number(day.day.slice(8))}</text>
              )}
              <rect x={band * i} y="0" width={band} height={H} fill="transparent" role="button" tabIndex={0} aria-pressed={i === index}
                aria-label={`${dayLabel(day.day)}: ${peso(day.gross)}${day.target > 0 ? `, target ${peso(day.target)}` : ''}`}
                onClick={() => setChosen(i)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') setChosen(i) }} />
            </g>
          )
        })}
        <line x1="0" x2={W} y1={base} y2={base} stroke="#cbd5e1" />
      </svg>
      <p className="mt-1 text-xs text-slate-500">{hasTarget ? 'Dashed line: daily target. ' : ''}Tap a day to see its sales.</p>
    </div>
  )
}

export function Loading({ children = 'Loading…' }) {
  return <p className="py-6 text-center text-sm text-slate-500" role="status">{children}</p>
}

export function LoadError({ message, onRetry }) {
  return (
    <div className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-700" role="alert">
      <p>{message}</p>
      {onRetry && <button type="button" onClick={onRetry} className="mt-2 font-semibold underline">Try again</button>}
    </div>
  )
}
