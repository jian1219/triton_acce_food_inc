import { useEffect, useMemo, useState } from 'react'
import { Receipt, Target } from 'lucide-react'
import {
  listBranchCDJEntries,
  listBranchCashReceiptsJournalEntries,
  listBranchSalesTargets,
  listTafiAdminBranchCDJEntries,
  listTafiAdminBranchCashReceiptsJournalEntries,
  listTafiAdminBranchSalesTargets
} from '../../lib/supabase'
import BranchMonthComparison from './BranchMonthComparison'

const salesMixFields = [
  { key: 'net_cash_sales', label: 'Cash', color: '#267e69' },
  { key: 'food_panda', label: 'Foodpanda', color: '#d3a644' },
  { key: 'gcash', label: 'GCash', color: '#4d8daf' },
  { key: 'creditable_withholding_tax', label: 'Withholding tax', color: '#8972b2' }
]

const expenseMixFields = [
  { key: 'cash', label: 'Cash', color: '#267e69' },
  { key: 'bank_transfer', label: 'Bank transfer', color: '#4d8daf' },
  { key: 'gcash', label: 'GCash', color: '#d3a644' },
  { key: 'cwt', label: 'Withholding tax', color: '#8972b2' }
]

const currencyFormatter = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  maximumFractionDigits: 2
})

const compactCurrencyFormatter = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  notation: 'compact',
  maximumFractionDigits: 1
})

function toCents(value) {
  const amount = Number(value)
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0
}

function getMonthKey(date) {
  if (typeof date !== 'string') return ''
  const monthKey = date.slice(0, 7)
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey) ? monthKey : ''
}

function createMonthBuckets(salesEntries, expenseEntries, targetEntries) {
  const latestKey = [...salesEntries, ...expenseEntries, ...targetEntries]
    .map((entry) => getMonthKey(entry.date))
    .filter(Boolean)
    .sort()
    .pop()
  const [year, month] = latestKey
    ? latestKey.split('-').map(Number)
    : [new Date().getFullYear(), new Date().getMonth() + 1]
  const latestDate = new Date(year, month - 1, 1)

  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(latestDate.getFullYear(), latestDate.getMonth() - 5 + index, 1)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    const monthLabel = date.toLocaleDateString(undefined, { month: 'short' })
    return { key, label: `${monthLabel} '${String(date.getFullYear()).slice(-2)}` }
  })
}

function getTargetMonthOptions(targets, fallbackMonth) {
  const monthKeys = new Set(
    targets.map((entry) => getMonthKey(entry.date)).filter(Boolean)
  )
  if (monthKeys.size === 0 && fallbackMonth) monthKeys.add(fallbackMonth)

  return [...monthKeys].sort().map((key) => {
    const [year, month] = key.split('-').map(Number)
    return {
      key,
      label: new Date(year, month - 1, 1).toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric'
      })
    }
  })
}

function getDailyTargetEntries(targets, monthKey) {
  if (!monthKey) return []

  const [year, month] = monthKey.split('-').map(Number)
  const entriesByDate = new Map(
    targets
      .filter((entry) => getMonthKey(entry.date) === monthKey)
      .map((entry) => [entry.date, entry])
  )
  const daysInMonth = new Date(year, month, 0).getDate()

  return Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1
    const date = `${monthKey}-${String(day).padStart(2, '0')}`
    const entry = entriesByDate.get(date)
    return {
      date,
      day,
      target: entry?.target_sales === null || entry?.target_sales === undefined
        ? null
        : toCents(entry.target_sales),
      achieved: entry?.total_gross_sales === null || entry?.total_gross_sales === undefined
        ? null
        : toCents(entry.total_gross_sales)
    }
  })
}

function getMonthlyTotals(entries, field, months) {
  const totals = new Map(months.map(({ key }) => [key, 0]))

  entries.forEach((entry) => {
    const key = getMonthKey(entry.date)
    if (totals.has(key) && entry[field] !== null && entry[field] !== undefined) {
      totals.set(key, totals.get(key) + toCents(entry[field]))
    }
  })

  return months.map((month) => ({ ...month, value: totals.get(month.key) }))
}

