import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Barcode,
  CalendarX,
  CheckCircle2,
  ClipboardList,
  Clock,
  PackageMinus,
  PackageX,
  RefreshCw,
  Truck
} from 'lucide-react'
import {
  listTafiAdminMissingDailyInputs,
  listTafiAdminStockInScans,
  listTafiAdminStockInventory,
  listTafiAdminStockRequests
} from '../../lib/supabase'
import { withoutHeadOffice } from '../../lib/branches'
import { clockTime, requestDay, timeRequestApi, useTimeRequests } from '../../lib/attendanceTimeRequests'

const PREVIEW_COUNT = 6

function manilaDateKey(offsetDays = 0) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())
  const date = new Date(`${today}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offsetDays)
  return date.toISOString().slice(0, 10)
}

function formatShortDate(dateKey) {
  return new Date(`${dateKey}T12:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' })
}

function formatQuantity(value) {
  const amount = Number(value)
  return Number.isFinite(amount) ? amount.toLocaleString('en-PH', { maximumFractionDigits: 2 }) : '—'
}

function countByBranch(rows) {
  const map = new Map()
  rows.forEach((row) => {
    const name = row.branch_name || 'Branch'
    map.set(name, (map.get(name) ?? 0) + 1)
  })
  return [...map.entries()].sort((a, b) => b[1] - a[1])
}

function AlertCard({ id, tone, icon: Icon, eyebrow, title, count, countLabel, description, items, emptyText, error, isLoading, actionLabel, onAction, children }) {
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? items : items.slice(0, PREVIEW_COUNT)
  const effectiveTone = !isLoading && !error && count === 0 ? 'clear' : tone

  return (
    <article id={id} data-part={`alerts#${id}`} className={`tafi-alert-card tafi-alert-${effectiveTone}`} aria-labelledby={`${id}-title`}>
      <header className="tafi-alert-card-header">
        <span className="tafi-alert-card-icon"><Icon size={20} aria-hidden="true" /></span>
        <div className="tafi-alert-card-heading">
          <p>{eyebrow}</p>
          <h3 id={`${id}-title`}>{title}</h3>
        </div>
        <div className="tafi-alert-card-count">
          <strong>{isLoading ? '…' : error ? '—' : count}</strong>
          <span>{countLabel}</span>
        </div>
      </header>
      <p className="tafi-alert-card-description">{description}</p>
      {children}
      {error ? (
        <p className="tafi-alert-card-message is-error" role="alert">{error}</p>
      ) : isLoading ? (
        <div className="tafi-alert-skeleton" aria-hidden="true"><span /><span /><span /></div>
      ) : items.length === 0 ? (
        <p className="tafi-alert-card-clear"><CheckCircle2 size={16} aria-hidden="true" />{emptyText}</p>
      ) : (
        <>
          <ul className="tafi-alert-list">
            {visible.map((item) => (
              <li key={item.key}>
                <span className="tafi-alert-list-main">
                  <strong>{item.title}</strong>
                  {item.detail && <small>{item.detail}</small>}
                </span>
                {item.value !== undefined && <span className="tafi-alert-pill">{item.value}</span>}
              </li>
            ))}
          </ul>
          {items.length > PREVIEW_COUNT && (
            <button type="button" className="tafi-alert-more" onClick={() => setExpanded((v) => !v)}>
              {expanded ? 'Show less' : `Show all ${items.length}`}
            </button>
          )}
        </>
      )}
      {onAction && (
        <button type="button" className="tafi-alert-action" onClick={onAction}>
          {actionLabel}
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      )}
    </article>
  )
}

