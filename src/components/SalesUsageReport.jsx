import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, PackageSearch, RefreshCw, ShoppingBag, UtensilsCrossed, Wallet } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, cx, inputClass } from './ui'
import { USAGE_TOLERANCE, manilaDate, pesoAmount, qty, usageStatus } from '../lib/menuApi'

const RANGES = [
  { id: 'today', label: 'Today', range: () => [manilaDate(), manilaDate()] },
  { id: 'yesterday', label: 'Yesterday', range: () => [manilaDate(-1), manilaDate(-1)] },
  { id: 'week', label: 'Last 7 days', range: () => [manilaDate(-6), manilaDate()] },
  { id: 'month', label: 'This month', range: () => [`${manilaDate().slice(0, 8)}01`, manilaDate()] },
]

function StatCard({ icon: Icon, label, value, hint, tone = 'slate' }) {
  const tones = {
    slate: 'bg-slate-900 text-amber-400',
    green: 'bg-emerald-50 text-emerald-600',
    red: 'bg-rose-50 text-rose-600',
    amber: 'bg-amber-50 text-amber-600',
  }
  return (
    <Card className="flex items-center gap-4 p-4">
      <span className={cx('grid size-11 shrink-0 place-items-center rounded-xl', tones[tone])}><Icon className="size-5" aria-hidden="true" /></span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className="truncate text-xl font-semibold tabular-nums text-slate-900">{value}</p>
        {hint && <p className="truncate text-xs text-slate-500">{hint}</p>}
      </div>
    </Card>
  )
}