function getMixTotals(entries, fields, months) {
  const monthKeys = new Set(months.map(({ key }) => key))
  return fields.map((field) => ({
    ...field,
    value: entries.reduce((total, entry) => (
      monthKeys.has(getMonthKey(entry.date))
        ? total + Math.max(0, toCents(entry[field.key]))
        : total
    ), 0)
  }))
}

function sumValues(items) {
  return items.reduce((total, item) => total + item.value, 0)
}

function countEntriesInMonths(entries, months) {
  const monthKeys = new Set(months.map(({ key }) => key))
  return entries.filter((entry) => monthKeys.has(getMonthKey(entry.date))).length
}

function formatCurrency(cents) {
  return currencyFormatter.format(cents / 100)
}

function DailyTargetChart({ items, monthLabel, error, isLoading }) {
  const maximum = error || isLoading
    ? 0
    : Math.max(...items.flatMap((item) => [item.target ?? 0, item.achieved ?? 0]), 0)
  const hasTargets = !error && !isLoading && items.some((item) => item.target !== null)
  const chartLeft = 54
  const chartRight = 748
  const chartTop = 22
  const chartBottom = 178
  const chartHeight = chartBottom - chartTop
  const slotWidth = (chartRight - chartLeft) / Math.max(items.length, 1)
  const barWidth = Math.min(7, slotWidth * 0.32)
  const barGap = Math.min(2, slotWidth * 0.08)
  const groupWidth = barWidth * 2 + barGap
  const message = error
    ? 'Data unavailable'
    : isLoading
      ? 'Loading daily targets…'
      : 'No daily targets recorded this month.'

  return (
    <div className="branch-analytics-daily-chart-scroll">
      <svg
        className="branch-analytics-daily-chart"
        viewBox="0 0 760 220"
        role="img"
        aria-label={`${monthLabel} daily sales targets and gross sales`}
      >
        {[1, 0.5, 0].map((fraction) => {
          const y = chartBottom - fraction * chartHeight
          return (
            <g key={fraction}>
              <line
                x1={chartLeft}
                x2={chartRight}
                y1={y}
                y2={y}
                className="branch-analytics-grid-line"
              />
              <text
                x={chartLeft - 7}
                y={y + 3}
                textAnchor="end"
                className="branch-analytics-daily-axis-label"
              >
                {compactCurrencyFormatter.format((maximum * fraction) / 100)}
              </text>
            </g>
          )
        })}
        {items.map((item, index) => {
          const targetHeight = maximum > 0 && item.target !== null
            ? (item.target / maximum) * chartHeight
            : 0
          const achievedHeight = maximum > 0 && item.achieved !== null
            ? (item.achieved / maximum) * chartHeight
            : 0
          const groupX = chartLeft + index * slotWidth + (slotWidth - groupWidth) / 2
          const dateLabel = new Date(`${item.date}T00:00:00`).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric'
          })
          const targetLabel = item.target === null ? 'not set' : formatCurrency(item.target)
          const achievedLabel = item.achieved !== null
            ? formatCurrency(item.achieved)
            : item.target === null ? 'not tracked without a target' : 'not recorded yet'

          return (
            <g key={item.date}>
              <title>{`${dateLabel}: target ${targetLabel}, gross sales ${achievedLabel}`}</title>
              {targetHeight > 0 && (
                <rect
                  x={groupX}
                  y={chartBottom - targetHeight}
                  width={barWidth}
                  height={targetHeight}
                  rx="2"
                  className="branch-analytics-daily-target-bar"
                />
              )}
              {achievedHeight > 0 && (
                <rect
                  x={groupX + barWidth + barGap}
                  y={chartBottom - achievedHeight}
                  width={barWidth}
                  height={achievedHeight}
                  rx="2"
                  className="branch-analytics-daily-achieved-bar"
                />
              )}
              <text
                x={chartLeft + index * slotWidth + slotWidth / 2}
                y="198"
                textAnchor="middle"
                className="branch-analytics-daily-axis-label"
              >
                {item.day}
              </text>
            </g>
          )
        })}
        {!hasTargets && (
          <text
            x={(chartLeft + chartRight) / 2}
            y={(chartTop + chartBottom) / 2}
            textAnchor="middle"
            className="branch-analytics-empty-label"
          >
            {message}
          </text>
        )}
      </svg>
    </div>
  )
}

