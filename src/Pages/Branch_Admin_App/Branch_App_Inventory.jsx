import { useState } from 'react'
import { Check, History, Minus, PackageCheck, Plus, Search } from 'lucide-react'
import { Alert, cx, inputClass } from '../../components/ui'
import { formatDate } from '../../lib/workflowApi'
import { Panel, useLoad } from '../Employee_Account/employeeUi'
import { inventoryApi } from './branchAppData'
import { LIVE } from '../../lib/liveUpdates'

const qty = (value) => Number(value ?? 0).toLocaleString('en-PH', { maximumFractionDigits: 3 })

function UsageItem({ item, logged, token, onSaved }) {
  const [value, setValue] = useState(logged ? String(Number(item.usage_quantity)) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const beginning = Number(item.beginning_stock)
  const usage = Number(value || 0)
  const ending = beginning - usage
  const dirty = value !== '' && (!logged || usage !== Number(item.usage_quantity))

  const step = (delta) => {
    const next = Math.max(0, Math.min(beginning, Math.round((usage + delta) * 1000) / 1000))
    setValue(String(next))
  }

  const save = async () => {
    setError('')
    if (value === '' || !Number.isFinite(usage) || usage < 0) return setError('Enter a usage of zero or more.')
    if (Math.abs(usage * 1000 - Math.round(usage * 1000)) > 1e-6) return setError('Up to three decimal places only.')
    if (usage > beginning) return setError('Usage cannot be more than the beginning stock.')
    setBusy(true)
    try {
      await inventoryApi.record(token, item.branch_inventory_id, usage)
      onSaved(item.branch_inventory_id, usage)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className={cx('rounded-3xl bg-white p-4 shadow-sm ring-1', logged && !dirty ? 'ring-emerald-200' : dirty ? 'ring-2 ring-gold-300' : 'ring-slate-200/70')}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug text-slate-900">{item.item_description}</p>
          <p className="text-xs text-slate-500">{item.stock_no}{item.category ? ` · ${item.category}` : ''}</p>
        </div>
        {logged && !dirty && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700"><Check className="size-3" /> Logged</span>}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-slate-50 py-2">
          <p className="text-[11px] text-slate-500">Beginning</p>
          <p className="font-semibold tabular-nums text-slate-900">{qty(beginning)}</p>
        </div>
        <div className="rounded-2xl bg-gold-50 py-2">
          <p className="text-[11px] text-gold-700">Used</p>
          <p className="font-semibold tabular-nums text-gold-800">{qty(usage)}</p>
        </div>
        <div className={cx('rounded-2xl py-2', ending < 0 ? 'bg-rose-50' : 'bg-slate-50')}>
          <p className="text-[11px] text-slate-500">Ending</p>
          <p className={cx('font-semibold tabular-nums', ending < 0 ? 'text-rose-600' : 'text-slate-900')}>{qty(ending)}</p>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center rounded-2xl bg-slate-100 p-1">
          <button type="button" onClick={() => step(-1)} disabled={usage <= 0} className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-600 disabled:opacity-30" aria-label="Less">
            <Minus className="size-5" />
          </button>
          <input
            type="number" inputMode="decimal" min="0" step="any"
            value={value}
            placeholder="0"
            onChange={(event) => setValue(event.target.value)}
            onFocus={(event) => event.target.select()}
            className="w-0 min-w-0 flex-1 bg-transparent text-center text-xl font-semibold tabular-nums text-slate-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
            aria-label={`Used today: ${item.item_description}`}
          />
          <span className="max-w-[4.5rem] shrink truncate pr-2 text-xs text-slate-500" title={item.unit_of_measure}>{item.unit_of_measure}</span>
          <button type="button" onClick={() => step(1)} className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-slate-900 shadow-sm" aria-label="More">
            <Plus className="size-5" />
          </button>
        </div>
        <button type="button" onClick={save} disabled={busy || !dirty}
          className={cx('h-[52px] shrink-0 rounded-2xl px-4 text-sm font-semibold transition', dirty ? 'bg-gold-400 text-brand-950 shadow-sm' : 'bg-slate-100 text-slate-400')}>
          {busy ? '…' : 'Save'}
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
    </li>
  )
}

function UsageHistory({ token }) {
  const dates = useLoad(() => inventoryApi.dates(token), [token], { live: [LIVE.inventoryLog] })
  const [date, setDate] = useState('')
  const selected = date || dates.data?.[0]?.usage_date || ''
  const rows = useLoad(() => (selected ? inventoryApi.history(token, selected) : Promise.resolve([])), [token, selected], { live: [LIVE.inventoryLog] })

  return (
    <Panel title="Past logs" action={dates.data?.length ? (
      <select value={selected} onChange={(event) => setDate(event.target.value)} className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none">
        {dates.data.map((row) => <option key={row.usage_date} value={row.usage_date}>{formatDate(row.usage_date)}</option>)}
      </select>
    ) : null}>
      {dates.loading || rows.loading ? <p className="text-sm text-slate-500">Loading…</p>
        : !selected ? <p className="text-sm text-slate-500">No usage has been logged yet.</p>
          : (
            <ul className="divide-y divide-slate-100">
              {(rows.data ?? []).map((row) => (
                <li key={row.branch_inventory_id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{row.item_description}</p>
                    <p className="text-xs text-slate-500">{qty(row.beginning_stock)} → {qty(row.ending_stock)} {row.unit_of_measure}</p>
                  </div>
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-gold-700">−{qty(row.usage_quantity)}</p>
                </li>
              ))}
            </ul>
          )}
    </Panel>
  )
}

export default function BranchAppInventory({ token, inventory, onSaved }) {
  const [filter, setFilter] = useState('todo')
  const [category, setCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const items = inventory.data?.items ?? []
  const loggedIds = inventory.data?.loggedIds ?? new Set()
  const usageDate = items[0]?.usage_date

  const categories = ['All', ...new Set(items.map((item) => item.category).filter(Boolean))]
  const visible = items.filter((item) => (filter === 'all' || (filter === 'todo' ? !loggedIds.has(item.branch_inventory_id) : loggedIds.has(item.branch_inventory_id)))
    && (category === 'All' || item.category === category)
    && (!search.trim() || `${item.item_description} ${item.stock_no}`.toLowerCase().includes(search.trim().toLowerCase())))
  const progress = items.length ? Math.round((loggedIds.size / items.length) * 100) : 0

  if (inventory.loading) return <p className="text-center text-sm text-slate-500">Loading stock…</p>
  if (inventory.error) return <Alert>{inventory.error}</Alert>

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-700 text-gold-400"><PackageCheck className="size-6" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-500">Daily inventory log{usageDate ? ` · ${formatDate(usageDate, { dateStyle: 'full' })}` : ''}</p>
            <p className="text-lg font-semibold text-slate-900">{loggedIds.size} of {items.length} items logged</p>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>
        </div>
      </Panel>

      <div className="sticky top-[5.5rem] z-20 space-y-2 rounded-3xl bg-slate-100/95 py-1 backdrop-blur">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find stock…" className={cx(inputClass, 'rounded-2xl bg-white py-3 pl-10 text-base')} aria-label="Find stock" />
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white p-1 shadow-sm ring-1 ring-slate-200/70">
          {[['todo', `Not yet (${items.length - loggedIds.size})`], ['done', `Logged (${loggedIds.size})`], ['all', 'All']].map(([id, label]) => (
            <button key={id} type="button" onClick={() => setFilter(id)}
              className={cx('rounded-xl py-2 text-xs font-semibold transition', filter === id ? 'bg-brand-700 text-white' : 'text-slate-500')}>
              {label}
            </button>
          ))}
        </div>
        {categories.length > 2 && (
          <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {categories.map((name) => (
              <button key={name} type="button" onClick={() => setCategory(name)}
                className={cx('shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ring-1', category === name ? 'bg-gold-400 text-brand-950 ring-gold-400' : 'bg-white text-slate-600 ring-slate-200')}>
                {name}
              </button>
            ))}
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <Panel><p className="py-6 text-center text-sm text-slate-500">No branch inventory items yet.</p></Panel>
      ) : visible.length === 0 ? (
        <Panel>
          <p className="py-6 text-center text-sm text-slate-500">
            {filter === 'todo' && !search && category === 'All' ? 'Everything is logged for today. Nice work!' : 'No stock matches.'}
          </p>
        </Panel>
      ) : (
        <ul className="space-y-3">
          {visible.map((item) => (
            <UsageItem key={item.branch_inventory_id} item={item} logged={loggedIds.has(item.branch_inventory_id)} token={token} onSaved={onSaved} />
          ))}
        </ul>
      )}

      <button type="button" onClick={() => setShowHistory((open) => !open)}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/70">
        <History className="size-4" /> {showHistory ? 'Hide past logs' : 'Show past logs'}
      </button>
      {showHistory && <UsageHistory token={token} />}
    </div>
  )
}
