import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronLeft, ChevronRight, Loader2, Target, TrendingUp, Wallet, Receipt, PiggyBank } from 'lucide-react'
import { supabase } from '../lib/client'
import { manilaToday } from '../lib/branchFinance'
import { useLoad } from '../Pages/Employee_Account/employeeUi'
import { cx } from './ui'

/*
  Accounting dashboard: a month's target achievement, sales and expenses for every branch.
  Data: public.finance_month_dashboard (targets, Cash Receipts Journal, Branch CDJ).
  Target achieved = gross sales on the days that have a target ÷ the target of those days.
*/

const SALES = '#127777' // logo teal: the one data series
const INK_SECONDARY = '#64748b' // reference lines (target) use the secondary text colour
const GRID = '#e2e8f0'

const peso = (value, digits = 0) => `₱${Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
const compact = (value) => {
  const v = Math.abs(value)
  if (v >= 1_000_000) return `${(value / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`
  if (v >= 10_000) return `${Math.round(value / 1000)}K`
  return Math.round(value).toLocaleString('en-PH')
}
const pct = (value, digits = 1) => (value === null || !Number.isFinite(value) ? '—' : `${value.toFixed(digits)}%`)
const monthKeyOf = (dateKey) => dateKey.slice(0, 7)
const shiftMonth = (key, delta) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
const monthTitle = (key) => new Date(`${key}-15T00:00:00`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
const dayLabel = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })
const num = (value) => (value === null || value === undefined ? 0 : Number(value))
const dateKeyOf = (value) => (typeof value === 'string' ? value.slice(0, 10) : new Date(value).toISOString().slice(0, 10))

async function loadMonth(sessionToken, key) {
  const { data, error } = await supabase.rpc('finance_month_dashboard', { p_session_token: sessionToken, p_month: `${key}-01` })
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => ({ ...row, day: dateKeyOf(row.day) }))
}

function summarize(rows) {
  const byBranch = new Map()
  const byDay = new Map()
  const blank = () => ({ target: 0, achieved: 0, gross: 0, net: 0, expense: 0, targetDays: 0 })
  for (const row of rows) {
    const target = num(row.target_sales)
    const gross = num(row.gross_sales)
    const b = byBranch.get(row.branch_id) ?? { id: row.branch_id, name: row.branch_name, ...blank() }
    const d = byDay.get(row.day) ?? { day: row.day, ...blank() }
    for (const item of [b, d]) {
      item.gross += gross
      item.net += num(row.net_sales)
      item.expense += num(row.expense)
      if (target > 0) {
        item.target += target
        item.achieved += gross
        item.targetDays += 1
      }
    }
    byBranch.set(row.branch_id, b)
    byDay.set(row.day, d)
  }
  const finish = (item) => ({
    ...item,
    rate: item.target > 0 ? (item.achieved / item.target) * 100 : null,
    income: item.net - item.expense,
    expenseRatio: item.net > 0 ? (item.expense / item.net) * 100 : null,
  })
  const branches = [...byBranch.values()].map(finish).sort((a, b) => a.name.localeCompare(b.name))
  const total = finish(branches.reduce((sum, b) => {
    Object.keys(blank()).forEach((key) => { sum[key] += b[key] })
    return sum
  }, blank()))
  return { branches, days: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map(finish), total }
}

function Change({ current, previous, goodWhenUp = true, label = 'vs last month' }) {
  if (!previous) return <span className="text-xs text-slate-400">No data last month</span>
  const change = ((current - previous) / Math.abs(previous)) * 100
  const up = change >= 0
  const good = up === goodWhenUp
  const Icon = up ? ArrowUpRight : ArrowDownRight
  return (
    <span className={cx('inline-flex items-center gap-0.5 text-xs font-semibold', good ? 'text-emerald-700' : 'text-rose-700')}>
      <Icon className="size-3.5" aria-hidden="true" />{Math.abs(change).toFixed(1)}% <span className="font-normal text-slate-500">{label}</span>
    </span>
  )
}

function Tile({ icon: Icon, label, value, children }) {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex items-center gap-2 text-sm font-medium text-slate-500">
        <span className="grid size-8 place-items-center rounded-lg bg-brand-50 text-brand-700"><Icon className="size-4" aria-hidden="true" /></span>
        {label}
      </div>
      <p className="mt-3 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      <div className="mt-1.5 space-y-1">{children}</div>
    </div>
  )
}

function TargetTile({ total, previous, label }) {
  const rate = total.rate
  const reached = rate !== null && rate >= 100
  return (
    <div className="rounded-2xl bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] p-5 text-white shadow-sm">
      <div className="flex items-center gap-2 text-sm font-medium text-brand-100">
        <span className="grid size-8 place-items-center rounded-lg bg-gold-400 text-brand-950"><Target className="size-4" aria-hidden="true" /></span>
        Target achieved
      </div>
      <p className="mt-3 text-3xl font-semibold tabular-nums">{pct(rate)}</p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rate ?? 0)} aria-label="Target achieved">
        <div className="h-full rounded-full bg-gold-400" style={{ width: `${Math.min(100, rate ?? 0)}%` }} />
      </div>
      <p className="mt-2 text-xs text-brand-100">{peso(total.achieved)} of {peso(total.target)} target</p>
      {rate !== null && (
        <p className={cx('mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', reached ? 'bg-emerald-400/20 text-emerald-100' : 'bg-amber-400/20 text-amber-100')}>
          {reached ? <CheckCircle2 className="size-3.5" aria-hidden="true" /> : <AlertTriangle className="size-3.5" aria-hidden="true" />}
          {reached ? 'Target reached' : `${peso(total.target - total.achieved)} below target`}
        </p>
      )}
      {previous.rate !== null && <p className="mt-1 text-[11px] text-brand-100/80">{label}: {pct(previous.rate)}</p>}
    </div>
  )
}

// Daily gross sales (columns) with the daily target as a dashed reference line.
function DailyChart({ days }) {
  const [hover, setHover] = useState(null)
  const W = 760
  const H = 240
  const pad = { l: 44, r: 12, t: 12, b: 26 }
  const plotW = W - pad.l - pad.r
  const plotH = H - pad.t - pad.b
  const max = Math.max(1, ...days.map((d) => Math.max(d.gross, d.target)))
  const step = 10 ** Math.floor(Math.log10(max))
  const niceMax = Math.ceil(max / (step / 2)) * (step / 2)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => niceMax * f)
  const band = plotW / Math.max(1, days.length)
  const barW = Math.min(24, band - 2)
  const x = (i) => pad.l + band * i + band / 2
  const y = (v) => pad.t + plotH - (v / niceMax) * plotH
  const targetPath = days.map((d, i) => (d.target > 0 ? `${i === 0 || !(days[i - 1].target > 0) ? 'M' : 'L'}${x(i) - band / 2},${y(d.target)} L${x(i) + band / 2},${y(d.target)}` : '')).join(' ')
  const hasTarget = days.some((d) => d.target > 0)
  const active = hover !== null ? days[hover] : null

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Daily gross sales with daily target">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#64748b">{compact(t)}</text>
          </g>
        ))}
        {days.map((d, i) => {
          const h = (d.gross / niceMax) * plotH
          const r = Math.min(4, h, barW / 2)
          const x0 = x(i) - barW / 2
          const y0 = pad.t + plotH
          return (
            <g key={d.day}>
              {h > 0 && (
                <path
                  d={`M${x0},${y0} L${x0},${y0 - h + r} Q${x0},${y0 - h} ${x0 + r},${y0 - h} L${x0 + barW - r},${y0 - h} Q${x0 + barW},${y0 - h} ${x0 + barW},${y0 - h + r} L${x0 + barW},${y0} Z`}
                  fill={SALES}
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              )}
              {(i % Math.ceil(days.length / 10) === 0 || i === days.length - 1) && (
                <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="#64748b">{Number(d.day.slice(8))}</text>
              )}
              <rect x={x(i) - band / 2} y={pad.t} width={band} height={plotH} fill="transparent"
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                tabIndex={0} aria-label={`${dayLabel(d.day)}: sales ${peso(d.gross)}${d.target ? `, target ${peso(d.target)}` : ''}`} />
            </g>
          )
        })}
        {hasTarget && <path d={targetPath} fill="none" stroke={INK_SECONDARY} strokeWidth="1.5" strokeDasharray="6 4" pointerEvents="none" />}
        <line x1={pad.l} x2={W - pad.r} y1={pad.t + plotH} y2={pad.t + plotH} stroke="#cbd5e1" strokeWidth="1" />
      </svg>
      {active && (
        <div className="pointer-events-none absolute top-2 z-10 rounded-xl bg-slate-900 px-3 py-2 text-xs text-white shadow-lg"
          style={{ left: `${Math.min(80, Math.max(2, ((x(hover) / W) * 100) - 10))}%` }}>
          <p className="font-semibold">{dayLabel(active.day)}</p>
          <p>Gross sales: {peso(active.gross)}</p>
          {active.target > 0 && <p>Target: {peso(active.target)} · {pct(active.rate, 0)}</p>}
          <p>Expense: {peso(active.expense)}</p>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: SALES }} /> Gross sales</span>
        {hasTarget && <span className="inline-flex items-center gap-1.5"><svg width="18" height="4" aria-hidden="true"><line x1="0" x2="18" y1="2" y2="2" stroke={INK_SECONDARY} strokeWidth="1.5" strokeDasharray="6 4" /></svg> Daily target</span>}
      </div>
    </div>
  )
}

// Each branch's target achievement, with the 100% target as a dashed reference line.
function BranchAchievement({ branches }) {
  const rows = branches.filter((b) => b.rate !== null)
  if (!rows.length) return <p className="text-sm text-slate-500">No daily targets are set for this month.</p>
  const scale = Math.max(110, ...rows.map((b) => b.rate))
  const at = (v) => `${(v / scale) * 100}%`
  return (
    <div className="space-y-3">
      {rows.map((b) => (
        <div key={b.id} className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3 sm:grid-cols-[minmax(0,12rem)_1fr]">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-800">{b.name}</p>
            <p className="truncate text-[11px] text-slate-500">{peso(b.achieved)} / {peso(b.target)}</p>
          </div>
          <div className="relative h-7" title={`${b.name}: ${pct(b.rate)} of target`}>
            <div className="absolute inset-y-1 left-0 flex items-center justify-end rounded-r pr-2" style={{ width: at(b.rate), background: SALES, maxWidth: '100%' }}>
              {b.rate >= 25 && <span className="text-xs font-semibold tabular-nums text-white">{pct(b.rate, 0)}</span>}
            </div>
            {b.rate < 25 && (
              <span className="absolute top-1/2 -translate-y-1/2 pl-1.5 text-xs font-semibold tabular-nums text-slate-800" style={{ left: at(b.rate) }}>{pct(b.rate, 0)}</span>
            )}
            <span className="absolute inset-y-0 border-l-[1.5px] border-dashed" style={{ left: at(100), borderColor: INK_SECONDARY }} aria-hidden="true" />
          </div>
        </div>
      ))}
      <p className="grid grid-cols-[minmax(0,9rem)_1fr] gap-3 text-[11px] text-slate-500 sm:grid-cols-[minmax(0,12rem)_1fr]">
        <span />
        <span className="relative h-4"><span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: at(100) }}>Target 100%</span></span>
      </p>
    </div>
  )
}

export default function AccountingDashboard({ sessionToken }) {
  const today = manilaToday()
  const [month, setMonth] = useState(monthKeyOf(today))
  const current = useLoad(() => loadMonth(sessionToken, month), [sessionToken, month])
  const previous = useLoad(() => loadMonth(sessionToken, shiftMonth(month, -1)), [sessionToken, month])

  const now = useMemo(() => summarize(current.data ?? []), [current.data])
  // For the month in progress, compare with the same days of last month (1st to today's date).
  const inProgress = month === monthKeyOf(today)
  const dayLimit = Number(today.slice(8))
  const before = useMemo(() => summarize((previous.data ?? []).filter((row) => !inProgress || Number(row.day.slice(8)) <= dayLimit)),
    [previous.data, inProgress, dayLimit])
  const vsLabel = inProgress ? `vs 1–${dayLimit} last month` : 'vs last month'
  // Days after today have no data yet in the current month; leave them off the chart.
  const chartDays = now.days.filter((d) => d.day <= today)

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Accounting dashboard</h2>
          <p className="text-sm text-slate-500">Target achievement, sales and expenses for every branch.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} className="rounded-xl p-2 text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50" aria-label="Previous month"><ChevronLeft className="size-4" /></button>
          <p className="min-w-36 text-center text-sm font-semibold text-slate-800">{monthTitle(month)}</p>
          <button type="button" disabled={month >= monthKeyOf(today)} onClick={() => setMonth(shiftMonth(month, 1))} className="rounded-xl p-2 text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-40" aria-label="Next month"><ChevronRight className="size-4" /></button>
        </div>
      </section>

      {current.error ? <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{current.error}</p>
        : current.loading && !current.data ? <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="size-4 animate-spin" /> Loading the month…</p>
          : (
            <>
              <div data-part="accounting#totals" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <TargetTile total={now.total} previous={before.total} label={inProgress ? `Last month, 1–${dayLimit}` : 'Last month'} />
                <Tile icon={TrendingUp} label="Sales" value={peso(now.total.net)}>
                  <p className="text-xs text-slate-500">Net sales · gross {peso(now.total.gross)}</p>
                  <Change current={now.total.net} previous={before.total.net} label={vsLabel} />
                </Tile>
                <Tile icon={Receipt} label="Expenses" value={peso(now.total.expense)}>
                  <p className="text-xs text-slate-500">{pct(now.total.expenseRatio)} of net sales</p>
                  <Change current={now.total.expense} previous={before.total.expense} goodWhenUp={false} label={vsLabel} />
                </Tile>
                <Tile icon={PiggyBank} label="Net (sales − expenses)" value={peso(now.total.income)}>
                  <p className="text-xs text-slate-500">{now.total.net > 0 ? `${pct((now.total.income / now.total.net) * 100)} margin` : 'No sales yet'}</p>
                  <Change current={now.total.income} previous={before.total.income} label={vsLabel} />
                </Tile>
              </div>

              <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <section data-part="accounting#daily" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
                  <h3 className="font-semibold text-slate-900">Daily sales vs target</h3>
                  <p className="mb-3 text-xs text-slate-500">All branches · gross sales per day</p>
                  {chartDays.some((d) => d.gross > 0 || d.target > 0)
                    ? <DailyChart days={chartDays} />
                    : <p className="text-sm text-slate-500">No sales recorded for this month yet.</p>}
                </section>
                <section data-part="accounting#target" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
                  <h3 className="font-semibold text-slate-900">Target achieved by branch</h3>
                  <p className="mb-4 text-xs text-slate-500">Gross sales on target days ÷ target</p>
                  <BranchAchievement branches={now.branches} />
                </section>
              </div>

              <section data-part="accounting#branches" className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
                <div className="flex items-center gap-2 px-5 pt-5">
                  <Wallet className="size-4 text-brand-700" aria-hidden="true" />
                  <h3 className="font-semibold text-slate-900">Branches · {monthTitle(month)}</h3>
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-2.5 text-left font-semibold">Branch</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Target</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Achieved</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Achieved %</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Net sales</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Expenses</th>
                        <th className="px-3 py-2.5 text-right font-semibold">Expense %</th>
                        <th className="px-5 py-2.5 text-right font-semibold">Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {[...now.branches, { ...now.total, id: 'total', name: 'All branches' }].map((b) => (
                        <tr key={b.id} className={b.id === 'total' ? 'bg-slate-50 font-semibold text-slate-900' : 'text-slate-700'}>
                          <td className="px-5 py-2.5 text-left">{b.name}</td>
                          <td className="px-3 py-2.5 text-right">{b.target ? peso(b.target) : '—'}</td>
                          <td className="px-3 py-2.5 text-right">{b.target ? peso(b.achieved) : '—'}</td>
                          <td className="px-3 py-2.5 text-right">
                            {b.rate === null ? '—' : (
                              <span className={cx('inline-flex items-center gap-1', b.rate >= 100 ? 'text-emerald-700' : 'text-amber-700')}>
                                {b.rate >= 100 ? <CheckCircle2 className="size-3.5" aria-hidden="true" /> : <AlertTriangle className="size-3.5" aria-hidden="true" />}
                                {pct(b.rate)}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">{peso(b.net)}</td>
                          <td className="px-3 py-2.5 text-right">{peso(b.expense)}</td>
                          <td className="px-3 py-2.5 text-right">{pct(b.expenseRatio)}</td>
                          <td className={cx('px-5 py-2.5 text-right', b.income < 0 && 'text-rose-700')}>{peso(b.income)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
    </div>
  )
}