function TargetAchievement({
  targetError,
  isLoading,
  targetTotal,
  achievedTotal,
  achievementRate,
  targetCount,
  achievedCount,
  targets,
  fallbackMonth
}) {
  const [selectedMonth, setSelectedMonth] = useState('')
  const monthOptions = useMemo(
    () => getTargetMonthOptions(targets, fallbackMonth),
    [targets, fallbackMonth]
  )
  const selectedMonthKey = monthOptions.some((month) => month.key === selectedMonth)
    ? selectedMonth
    : monthOptions[monthOptions.length - 1]?.key ?? ''
  const selectedMonthLabel = monthOptions.find((month) => month.key === selectedMonthKey)?.label ?? ''
  const dailyItems = useMemo(() => {
    const all = getDailyTargetEntries(targets, selectedMonthKey)
    let last = -1
    all.forEach((item, index) => { if (item.target !== null || item.achieved !== null) last = index })
    return last < 0 ? all : all.slice(0, Math.max(last + 1, 7))
  }, [targets, selectedMonthKey])
  const dailyTargetCount = dailyItems.filter((item) => item.target !== null).length
  const dailySalesCount = dailyItems.filter((item) => item.achieved !== null).length
  const progress = Math.min(Math.max(achievementRate ?? 0, 0), 100)
  const status = targetError
    ? 'Unavailable'
    : isLoading
      ? 'Loading'
      : targetTotal === 0
        ? 'No target set'
        : achievementRate === null
          ? 'Awaiting sales'
          : achievementRate >= 100
            ? achievementRate > 100 ? 'Target exceeded' : 'Target achieved'
            : 'In progress'

  return (
    <section data-part="branch-analytics#target" className="branch-analytics-target-card" aria-labelledby="branch-analytics-target-heading">
      <header className="branch-analytics-target-header">
        <span className="branch-analytics-target-icon">
          <Target size={20} aria-hidden="true" />
        </span>
        <div className="branch-analytics-target-copy">
          <p>SALES PERFORMANCE</p>
          <h3 id="branch-analytics-target-heading">Target achieved</h3>
          <span>Gross sales compared with saved daily targets</span>
        </div>
        <span className={`branch-analytics-target-status${achievementRate >= 100 ? ' achieved' : ''}`}>
          {status}
        </span>
      </header>
      <div className="branch-analytics-target-progress">
        <strong>
          {isLoading
            ? 'Loading…'
            : targetError
              ? 'Unavailable'
              : achievementRate === null
                ? '—'
                : `${achievementRate.toFixed(1)}%`}
        </strong>
        <div
          className="branch-analytics-target-track"
          role="progressbar"
          aria-label="Sales target achievement"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          aria-valuetext={achievementRate === null ? status : `${achievementRate.toFixed(1)}% achieved`}
        >
          <span style={{ width: `${progress}%` }} />
        </div>
      </div>
      <div className="branch-analytics-target-metrics">
        <div>
          <span>Gross sales</span>
          <strong>{isLoading || targetError || !targetCount || !achievedCount ? '—' : formatCurrency(achievedTotal)}</strong>
        </div>
        <div>
          <span>Sales target</span>
          <strong>{isLoading || targetError || !targetCount ? '—' : formatCurrency(targetTotal)}</strong>
        </div>
        <div>
          <span>{achievementRate !== null && achievementRate >= 100 ? 'Above target' : 'Remaining'}</span>
          <strong>
            {isLoading || targetError || !targetCount
              ? '—'
              : formatCurrency(Math.abs(targetTotal - achievedTotal))}
          </strong>
        </div>
      </div>
      <p className={targetError ? 'branch-analytics-target-note error' : 'branch-analytics-target-note'} role={targetError ? 'alert' : undefined}>
        {targetError
          ? targetError
          : isLoading
            ? 'Loading sales target records…'
            : targetCount === 0
              ? 'No sales targets are recorded for this period.'
              : `${achievedCount} of ${targetCount} target days have recorded gross sales.`}
      </p>
      <div className="branch-analytics-target-daily">
        <header className="branch-analytics-target-daily-header">
          <div>
            <h4>Daily target vs. gross sales</h4>
            <p>Compare each day’s saved target with recorded gross sales. Days without a target are left blank.</p>
          </div>
          <label>
            Month
            <select
              value={selectedMonthKey}
              onChange={(event) => setSelectedMonth(event.target.value)}
              aria-label="Sales target month"
            >
              {monthOptions.map((month) => (
                <option key={month.key} value={month.key}>{month.label}</option>
              ))}
            </select>
          </label>
        </header>
        <ul className="branch-analytics-daily-legend" aria-label="Daily chart legend">
          <li><span className="branch-analytics-daily-legend-target" />Daily target</li>
          <li><span className="branch-analytics-daily-legend-achieved" />Gross sales</li>
        </ul>
        <DailyTargetChart
          items={dailyItems}
          monthLabel={selectedMonthLabel}
          error={targetError}
          isLoading={isLoading}
        />
        <p className="branch-analytics-target-daily-note">
          {targetError
            ? 'Daily target data is unavailable.'
            : isLoading
              ? 'Loading daily target records…'
              : `${dailyTargetCount} target days · ${dailySalesCount} with recorded gross sales`}
        </p>
      </div>
    </section>
  )
}