function downloadCsv(filename, rows) {
  const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`
  const csv = rows.map((row) => row.map(escape).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: filename })
  link.click()
  URL.revokeObjectURL(url)
}

/*
  Menu sold vs stock used for one branch.
  - loadSummary(start, end), loadUsage(start, end): data loaders (null while nothing to load)
  - toolbar: extra controls (e.g. the TAFI Admin branch picker)
  - branchLabel: used in the export file name
*/
export default function SalesUsageReport({ loadSummary, loadUsage, toolbar, branchLabel = 'branch' }) {
  const [rangeId, setRangeId] = useState('today')
  const [[start, end], setRange] = useState(() => RANGES[0].range())
  const [state, setState] = useState({ summary: [], usage: [], loading: true, error: '' })
  const [reload, setReload] = useState(0)
  const [problemsOnly, setProblemsOnly] = useState(false)

  useEffect(() => {
    if (!loadSummary || !loadUsage) return undefined
    let active = true
    Promise.all([loadSummary(start, end), loadUsage(start, end)])
      .then(([summary, usage]) => active && setState({ summary, usage, loading: false, error: '' }))
      .catch((error) => active && setState((s) => ({ ...s, loading: false, error: error.message })))
    return () => { active = false }
  }, [loadSummary, loadUsage, start, end, reload])

  const pickRange = (id) => {
    setRangeId(id)
    setState((s) => ({ ...s, loading: true }))
    setRange(RANGES.find((r) => r.id === id).range())
  }
  const setDate = (which) => (event) => {
    const value = event.target.value
    if (!value) return
    setRangeId('custom')
    setState((s) => ({ ...s, loading: true }))
    setRange(([s, e]) => (which === 'start' ? [value, value > e ? value : e] : [value < s ? value : s, value]))
  }

  const rows = useMemo(() => state.usage.map((row) => ({ ...row, status: usageStatus(row) })), [state.usage])
  const shown = problemsOnly ? rows.filter((row) => row.status.key !== 'ok') : rows
  const totals = useMemo(() => ({
    sold: state.summary.reduce((sum, row) => sum + Number(row.quantity), 0),
    amount: state.summary.reduce((sum, row) => sum + Number(row.amount), 0),
    matched: rows.filter((row) => row.status.key === 'ok').length,
    over: rows.filter((row) => row.status.key === 'over').length,
    attention: rows.filter((row) => ['under', 'not_scanned', 'no_recipe'].includes(row.status.key)).length,
  }), [state.summary, rows])

  const exportCsv = () => downloadCsv(`sales-vs-usage-${branchLabel}-${start}-to-${end}.csv`, [
    ['Stock no.', 'Stock item', 'Unit', 'Expected from sales', 'Actual stock-out', 'Difference', 'Status'],
    ...rows.map((row) => [
      row.stock_no, row.item_description, row.unit, Number(row.expected_quantity), Number(row.actual_quantity),
      Number(row.actual_quantity) - Number(row.expected_quantity), row.status.label,
    ]),
    [],
    ['Menu item', 'Category', 'Price', 'Qty sold', 'Amount'],
    ...state.summary.map((row) => [row.name, row.category, Number(row.price), Number(row.quantity), Number(row.amount)]),
  ])

  return (
    <div className="space-y-5">
      <Card className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
          {RANGES.map((range) => (
            <button key={range.id} type="button" onClick={() => pickRange(range.id)}
              className={cx('rounded-lg px-3 py-1.5 text-xs font-semibold transition', rangeId === range.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>
              {range.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <input type="date" value={start} max={manilaDate()} onChange={setDate('start')} className={cx(inputClass, 'w-auto py-2')} aria-label="From" />
          <span>to</span>
          <input type="date" value={end} max={manilaDate()} onChange={setDate('end')} className={cx(inputClass, 'w-auto py-2')} aria-label="To" />
        </div>
        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
          {toolbar}
          <Button tone="subtle" icon={RefreshCw} onClick={() => { setState((s) => ({ ...s, loading: true })); setReload((n) => n + 1) }} loading={state.loading}>Refresh</Button>
          <Button tone="subtle" icon={Download} onClick={exportCsv} disabled={!rows.length && !state.summary.length}>Export</Button>
        </div>
      </Card>

      <Alert>{state.error}</Alert>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={ShoppingBag} label="Menu items sold" value={qty(totals.sold)} hint={`${state.summary.length} different item${state.summary.length === 1 ? '' : 's'}`} />
        <StatCard icon={Wallet} label="Sales value (menu price)" value={pesoAmount(totals.amount)} hint="quantity × menu price" tone="green" />
        <StatCard icon={CheckCircle2} label="Stock matched" value={totals.matched} hint={`within ±${Math.round(USAGE_TOLERANCE * 100)}% of expected`} tone="green" />
        <StatCard icon={AlertTriangle} label="Needs checking" value={totals.over + totals.attention} hint={`${totals.over} used more than sold`} tone={totals.over ? 'red' : 'amber'} />
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="font-semibold text-slate-900">Stock used vs menu sold</p>
            <p className="text-xs text-slate-500">Expected = quantity sold × recipe. Actual = stock taken out with the phone scanner.</p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
            <input type="checkbox" checked={problemsOnly} onChange={(event) => setProblemsOnly(event.target.checked)} className="size-4 rounded border-slate-300 accent-amber-500" />
            Show only items that need checking
          </label>
        </div>
        {state.loading ? <p className="px-5 py-8 text-sm text-slate-500">Loading…</p> : shown.length === 0 ? (
          <EmptyState icon={PackageSearch} title={rows.length ? 'Everything matches' : 'No sales or stock-out in this period'}>
            {rows.length ? 'All stock used matches the menu sold.' : 'Record the daily menu sales and scan stock-outs to compare them here.'}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3">Stock item</th>
                  <th className="px-5 py-3 text-right">Expected</th>
                  <th className="px-5 py-3 text-right">Actual out</th>
                  <th className="px-5 py-3 text-right">Difference</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((row) => {
                  const diff = Number(row.actual_quantity) - Number(row.expected_quantity)
                  return (
                    <tr key={`${row.stock_inventory_id ?? row.stock_no}`} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{row.item_description}</p>
                        <p className="text-xs text-slate-500">{row.stock_no} · {row.unit}</p>
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums text-slate-700">{qty(row.expected_quantity)}</td>
                      <td className="px-5 py-3 text-right tabular-nums text-slate-700">{qty(row.actual_quantity)}</td>
                      <td className={cx('px-5 py-3 text-right font-semibold tabular-nums', diff > 0 ? 'text-rose-600' : diff < 0 ? 'text-amber-600' : 'text-slate-400')}>
                        {diff > 0 ? '+' : ''}{qty(diff)}
                      </td>
                      <td className="px-5 py-3"><Badge tone={row.status.tone}>{row.status.label}</Badge></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <div className="border-b border-slate-100 px-5 py-4">
          <p className="font-semibold text-slate-900">Menu sold</p>
          <p className="text-xs text-slate-500">Best sellers first.</p>
        </div>
        {state.loading ? <p className="px-5 py-8 text-sm text-slate-500">Loading…</p> : state.summary.length === 0 ? (
          <EmptyState icon={UtensilsCrossed} title="No menu sales recorded in this period" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {state.summary.map((row, index) => {
              const share = totals.sold ? (Number(row.quantity) / totals.sold) * 100 : 0
              return (
                <li key={row.menu_item_id} className="flex items-center gap-4 px-5 py-3">
                  <span className="w-6 text-right text-xs font-semibold text-slate-400">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="truncate font-medium text-slate-900">{row.name} <span className="text-xs font-normal text-slate-400">· {row.category}</span></p>
                      <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{qty(row.quantity)} sold</p>
                    </div>
                    <div className="mt-1.5 flex items-center gap-3">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-amber-400" style={{ width: `${share}%` }} />
                      </div>
                      <span className="w-24 text-right text-xs tabular-nums text-slate-500">{pesoAmount(row.amount)}</span>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