export default function TafiOverviewAlerts({ sessionToken, onNavigate }) {
  const [reloadKey, setReloadKey] = useState(0)
  const timeRequests = useTimeRequests(timeRequestApi.tafiList, sessionToken)
  const waitingTimes = (timeRequests.rows ?? []).filter((row) => row.status === 'pending')
  const [state, setState] = useState({
    isLoading: true,
    stock: [], stockError: '',
    barcodes: [], barcodeError: '',
    requests: [], requestError: '',
    missing: [], missingError: '',
    loadedAt: null
  })
  const [range] = useState(() => ({ start: manilaDateKey(-30), end: manilaDateKey(-1) }))
  const [todayLabel] = useState(() => new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' }))

  useEffect(() => {
    let isCurrent = true
    const load = async () => {
      setState((current) => ({ ...current, isLoading: true }))
      if (!sessionToken) {
        const message = 'TAFI Admin session is unavailable. Please sign in again.'
        setState((current) => ({ ...current, isLoading: false, stockError: message, barcodeError: message, requestError: message, missingError: message }))
        return
      }
      const [stock, barcodes, requests, missing] = await Promise.all([
        listTafiAdminStockInventory(sessionToken),
        listTafiAdminStockInScans(sessionToken),
        listTafiAdminStockRequests(sessionToken),
        listTafiAdminMissingDailyInputs(sessionToken, range.start, range.end)
      ])
      if (!isCurrent) return
      setState({
        isLoading: false,
        stock: stock.data ?? [], stockError: stock.error?.message ?? '',
        barcodes: barcodes.data ?? [], barcodeError: barcodes.error?.message ?? '',
        requests: withoutHeadOffice(requests.data), requestError: requests.error?.message ?? '',
        missing: withoutHeadOffice(missing.data),
        missingError: missing.error?.message ?? '',
        loadedAt: new Date()
      })
    }
    void load()
    return () => {
      isCurrent = false
    }
  }, [range, reloadKey, sessionToken])

  const view = useMemo(() => {
    const outOfStock = state.stock
      .filter((item) => Number(item.available) <= 0)
      .sort((a, b) => String(a.item_description).localeCompare(String(b.item_description)))
    const lowStock = state.stock
      .filter((item) => {
        const available = Number(item.available)
        const reorder = Number(item.re_order_level)
        return available > 0 && reorder > 0 && available <= reorder
      })
      .sort((a, b) => Number(a.available) / Number(a.re_order_level) - Number(b.available) / Number(b.re_order_level))
    const unpriced = state.barcodes
      .filter((row) => row.price === null || row.price === undefined || row.price === '')
      .sort((a, b) => Number(b.scan_count ?? 0) - Number(a.scan_count ?? 0))

    const byStatus = (status) => state.requests.filter((row) => row.status === status)
    const pending = byStatus('pending')
    const approved = byStatus('approved')
    const preparing = byStatus('preparing')
    const delivered = byStatus('delivered')
    const reported = state.requests.filter((row) => row.discrepancy_status === 'reported')

    const missingByBranch = new Map()
    state.missing.forEach((row) => {
      const entry = missingByBranch.get(row.branch_id) ?? { name: row.branch_name, dates: [], inputs: new Map() }
      entry.dates.push(row.report_date)
      ;(row.missing_inputs ?? []).forEach((input) => entry.inputs.set(input, (entry.inputs.get(input) ?? 0) + 1))
      missingByBranch.set(row.branch_id, entry)
    })

    return { outOfStock, lowStock, unpriced, pending, approved, preparing, delivered, reported, missingByBranch }
  }, [state])

  const requestTasks = view.pending.length + view.approved.length + view.preparing.length + view.reported.length
  const summary = [
    { id: 'tafi-alert-requests', label: 'Stock requests', count: requestTasks, tone: 'urgent', error: state.requestError },
    { id: 'tafi-alert-time', label: 'Time requests', count: waitingTimes.length, tone: 'urgent', error: timeRequests.error },
    { id: 'tafi-alert-out', label: 'Out of stock', count: view.outOfStock.length, tone: 'urgent', error: state.stockError },
    { id: 'tafi-alert-low', label: 'Low stock', count: view.lowStock.length, tone: 'warning', error: state.stockError },
    { id: 'tafi-alert-price', label: 'Price not set', count: view.unpriced.length, tone: 'warning', error: state.barcodeError },
    { id: 'tafi-alert-missing', label: 'Missing entries', count: state.missing.length, tone: 'info', error: state.missingError }
  ]
  const totalOpen = summary.reduce((sum, item) => sum + (item.error ? 0 : item.count), 0)
  const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const go = (pageId) => (onNavigate ? () => onNavigate(pageId) : undefined)

  const requestItems = [
    ...countByBranch(view.reported).map(([name, n]) => ({ key: `r-${name}`, title: name, detail: 'Missing items reported by branch', value: `${n} line${n === 1 ? '' : 's'}` })),
    ...countByBranch(view.pending).map(([name, n]) => ({ key: `p-${name}`, title: name, detail: 'Waiting for your review', value: `${n} item${n === 1 ? '' : 's'}` })),
    ...countByBranch(view.approved).map(([name, n]) => ({ key: `a-${name}`, title: name, detail: 'Approved — ready to scan out', value: `${n} item${n === 1 ? '' : 's'}` })),
    ...countByBranch(view.preparing).map(([name, n]) => ({ key: `g-${name}`, title: name, detail: 'Being prepared', value: `${n} item${n === 1 ? '' : 's'}` }))
  ]

  return (
    <section className="tafi-alerts" aria-labelledby="tafi-alerts-heading">
      <header className={`tafi-alerts-hero${!state.isLoading && totalOpen === 0 ? ' is-clear' : ''}`}>
        <div className="tafi-alerts-hero-copy">
          <p className="branch-overview-heading-label">TAFI ADMIN · {todayLabel}</p>
          <h2 id="tafi-alerts-heading">Alerts &amp; Tasks</h2>
          <p>
            {state.isLoading
              ? 'Checking stock, prices, requests and daily entries…'
              : totalOpen === 0
                ? 'All clear — nothing needs your attention right now.'
                : `${totalOpen} thing${totalOpen === 1 ? '' : 's'} need${totalOpen === 1 ? 's' : ''} your attention.`}
          </p>
        </div>
        <button type="button" className="tafi-alerts-refresh" onClick={() => { setReloadKey((k) => k + 1); timeRequests.reload() }} disabled={state.isLoading}>
          <RefreshCw size={15} aria-hidden="true" className={state.isLoading ? 'finance-spin' : ''} />
          {state.loadedAt && !state.isLoading
            ? `Updated ${state.loadedAt.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}`
            : 'Refresh'}
        </button>
        <div className="tafi-alerts-summary">
          {summary.map((item) => (
            <button
              key={item.id}
              data-part={`alerts#${item.id}`}
              type="button"
              className={`tafi-alerts-chip tafi-alerts-chip-${!state.isLoading && !item.error && item.count === 0 ? 'clear' : item.tone}`}
              onClick={() => scrollTo(item.id)}
            >
              <strong>{state.isLoading ? '…' : item.error ? '—' : item.count}</strong>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </header>

      <div className="tafi-alerts-grid">
        <AlertCard
          id="tafi-alert-requests"
          tone="urgent"
          icon={ClipboardList}
          eyebrow="Branch orders"
          title="Stock requests"
          count={requestTasks}
          countLabel="open lines"
          description="Branch orders that need a review, scanning out, or a decision on missing items."
          items={requestItems}
          emptyText="No branch orders are waiting on TAFI."
          error={state.requestError}
          isLoading={state.isLoading}
          actionLabel="Open Branch Stock Requests"
          onAction={go('stock-requests')}
        >
          {!state.isLoading && !state.requestError && view.delivered.length > 0 && (
            <p className="tafi-alert-card-note">
              <Truck size={14} aria-hidden="true" />
              {view.delivered.length} delivered line{view.delivered.length === 1 ? ' is' : 's are'} waiting for the branch to count and confirm.
            </p>
          )}
        </AlertCard>

        <AlertCard
          id="tafi-alert-time"
          tone="urgent"
          icon={Clock}
          eyebrow="Attendance"
          title="Time requests"
          count={waitingTimes.length}
          countLabel="waiting"
          description="Employees who could not scan on time. Accept or reject the time the branch typed."
          items={waitingTimes.map((row) => ({
            key: row.request_id,
            title: row.employee_name,
            detail: `${row.branch_name} · ${requestDay(row.attendance_date)} · ${row.reason}`,
            value: row.times.filter(Boolean).map(clockTime).join(', ')
          }))}
          emptyText="No time request is waiting."
          error={timeRequests.error}
          isLoading={!timeRequests.rows && !timeRequests.error}
          actionLabel="Open Automatic Facial Attendance"
          onAction={go('automatic-facial-attendance')}
        />

        <AlertCard
          id="tafi-alert-out"
          tone="urgent"
          icon={PackageX}
          eyebrow="TAFI stock"
          title="Out of stock"
          count={view.outOfStock.length}
          countLabel="items"
          description="Items with nothing available. Branch requests for these cannot be delivered."
          items={view.outOfStock.map((item) => ({
            key: item.stock_inventory_id ?? item.stock_no,
            title: item.item_description,
            detail: [item.stock_no, item.category].filter(Boolean).join(' · '),
            value: `0 ${item.unit_of_measure ?? ''}`.trim()
          }))}
          emptyText="Every item has stock."
          error={state.stockError}
          isLoading={state.isLoading}
          actionLabel="Open TAFI Stock Inventory"
          onAction={go('stock-inventory')}
        />

        <AlertCard
          id="tafi-alert-low"
          tone="warning"
          icon={PackageMinus}
          eyebrow="TAFI stock"
          title="Low stock"
          count={view.lowStock.length}
          countLabel="items"
          description="At or below the re-order level. Order these before they run out."
          items={view.lowStock.map((item) => ({
            key: item.stock_inventory_id ?? item.stock_no,
            title: item.item_description,
            detail: `Re-order at ${formatQuantity(item.re_order_level)} ${item.unit_of_measure ?? ''}`.trim(),
            value: `${formatQuantity(item.available)} left`
          }))}
          emptyText="Nothing is below its re-order level."
          error={state.stockError}
          isLoading={state.isLoading}
          actionLabel="Create a Purchase Order"
          onAction={go('purchase-order')}
        />

        <AlertCard
          id="tafi-alert-price"
          tone="warning"
          icon={Barcode}
          eyebrow="Barcode inventory"
          title="Price not set"
          count={view.unpriced.length}
          countLabel="barcodes"
          description="Barcodes without a per-item price. HOITF totals for these show no amount."
          items={view.unpriced.map((row) => ({
            key: row.barcode,
            title: row.item_description || 'Unlinked barcode',
            detail: row.barcode,
            value: `${formatQuantity(row.scan_count ?? 0)} in stock`
          }))}
          emptyText="Every barcode has a price."
          error={state.barcodeError}
          isLoading={state.isLoading}
          actionLabel="Set prices in TAFI Stock Inventory"
          onAction={go('stock-inventory')}
        />

        <AlertCard
          id="tafi-alert-missing"
          tone="info"
          icon={CalendarX}
          eyebrow="Daily check · last 30 days"
          title="Missing daily entries"
          count={state.missing.length}
          countLabel="branch-days"
          description={`Days from ${formatShortDate(range.start)} to ${formatShortDate(range.end)} where a branch has not entered its records.`}
          items={[...view.missingByBranch.entries()].map(([branchId, entry]) => {
            const dates = [...entry.dates].sort().reverse()
            const inputs = [...entry.inputs.entries()].sort((a, b) => b[1] - a[1]).map(([input]) => input)
            return {
              key: branchId,
              title: entry.name,
              detail: `Latest: ${dates.slice(0, 3).map(formatShortDate).join(', ')}${dates.length > 3 ? '…' : ''} · ${inputs.slice(0, 3).join(', ')}`,
              value: `${dates.length} day${dates.length === 1 ? '' : 's'}`
            }
          })}
          emptyText="Every branch is up to date."
          error={state.missingError}
          isLoading={state.isLoading}
          actionLabel="Open Cash Receipts Journal"
          onAction={go('sales-crj')}
        />
      </div>
    </section>
  )
}
