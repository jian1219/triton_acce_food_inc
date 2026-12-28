import { useShownTab } from '../../lib/hiddenSections'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  BarChart3, BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, ClipboardList, Minus, Plus,
  RotateCcw, Save, Search, UtensilsCrossed,
} from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, cx, inputClass } from '../../components/ui'
import SalesUsageReport from '../../components/SalesUsageReport'
import { longDate, manilaDate, menuApi, pesoAmount, qty, shiftDate } from '../../lib/menuApi'

const TABS = [
  { id: 'daily', label: 'Daily sales', icon: ClipboardList },
  { id: 'usage', label: 'Sales vs usage', icon: BarChart3 },
  { id: 'menu', label: 'Menu & recipes', icon: BookOpen },
]

function Stepper({ value, onChange, label }) {
  const set = (next) => onChange(Math.max(0, Math.min(100000, next)))
  return (
    <div className="flex items-center rounded-xl bg-slate-100 p-1">
      <button type="button" onClick={() => set(value - 1)} disabled={value <= 0}
        className="grid size-9 place-items-center rounded-lg text-slate-600 transition hover:bg-white disabled:opacity-30" aria-label={`Less ${label}`}>
        <Minus className="size-4" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min="0"
        value={value === 0 ? '' : value}
        placeholder="0"
        onChange={(event) => set(Math.floor(Number(event.target.value) || 0))}
        onFocus={(event) => event.target.select()}
        className="w-14 bg-transparent text-center text-lg font-semibold tabular-nums text-slate-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        aria-label={`${label} quantity sold`}
      />
      <button type="button" onClick={() => set(value + 1)}
        className="grid size-9 place-items-center rounded-lg bg-white text-slate-900 shadow-sm transition hover:bg-amber-50" aria-label={`More ${label}`}>
        <Plus className="size-4" />
      </button>
    </div>
  )
}