// ---- Sales & Expense (one section: six-month totals, monthly comparison, payment methods) ----
const SALES_COLOR = '#00908a'
const EXPENSE_COLOR = '#d9772b'

function MonthlySalesExpenseChart({ items }) {
  const [hover, setHover] = useState(null)
  const W = 640
  const H = 230
  const pad = { l: 52, r: 10, t: 10, b: 28 }
  const plotW = W - pad.l - pad.r
  const plotH = H - pad.t - pad.b
  const max = Math.max(1, ...items.flatMap((m) => [m.sales, m.expense]))
  const ticks = [0, 0.5, 1].map((f) => max * f)
  const band = plotW / Math.max(items.length, 1)
  const barW = Math.min(24, (band - 14) / 2)
  const y = (v) => pad.t + plotH - (v / max) * plotH
  const column = (x0, value, color, dim) => {
    const h = (value / max) * plotH
    if (h <= 0) return null
    const r = Math.min(4, h, barW / 2)
    const y0 = pad.t + plotH
    return <path d={`M${x0},${y0} L${x0},${y0 - h + r} Q${x0},${y0 - h} ${x0 + r},${y0 - h} L${x0 + barW - r},${y0 - h} Q${x0 + barW},${y0 - h} ${x0 + barW},${y0 - h + r} L${x0 + barW},${y0} Z`} fill={color} opacity={dim ? 0.4 : 1} />
  }
  const active = hover !== null ? items[hover] : null
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Net sales and expenses by month">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth="1" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#64748b">{compactCurrencyFormatter.format(t / 100)}</text>
          </g>
        ))}
        {items.map((m, i) => {
          const cx = pad.l + band * i + band / 2
          const dim = hover !== null && hover !== i
          return (
            <g key={m.key}>
              {column(cx - barW - 1, m.sales, SALES_COLOR, dim)}
              {column(cx + 1, m.expense, EXPENSE_COLOR, dim)}
              <text x={cx} y={H - 9} textAnchor="middle" fontSize="11" fill="#64748b">{m.label}</text>
              <rect x={cx - band / 2} y={pad.t} width={band} height={plotH} fill="transparent" tabIndex={0}
                aria-label={`${m.label}: net sales ${formatCurrency(m.sales)}, expenses ${formatCurrency(m.expense)}`}
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
            </g>
          )
        })}
        <line x1={pad.l} x2={W - pad.r} y1={pad.t + plotH} y2={pad.t + plotH} stroke="#cbd5e1" strokeWidth="1" />
      </svg>
      {active && (
        <div className="pointer-events-none absolute top-0 z-10 rounded-xl bg-slate-900 px-3 py-2 text-xs text-white shadow-lg"
          style={{ left: `${Math.min(70, Math.max(2, ((pad.l + band * hover) / W) * 100))}%` }}>
          <p className="font-semibold">{active.label}</p>
          <p>Net sales: {formatCurrency(active.sales)}</p>
          <p>Expenses: {formatCurrency(active.expense)}</p>
          <p>Net: {formatCurrency(active.sales - active.expense)}</p>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: SALES_COLOR }} /> Net sales</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: EXPENSE_COLOR }} /> Expenses</span>
      </div>
    </div>
  )
}

// Payment methods as share bars: the row label names the method; one colour per card.
function MethodShares({ title, subtitle, items, color, emptyMessage }) {
  const total = items.reduce((sum, item) => sum + item.value, 0)
  return (
    <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h4 className="font-semibold text-slate-900">{title}</h4>
        <span className="text-xs text-slate-500">{subtitle}</span>
      </div>
      {total <= 0 ? <p className="text-sm text-slate-500">{emptyMessage}</p> : (
        <ul className="space-y-3">
          {items.map((item) => {
            const share = (item.value / total) * 100
            return (
              <li key={item.key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium text-slate-700">{item.label}</span>
                  <span className="tabular-nums text-slate-900">{formatCurrency(item.value)} <span className="text-xs text-slate-500">· {share.toFixed(1)}%</span></span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-slate-100">
                  <div className="h-full rounded-full" style={{ width: `${share}%`, background: color }} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </article>
  )
}

function SalesExpenseSection({ months, monthlySales, monthlyExpenses, salesMix, expenseMix, salesCount, expenseCount, error, isLoading, periodLabel }) {
  const items = months.map((month, index) => ({
    ...month,
    sales: monthlySales[index]?.value ?? 0,
    expense: monthlyExpenses[index]?.value ?? 0,
  }))
  const sales = items.reduce((sum, m) => sum + m.sales, 0)
  const expense = items.reduce((sum, m) => sum + m.expense, 0)
  const ratio = sales > 0 ? (expense / sales) * 100 : null
  const tiles = [
    { label: 'Net sales', value: formatCurrency(sales), note: `${salesCount} journal ${salesCount === 1 ? 'entry' : 'entries'}`, color: SALES_COLOR },
    { label: 'Expenses', value: formatCurrency(expense), note: `${expenseCount} journal ${expenseCount === 1 ? 'entry' : 'entries'}`, color: EXPENSE_COLOR },
    { label: 'Net (sales − expenses)', value: formatCurrency(sales - expense), note: sales > 0 ? `${(((sales - expense) / sales) * 100).toFixed(1)}% margin` : 'No sales yet' },
    { label: 'Expense ratio', value: ratio === null ? '—' : `${ratio.toFixed(1)}%`, note: 'Expenses ÷ net sales' },
  ]

  return (
    <section data-part="branch-analytics#sales-expense" className="space-y-4 rounded-2xl bg-slate-50/60 p-0">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><Receipt className="size-5" aria-hidden="true" /></span>
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Sales & Expense</h3>
            <p className="text-sm text-slate-500">Cash Receipts Journal and Cash Disbursement Journal · {periodLabel}</p>
          </div>
        </div>
      </div>
      {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
      {isLoading ? <p className="text-sm text-slate-500">Loading journals…</p> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {tiles.map((tile) => (
              <div key={tile.label} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
                <p className="flex items-center gap-2 text-sm font-medium text-slate-500">
                  {tile.color && <span className="size-2.5 rounded-sm" style={{ background: tile.color }} aria-hidden="true" />}
                  {tile.label}
                </p>
                <p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{tile.value}</p>
                <p className="mt-0.5 text-xs text-slate-500">{tile.note}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
              <h4 className="font-semibold text-slate-900">Monthly sales vs expenses</h4>
              <p className="mb-3 text-xs text-slate-500">Hover a month for the amounts</p>
              <MonthlySalesExpenseChart items={items} />
            </article>
            <article className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
              <h4 className="px-5 pt-5 font-semibold text-slate-900">By month</h4>
              <table className="mt-3 w-full text-sm tabular-nums">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-2 text-left font-semibold">Month</th>
                    <th className="px-2 py-2 text-right font-semibold">Net sales</th>
                    <th className="px-2 py-2 text-right font-semibold">Expenses</th>
                    <th className="px-5 py-2 text-right font-semibold">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {[...items].reverse().map((m) => (
                    <tr key={m.key}>
                      <td className="px-5 py-2 text-left font-medium text-slate-800">{m.label}</td>
                      <td className="px-2 py-2 text-right">{formatCurrency(m.sales)}</td>
                      <td className="px-2 py-2 text-right">{formatCurrency(m.expense)}</td>
                      <td className={`px-5 py-2 text-right font-semibold ${m.sales - m.expense < 0 ? 'text-rose-700' : 'text-slate-900'}`}>{formatCurrency(m.sales - m.expense)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </article>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <MethodShares title="Sales by payment method" subtitle={periodLabel} items={salesMix} color={SALES_COLOR} emptyMessage="No sales recorded yet." />
            <MethodShares title="Expenses by payment method" subtitle={periodLabel} items={expenseMix} color={EXPENSE_COLOR} emptyMessage="No expenses recorded yet." />
          </div>
        </>
      )}
    </section>
  )
}

export default function BranchOverviewAnalytics({
  sessionToken,
  branchId,
  branchName,
  isTafiAdmin = false,
  sessionRoleLabel = isTafiAdmin ? 'TAFI Admin' : 'Branch Admin',
  listSalesEntries,
  listExpenseEntries,
  listTargets
}) {
  const [analytics, setAnalytics] = useState({
    sales: [],
    expenses: [],
    targets: [],
    salesError: '',
    expenseError: '',
    targetError: '',
    isLoading: true
  })

  useEffect(() => {
    let isCurrent = true

    const loadAnalytics = async () => {
      if (!sessionToken) {
        setAnalytics({
          sales: [],
          expenses: [],
          targets: [],
          salesError: `${sessionRoleLabel} session is unavailable. Please sign in again.`,
          expenseError: `${sessionRoleLabel} session is unavailable. Please sign in again.`,
          targetError: `${sessionRoleLabel} session is unavailable. Please sign in again.`,
          isLoading: false
        })
        return
      }

      setAnalytics((current) => ({
        ...current,
        isLoading: true,
        salesError: '',
        expenseError: '',
        targetError: ''
      }))
      const loadSales = listSalesEntries ?? (
        isTafiAdmin
          ? (token, selectedBranchId) => listTafiAdminBranchCashReceiptsJournalEntries(token, selectedBranchId)
          : (token) => listBranchCashReceiptsJournalEntries(token)
      )
      const loadExpenses = listExpenseEntries ?? (
        isTafiAdmin
          ? (token, selectedBranchId) => listTafiAdminBranchCDJEntries(token, selectedBranchId)
          : (token) => listBranchCDJEntries(token)
      )
      const loadTargets = listTargets ?? (
        isTafiAdmin
          ? (token, selectedBranchId) => listTafiAdminBranchSalesTargets(token, selectedBranchId)
          : (token) => listBranchSalesTargets(token)
      )
      const [salesResult, expenseResult, targetResult] = await Promise.all([
        loadSales(sessionToken, branchId),
        loadExpenses(sessionToken, branchId),
        loadTargets(sessionToken, branchId)
      ])
      if (!isCurrent) return

      setAnalytics({
        sales: salesResult.data ?? [],
        expenses: expenseResult.data ?? [],
        targets: targetResult.data ?? [],
        salesError: salesResult.error?.message ?? '',
        expenseError: expenseResult.error?.message ?? '',
        targetError: targetResult.error?.message ?? '',
        isLoading: false
      })
    }

    loadAnalytics()
    return () => {
      isCurrent = false
    }
  }, [
    branchId,
    isTafiAdmin,
    listExpenseEntries,
    listSalesEntries,
    listTargets,
    sessionRoleLabel,
    sessionToken
  ])

  const months = useMemo(
    () => createMonthBuckets(analytics.sales, analytics.expenses, analytics.targets),
    [analytics.sales, analytics.expenses, analytics.targets]
  )
  const configuredTargets = useMemo(
    () => analytics.targets.filter((entry) => entry.target_sales !== null && entry.target_sales !== undefined),
    [analytics.targets]
  )
  const achievedTargetEntries = useMemo(
    () => configuredTargets.filter((entry) => (
      entry.total_gross_sales !== null && entry.total_gross_sales !== undefined
    )),
    [configuredTargets]
  )
  const salesMix = useMemo(
    () => getMixTotals(analytics.sales, salesMixFields, months),
    [analytics.sales, months]
  )
  const expenseMix = useMemo(
    () => getMixTotals(analytics.expenses, expenseMixFields, months),
    [analytics.expenses, months]
  )
  const monthlySales = useMemo(
    () => getMonthlyTotals(analytics.sales, 'net_sales', months),
    [analytics.sales, months]
  )
  const monthlyExpenses = useMemo(
    () => getMonthlyTotals(analytics.expenses, 'total', months),
    [analytics.expenses, months]
  )
  const monthlyTargets = useMemo(
    () => getMonthlyTotals(configuredTargets, 'target_sales', months),
    [configuredTargets, months]
  )
  const monthlyTargetAchievement = useMemo(
    () => getMonthlyTotals(achievedTargetEntries, 'total_gross_sales', months),
    [achievedTargetEntries, months]
  )
  const periodLabel = `Six months through ${months[months.length - 1]?.label ?? ''}`
  const salesRecordCount = countEntriesInMonths(analytics.sales, months)
  const expenseRecordCount = countEntriesInMonths(analytics.expenses, months)
  const targetRecordCount = countEntriesInMonths(configuredTargets, months)
  const targetSalesRecordCount = countEntriesInMonths(achievedTargetEntries, months)
  const targetTotal = sumValues(monthlyTargets)
  const targetAchievedTotal = sumValues(monthlyTargetAchievement)
  const achievementRate = targetTotal > 0 && targetSalesRecordCount > 0
    ? (targetAchievedTotal / targetTotal) * 100
    : null

  return (
    <section className="branch-overview-analytics" aria-labelledby="branch-analytics-heading">
      <header className="branch-analytics-page-header">
        <div>
          <p className="branch-overview-heading-label">BRANCH ANALYTICS</p>
          <h2 id="branch-analytics-heading">Sales Performance, Sales & Expense</h2>
          <p className="branch-analytics-page-description">
            {branchName ? `${branchName} · ` : ''}
            Journal performance from the latest six months of available data.
          </p>
        </div>
        <div className="branch-overview-heading-actions">
          <span className="branch-overview-count">{periodLabel}</span>
        </div>
      </header>
      {analytics.isLoading && (
        <p className="branch-analytics-loading" role="status">Loading sales and expense journal data…</p>
      )}
      <BranchMonthComparison
        sales={analytics.sales}
        expenses={analytics.expenses}
        isLoading={analytics.isLoading}
        error={[analytics.salesError, analytics.expenseError].filter(Boolean).join(' ')}
      />
      <TargetAchievement
        targetError={analytics.targetError}
        isLoading={analytics.isLoading}
        targetTotal={targetTotal}
        achievedTotal={targetAchievedTotal}
        achievementRate={achievementRate}
        targetCount={targetRecordCount}
        achievedCount={targetSalesRecordCount}
        targets={analytics.targets}
        fallbackMonth={months[months.length - 1]?.key}
      />
      <SalesExpenseSection
        months={months}
        monthlySales={monthlySales}
        monthlyExpenses={monthlyExpenses}
        salesMix={salesMix}
        expenseMix={expenseMix}
        salesCount={salesRecordCount}
        expenseCount={expenseRecordCount}
        error={[analytics.salesError, analytics.expenseError].filter(Boolean).join(' ')}
        isLoading={analytics.isLoading}
        periodLabel={periodLabel}
      />
    </section>
  )
}