function DailySales({ token }) {
  const today = manilaDate()
  const [date, setDate] = useState(today)
  const [items, setItems] = useState([])
  const [draft, setDraft] = useState({})
  const [status, setStatus] = useState({ loading: true, error: '', notice: '' })
  const [saving, setSaving] = useState(false)
  const [category, setCategory] = useState('All')
  const [search, setSearch] = useState('')

  const load = useCallback(async (day) => {
    setStatus({ loading: true, error: '', notice: '' })
    try {
      const rows = await menuApi.listMenuSales(token, day)
      setItems(rows)
      setDraft(Object.fromEntries(rows.map((row) => [row.menu_item_id, Number(row.quantity)])))
      setStatus({ loading: false, error: '', notice: '' })
    } catch (error) {
      setStatus({ loading: false, error: error.message, notice: '' })
    }
  }, [token])

  useEffect(() => { load(date) }, [load, date])

  const changed = items.filter((item) => (draft[item.menu_item_id] ?? 0) !== Number(item.quantity))
  const categories = useMemo(() => ['All', ...new Set(items.map((item) => item.category))], [items])
  const totals = useMemo(() => items.reduce((acc, item) => {
    const count = draft[item.menu_item_id] ?? 0
    return { count: acc.count + count, amount: acc.amount + count * Number(item.price), lines: acc.lines + (count > 0 ? 1 : 0) }
  }, { count: 0, amount: 0, lines: 0 }), [items, draft])
  const lastSaved = items.filter((item) => item.updated_at).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]

  const visible = items.filter((item) => (category === 'All' || item.category === category)
    && (!search.trim() || item.name.toLowerCase().includes(search.trim().toLowerCase())))
  const grouped = visible.reduce((groups, item) => {
    ;(groups[item.category] ??= []).push(item)
    return groups
  }, {})

  const goTo = (next) => {
    if (next > today) return
    if (changed.length && !window.confirm(`You have ${changed.length} unsaved change${changed.length === 1 ? '' : 's'}. Leave this day without saving?`)) return
    setDate(next)
  }

  const save = async () => {
    setSaving(true)
    try {
      await menuApi.saveMenuSales(token, date, changed.map((item) => ({ menu_item_id: item.menu_item_id, quantity: draft[item.menu_item_id] ?? 0 })))
      await load(date)
      setStatus((s) => ({ ...s, notice: `Sales for ${longDate(date)} saved.` }))
    } catch (error) {
      setStatus((s) => ({ ...s, error: error.message }))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-4 bg-slate-950 px-5 py-5 text-white sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => goTo(shiftDate(date, -1))} className="grid size-10 place-items-center rounded-xl bg-white/10 hover:bg-white/20" aria-label="Previous day">
              <ChevronLeft className="size-5" />
            </button>
            <label className="relative">
              <span className="sr-only">Sales date</span>
              <input type="date" value={date} max={today} onChange={(event) => event.target.value && goTo(event.target.value)}
                className="rounded-xl border-0 bg-white/10 px-3 py-2 text-sm font-semibold text-white [color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-amber-400" />
            </label>
            <button type="button" onClick={() => goTo(shiftDate(date, 1))} disabled={date >= today} className="grid size-10 place-items-center rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30" aria-label="Next day">
              <ChevronRight className="size-5" />
            </button>
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-amber-300">
              <CalendarDays className="size-3.5" /> {date === today ? 'Today' : date === shiftDate(today, -1) ? 'Yesterday' : 'Sales date'}
            </p>
            <p className="truncate text-lg font-semibold">{longDate(date)}</p>
            <p className="text-xs text-slate-400">
              {lastSaved ? `Last saved by ${lastSaved.recorded_by_name ?? 'Branch Admin'} · ${new Date(lastSaved.updated_at).toLocaleString('en-PH', { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' })}` : 'Nothing saved for this day yet'}
            </p>
          </div>
          {date !== today && <Button tone="subtle" onClick={() => goTo(today)} className="bg-white/10 text-white hover:bg-white/20">Go to today</Button>}
        </div>
        <div className="grid grid-cols-3 divide-x divide-slate-100">
          {[
            ['Items sold', qty(totals.count)],
            ['Menu items with sales', `${totals.lines} / ${items.length}`],
            ['Sales value', pesoAmount(totals.amount)],
          ].map(([label, value]) => (
            <div key={label} className="px-4 py-3 text-center sm:text-left">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</p>
              <p className="truncate text-lg font-semibold tabular-nums text-slate-900">{value}</p>
            </div>
          ))}
        </div>
      </Card>

      <div className="sticky top-[4.5rem] z-10 flex flex-col gap-3 rounded-2xl bg-white/90 p-3 shadow-sm ring-1 ring-slate-200 backdrop-blur sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a menu item…" className={cx(inputClass, 'py-2 pl-9')} aria-label="Find a menu item" />
        </div>
        <div className="flex items-center gap-2">
          {changed.length > 0 && (
            <>
              <span className="hidden text-xs font-medium text-amber-700 sm:inline">{changed.length} unsaved</span>
              <Button tone="ghost" icon={RotateCcw} onClick={() => setDraft(Object.fromEntries(items.map((item) => [item.menu_item_id, Number(item.quantity)])))}>Undo</Button>
            </>
          )}
          <Button icon={changed.length ? Save : Check} onClick={save} loading={saving} disabled={!changed.length}>
            {changed.length ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'All saved'}
          </Button>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {categories.map((name) => {
          const count = name === 'All' ? items.length : items.filter((item) => item.category === name).length
          return (
            <button key={name} type="button" onClick={() => setCategory(name)}
              className={cx('shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold ring-1 transition',
                category === name ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50')}>
              {name} <span className={category === name ? 'text-amber-300' : 'text-slate-400'}>{count}</span>
            </button>
          )
        })}
      </div>

      <Alert>{status.error}</Alert>
      <Alert tone="green">{status.notice}</Alert>

      {status.loading ? <p className="text-sm text-slate-500">Loading the menu…</p> : items.length === 0 ? (
        <Card><EmptyState icon={UtensilsCrossed} title="No menu yet">TAFI Admin adds the menu items and their recipes in Inventory → Menu &amp; Recipes.</EmptyState></Card>
      ) : visible.length === 0 ? (
        <Card><EmptyState icon={Search} title="No menu item matches your search" /></Card>
      ) : (
        Object.entries(grouped).map(([groupName, groupItems]) => (
          <section key={groupName} className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">{groupName}</p>
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {groupItems.map((item) => {
                const count = draft[item.menu_item_id] ?? 0
                const dirty = count !== Number(item.quantity)
                return (
                  <div key={item.menu_item_id}
                    className={cx('flex items-center gap-3 rounded-2xl bg-white p-3 pl-4 shadow-sm ring-1 transition',
                      count > 0 ? 'ring-amber-300' : 'ring-slate-200', dirty && 'ring-2 ring-amber-400')}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900" title={item.name}>{item.name}</p>
                      <p className="text-xs text-slate-500">
                        {pesoAmount(item.price)}
                        {count > 0 && <span className="font-semibold text-slate-700"> · {pesoAmount(count * Number(item.price))}</span>}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {item.ingredients.length === 0 && <Badge tone="amber">No recipe yet</Badge>}
                        {dirty && <Badge tone="amber">Not saved</Badge>}
                      </div>
                    </div>
                    <Stepper value={count} label={item.name} onChange={(next) => setDraft((d) => ({ ...d, [item.menu_item_id]: next }))} />
                  </div>
                )
              })}
            </div>
          </section>
        ))
      )}
    </div>
  )
}

function MenuReference({ token }) {
  const [state, setState] = useState({ items: [], loading: true, error: '' })
  useEffect(() => {
    let active = true
    menuApi.listMenuSales(token, manilaDate())
      .then((items) => active && setState({ items, loading: false, error: '' }))
      .catch((error) => active && setState({ items: [], loading: false, error: error.message }))
    return () => { active = false }
  }, [token])

  if (state.loading) return <p className="text-sm text-slate-500">Loading…</p>
  return (
    <div className="space-y-4">
      <Alert>{state.error}</Alert>
      <p className="text-sm text-slate-600">The menu and recipes are set by TAFI Admin. Each serving uses the stock below; this is how expected stock usage is worked out.</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {state.items.map((item) => (
          <Card key={item.menu_item_id} className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold text-slate-900">{item.name}</p>
                <p className="text-xs text-slate-500">{item.category} · {pesoAmount(item.price)}</p>
              </div>
              <Badge tone={item.ingredients.length ? 'blue' : 'amber'}>{item.ingredients.length ? `${item.ingredients.length} ingredient${item.ingredients.length === 1 ? '' : 's'}` : 'No recipe'}</Badge>
            </div>
            {item.ingredients.length > 0 && (
              <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                {item.ingredients.map((line) => (
                  <li key={line.stock_inventory_id} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate text-slate-700">{line.item_description}</span>
                    <span className="shrink-0 font-medium tabular-nums text-slate-900">{qty(line.quantity)} {line.unit}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
      </div>
    </div>
  )
}

export default function BranchMenuSales({ branchAdmin, branchName }) {
  const token = branchAdmin?.session_token
  const [tab, setTab] = useShownTab('menu-sales', useState('daily'))
  const loadSummary = useCallback((start, end) => menuApi.branchSalesSummary(token, start, end), [token])
  const loadUsage = useCallback((start, end) => menuApi.branchUsageReport(token, start, end), [token])

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-600">{branchName}</p>
          <p className="text-2xl font-semibold tracking-tight text-slate-900">Branch Sales Inventory</p>
          <p className="text-sm text-slate-500">Record how many of each menu item you sold, then compare it with the stock you used.</p>
        </div>
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button data-part={`menu-sales#${id}`} key={id} type="button" onClick={() => setTab(id)}
              className={cx('inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition', tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>
              <Icon className="size-4" aria-hidden="true" /> <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>
      {tab === 'daily' && <DailySales token={token} />}
      {tab === 'usage' && <SalesUsageReport loadSummary={loadSummary} loadUsage={loadUsage} branchLabel={(branchName || 'branch').replace(/\s+/g, '-').toLowerCase()} />}
      {tab === 'menu' && <MenuReference token={token} />}
    </div>
  )
}
