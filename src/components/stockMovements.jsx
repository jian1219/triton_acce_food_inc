import { useShownTab } from '../lib/hiddenSections'
import { useEffect, useMemo, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Boxes, Building2, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Download, Flame, List, PackageSearch, RefreshCw, TrendingDown } from 'lucide-react'
import { FinanceBranchHero } from './financeWorkspace'
import { ChangeBadge } from './financeCharts'
import { daysInMonth, formatPesoCents, manilaToday, monthLabel, shiftMonth, toCents } from '../lib/branchFinance'
import { tunaWeeks } from '../lib/tunaRoyalty'

const ALL = 'all'
const qtyFormatter = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 })
const qty = (value) => (value ? qtyFormatter.format(value) : '—')
const peso = (cents) => (cents ? formatPesoCents(cents) : '—')
const dayLabel = (date) => {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })
}

function emptyTotals() {
  return { inQty: 0, inCents: 0, outQty: 0, outCents: 0, inLines: 0, outLines: 0 }
}

function addLine(totals, line) {
  if (line.movement === 'in') {
    totals.inQty += line.qty
    totals.inCents += line.cents
    totals.inLines += 1
  } else {
    totals.outQty += line.qty
    totals.outCents += line.cents
    totals.outLines += 1
  }
  return totals
}

function itemKey(line) {
  return line.stock_inventory_id || `${line.stock_no}|${line.item_description}`
}

function groupItems(lines, daysWithUsage) {
  const map = new Map()
  lines.forEach((line) => {
    const key = itemKey(line)
    const entry = map.get(key) ?? { key, stockNo: line.stock_no, name: line.item_description, unit: line.unit_of_measure, category: line.category || 'Uncategorized', ...emptyTotals(), unpriced: 0 }
    addLine(entry, line)
    if (line.price_source === 'none') entry.unpriced += 1
    map.set(key, entry)
  })
  return [...map.values()]
    .map((entry) => ({ ...entry, avgDailyOut: daysWithUsage ? entry.outQty / daysWithUsage : 0 }))
    .sort((a, b) => b.outCents - a.outCents || a.name.localeCompare(b.name))
}

function MovementBar({ inCents, outCents, max }) {
  return (
    <span className="stock-move-bar" aria-hidden="true">
      <i className="is-in" style={{ width: `${max ? (inCents / max) * 100 : 0}%` }} />
      <i className="is-out" style={{ width: `${max ? (outCents / max) * 100 : 0}%` }} />
    </span>
  )
}

function DayDetail({ date, lines, showBranch }) {
  const rows = lines.filter((line) => line.movement_date === date)
  return (
    <div className="stock-day-detail">
      <h4>{dayLabel(date)}</h4>
      {rows.length === 0 ? <p className="tuna-empty">Nothing recorded this day.</p> : <LinesTable lines={rows} showBranch={showBranch} hideDate />}
    </div>
  )
}

function PriceTag({ line }) {
  if (line.price_source === 'tafi') return <em className="stock-price-tag" title="No delivery price yet for this item — TAFI barcode price used">TAFI price</em>
  if (line.price_source === 'none') return <em className="stock-price-tag is-none" title="This item has no price yet">No price</em>
  return null
}

function LinesTable({ lines, showBranch, hideDate }) {
  return (
    <div className="tuna-table-wrap">
      <table className="tuna-table">
        <thead>
          <tr>
            {!hideDate && <th scope="col">Date</th>}
            {showBranch && <th scope="col">Branch</th>}
            <th scope="col">Type</th>
            <th scope="col">Stock no.</th>
            <th scope="col">Item</th>
            <th scope="col" className="num">Qty</th>
            <th scope="col" className="num">Unit price</th>
            <th scope="col" className="num">Total</th>
            <th scope="col">Reference</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => (
            <tr key={`${line.movement_date}-${line.movement}-${itemKey(line)}-${line.branch_id ?? ''}-${index}`}>
              {!hideDate && <td>{dayLabel(line.movement_date)}</td>}
              {showBranch && <td>{line.branch_name}</td>}
              <td><span className={`stock-move-pill is-${line.movement}`}>{line.movement === 'in' ? 'Stock in' : 'Stock out'}</span></td>
              <td className="muted">{line.stock_no || '—'}</td>
              <th scope="row">{line.item_description}<small>{line.unit_of_measure}</small></th>
              <td className="num">{qty(line.qty)}</td>
              <td className="num">{line.unit_price === null || line.unit_price === undefined ? '—' : formatPesoCents(toCents(line.unit_price))} <PriceTag line={line} /></td>
              <td className="num strong">{peso(line.cents)}</td>
              <td className="muted">{line.reference || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Stock in / stock out report with prices, per day, week and month.
 * load(from, to, branchId) → { data, error }. branches (optional) shows branch chips with "All branches".
 */
export function StockMovementsReport({ eyebrow, title = 'Branch Stock Records', load, branches, isLoadingBranches, fileLabel }) {
  const [today] = useState(manilaToday)
  const currentMonth = today.slice(0, 7)
  const [monthKey, setMonthKey] = useState(currentMonth)
  const [branchChoice, setBranchChoice] = useState(ALL)
  const [view, setView] = useShownTab('movements', useState('daily'))
  const [selectedDay, setSelectedDay] = useState('')
  const [reloadCount, setReloadCount] = useState(0)
  const [isExporting, setIsExporting] = useState(false)
  const [result, setResult] = useState({ key: '', rows: [], error: '' })

  const hasBranches = Array.isArray(branches)
  const branchId = hasBranches && branchChoice !== ALL ? branchChoice : null
  const year = monthKey.slice(0, 4)
  const requestKey = `${year}:${branchId ?? ALL}:${reloadCount}`
  const isLoading = result.key !== requestKey

  useEffect(() => {
    let cancelled = false
    const to = `${year}-12-31` < today ? `${year}-12-31` : today
    load(`${year}-01-01`, to, branchId).then(({ data, error }) => {
      if (cancelled) return
      setResult({ key: requestKey, rows: data ?? [], error: error?.message || '' })
    })
    return () => { cancelled = true }
  }, [branchId, load, requestKey, today, year])

  const lines = useMemo(() => result.rows.map((row) => ({
    ...row,
    movement_date: String(row.movement_date).slice(0, 10),
    qty: Number(row.quantity) || 0,
    cents: toCents(row.total_price)
  })), [result.rows])

  const monthLines = useMemo(() => lines.filter((line) => line.movement_date.slice(0, 7) === monthKey), [lines, monthKey])
  const monthTotals = monthLines.reduce(addLine, emptyTotals())
  const previousTotals = lines.filter((line) => line.movement_date.slice(0, 7) === shiftMonth(monthKey, -1)).reduce(addLine, emptyTotals())
  const usageDays = new Set(monthLines.filter((line) => line.movement === 'out').map((line) => line.movement_date)).size
  const items = useMemo(() => groupItems(monthLines, usageDays), [monthLines, usageDays])
  const topItem = items.find((item) => item.outCents > 0)
  const unpricedCount = monthLines.filter((line) => line.price_source === 'none').length
  const tafiPricedCount = monthLines.filter((line) => line.price_source === 'tafi').length

  const days = useMemo(() => {
    const lastDay = monthKey === currentMonth ? Number(today.slice(8, 10)) : daysInMonth(monthKey)
    return Array.from({ length: lastDay }, (_, index) => {
      const date = `${monthKey}-${String(index + 1).padStart(2, '0')}`
      const dayLines = monthLines.filter((line) => line.movement_date === date)
      return { date, ...dayLines.reduce(addLine, emptyTotals()), items: new Set(dayLines.filter((l) => l.movement === 'out').map(itemKey)).size }
    }).reverse()
  }, [currentMonth, monthKey, monthLines, today])
  const dayMax = Math.max(0, ...days.map((day) => Math.max(day.inCents, day.outCents)))

  const weeks = useMemo(() => tunaWeeks(monthKey).filter((week) => week.startDate <= today).map((week) => {
    const weekLines = monthLines.filter((line) => line.movement_date >= week.startDate && line.movement_date <= week.endDate)
    const totals = weekLines.reduce(addLine, emptyTotals())
    const daysUsed = new Set(weekLines.filter((line) => line.movement === 'out').map((line) => line.movement_date)).size
    return { ...week, ...totals, daysUsed, items: groupItems(weekLines, daysUsed).slice(0, 3) }
  }), [monthKey, monthLines, today])
  const weekMax = Math.max(0, ...weeks.map((week) => Math.max(week.inCents, week.outCents)))

  const months = useMemo(() => Array.from({ length: 12 }, (_, index) => {
    const key = `${year}-${String(index + 1).padStart(2, '0')}`
    const monthRows = lines.filter((line) => line.movement_date.slice(0, 7) === key)
    const daysUsed = new Set(monthRows.filter((line) => line.movement === 'out').map((line) => line.movement_date)).size
    return { key, ...monthRows.reduce(addLine, emptyTotals()), daysUsed }
  }).filter((month) => month.key <= currentMonth), [currentMonth, lines, year])
  const monthMax = Math.max(0, ...months.map((month) => Math.max(month.inCents, month.outCents)))

  const branchRows = useMemo(() => {
    if (!hasBranches || branchId) return []
    return branches.map((branch) => {
      const rows = monthLines.filter((line) => line.branch_id === branch.branch_id)
      const daysUsed = new Set(rows.filter((line) => line.movement === 'out').map((line) => line.movement_date)).size
      return { ...branch, ...rows.reduce(addLine, emptyTotals()), daysUsed }
    })
  }, [branchId, branches, hasBranches, monthLines])

  const showBranch = hasBranches && !branchId
  const views = [
    { id: 'daily', label: 'Daily', icon: CalendarDays },
    { id: 'weekly', label: 'Weekly', icon: CalendarRange },
    { id: 'monthly', label: `Monthly ${year}`, icon: TrendingDown },
    { id: 'items', label: 'Per item', icon: PackageSearch },
    ...(showBranch ? [{ id: 'branches', label: 'By branch', icon: Building2 }] : []),
    { id: 'records', label: 'All records', icon: List }
  ]

  const changeMonth = (key) => {
    if (!key || key > currentMonth) return
    setMonthKey(key)
    setSelectedDay('')
  }

  const exportExcel = async () => {
    setIsExporting(true)
    try {
      const { downloadStockMovements } = await import('../lib/stockMovementsXlsx')
      await downloadStockMovements({
        title: `${fileLabel || title} · ${monthLabel(monthKey)}`,
        fileName: `stock-records-${(fileLabel || 'branch').toLowerCase()}-${monthKey}`,
        days: [...days].reverse(),
        weeks,
        months,
        items,
        lines: monthLines,
        showBranch
      })
    } finally {
      setIsExporting(false)
    }
  }

  const heroBranches = hasBranches ? [{ branch_id: ALL, branch_name: 'All branches' }, ...branches] : undefined

  return (
    <section className="tuna-page stock-move-page finance-skin">
      <FinanceBranchHero
        eyebrow={eyebrow}
        title={title}
        description="Stock in is what the branch received from TAFI. Stock out is the daily consumption from the Daily Inventory Log."
        icon={Boxes}
        tone="sales"
        branches={heroBranches}
        selectedBranchId={branchChoice}
        onSelectBranch={(id) => { setBranchChoice(id); setSelectedDay('') }}
        isLoadingBranches={isLoadingBranches}
        actions={(
          <div className="tuna-month-nav">
            <button type="button" onClick={() => changeMonth(shiftMonth(monthKey, -1))} aria-label="Previous month"><ChevronLeft size={16} /></button>
            <input type="month" value={monthKey} max={currentMonth} onChange={(event) => changeMonth(event.target.value)} aria-label="Month" />
            <button type="button" onClick={() => changeMonth(shiftMonth(monthKey, 1))} disabled={monthKey >= currentMonth} aria-label="Next month"><ChevronRight size={16} /></button>
            <button type="button" onClick={() => setReloadCount((count) => count + 1)} disabled={isLoading} aria-label="Refresh"><RefreshCw size={15} className={isLoading ? 'spin' : ''} /></button>
            <button type="button" className="tuna-hero-button" onClick={exportExcel} disabled={isLoading || isExporting || monthLines.length === 0}><Download size={15} aria-hidden="true" /> {isExporting ? 'Preparing…' : 'Excel'}</button>
          </div>
        )}
      >
        <div className={`finance-snapshot${isLoading ? ' is-loading' : ''}`}>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><ArrowDownToLine size={14} aria-hidden="true" />Stock in · {monthLabel(monthKey, 'short')}<ChangeBadge current={monthTotals.inCents} previous={previousTotals.inCents} goodWhenUp /></span>
            <strong>{formatPesoCents(monthTotals.inCents)}</strong>
            <small>{monthTotals.inLines} item line{monthTotals.inLines === 1 ? '' : 's'} received</small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><ArrowUpFromLine size={14} aria-hidden="true" />Consumption<ChangeBadge current={monthTotals.outCents} previous={previousTotals.outCents} goodWhenUp={false} /></span>
            <strong>{formatPesoCents(monthTotals.outCents)}</strong>
            <small>vs {formatPesoCents(previousTotals.outCents)} last month</small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><CalendarDays size={14} aria-hidden="true" />Average per day</span>
            <strong>{formatPesoCents(usageDays ? Math.round(monthTotals.outCents / usageDays) : 0)}</strong>
            <small>{usageDays} day{usageDays === 1 ? '' : 's'} with usage logged</small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><Flame size={14} aria-hidden="true" />Top consumed</span>
            <strong>{topItem ? topItem.name : '—'}</strong>
            <small>{topItem ? `${formatPesoCents(topItem.outCents)} · ${qty(topItem.outQty)} ${topItem.unit}` : 'No consumption yet'}</small>
          </div>
        </div>
      </FinanceBranchHero>

      {result.error && <p className="tuna-message is-error" role="alert">{result.error}</p>}
      {(unpricedCount > 0 || tafiPricedCount > 0) && (
        <p className="stock-move-note">
          {tafiPricedCount > 0 && <>{tafiPricedCount} usage line{tafiPricedCount === 1 ? ' is' : 's are'} valued at TAFI’s barcode price because the item hasn’t been delivered to this branch yet. </>}
          {unpricedCount > 0 && <>{unpricedCount} line{unpricedCount === 1 ? ' has' : 's have'} no price yet and count as ₱0.</>}
        </p>
      )}

      <div className="tuna-view-tabs" role="tablist">
        {views.map(({ id, label, icon: Icon }) => (
          <button data-part={`movements#${id}`} key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? 'active' : ''} onClick={() => setView(id)}>
            <Icon size={15} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      {isLoading && result.key === '' ? <div className="tuna-card"><p className="tuna-empty">Loading…</p></div> : (
        <>
          {view === 'daily' && (
            <div className="tuna-card">
              <div className="tuna-card-head">
                <div>
                  <h3>Per day · {monthLabel(monthKey)}</h3>
                  <p>Select a day to see every item received and consumed.</p>
                </div>
                <span className="stock-move-legend"><i className="is-in" /> Stock in <i className="is-out" /> Consumption</span>
              </div>
              <div className="tuna-table-wrap">
                <table className="tuna-table stock-move-table">
                  <thead>
                    <tr>
                      <th scope="col">Day</th>
                      <th scope="col" className="num">Stock in</th>
                      <th scope="col" className="num">Consumption</th>
                      <th scope="col" className="num">Items used</th>
                      <th scope="col" className="stock-move-bar-col" aria-label="Chart" />
                    </tr>
                  </thead>
                  <tbody>
                    {days.map((day) => (
                      <tr key={day.date} className={`is-clickable${selectedDay === day.date ? ' is-current' : ''}${day.outLines || day.inLines ? '' : ' is-zero'}`} onClick={() => setSelectedDay(selectedDay === day.date ? '' : day.date)}>
                        <th scope="row">{dayLabel(day.date)}</th>
                        <td className="num">{peso(day.inCents)}</td>
                        <td className="num strong">{day.outLines ? peso(day.outCents) : <span className="tuna-missing-tag">No usage</span>}</td>
                        <td className="num">{day.items || '—'}</td>
                        <td className="stock-move-bar-col"><MovementBar inCents={day.inCents} outCents={day.outCents} max={dayMax} /></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Month</th>
                      <td className="num">{formatPesoCents(monthTotals.inCents)}</td>
                      <td className="num">{formatPesoCents(monthTotals.outCents)}</td>
                      <td className="num">{items.filter((item) => item.outLines).length}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
              {selectedDay && <DayDetail date={selectedDay} lines={monthLines} showBranch={showBranch} />}
            </div>
          )}

          {view === 'weekly' && (
            <div className="tuna-card">
              <div className="tuna-card-head">
                <div>
                  <h3>Per week · {monthLabel(monthKey)}</h3>
                  <p>Calendar weeks, Monday to Sunday. The first and last week of the month stop at the month’s edge.</p>
                </div>
              </div>
              {weeks.length === 0 ? <p className="tuna-empty">No week of this month has started yet.</p> : (
                <div className="tuna-table-wrap">
                  <table className="tuna-table stock-move-table">
                    <thead>
                      <tr>
                        <th scope="col">Week</th>
                        <th scope="col" className="num">Stock in</th>
                        <th scope="col" className="num">Consumption</th>
                        <th scope="col" className="num">Avg / day</th>
                        <th scope="col">Top consumed</th>
                        <th scope="col" className="stock-move-bar-col" aria-label="Chart" />
                      </tr>
                    </thead>
                    <tbody>
                      {weeks.map((week) => (
                        <tr key={week.no}>
                          <th scope="row">{week.label}<small>{week.range}</small></th>
                          <td className="num">{peso(week.inCents)}</td>
                          <td className="num strong">{peso(week.outCents)}</td>
                          <td className="num">{peso(week.daysUsed ? Math.round(week.outCents / week.daysUsed) : 0)}<small>{week.daysUsed} day{week.daysUsed === 1 ? '' : 's'} logged</small></td>
                          <td>{week.items.filter((item) => item.outCents).map((item) => item.name).join(', ') || '—'}</td>
                          <td className="stock-move-bar-col"><MovementBar inCents={week.inCents} outCents={week.outCents} max={weekMax} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {view === 'monthly' && (
            <div className="tuna-card">
              <div className="tuna-card-head">
                <div>
                  <h3>Per month · {year}</h3>
                  <p>Select a month to open its daily view.</p>
                </div>
              </div>
              <div className="tuna-table-wrap">
                <table className="tuna-table stock-move-table">
                  <thead>
                    <tr>
                      <th scope="col">Month</th>
                      <th scope="col" className="num">Stock in</th>
                      <th scope="col" className="num">Consumption</th>
                      <th scope="col" className="num">vs previous</th>
                      <th scope="col" className="num">Avg / day</th>
                      <th scope="col" className="stock-move-bar-col" aria-label="Chart" />
                    </tr>
                  </thead>
                  <tbody>
                    {months.map((month, index) => (
                      <tr key={month.key} className={`is-clickable${month.key === monthKey ? ' is-current' : ''}`} onClick={() => { changeMonth(month.key); setView('daily') }}>
                        <th scope="row">{monthLabel(month.key)}</th>
                        <td className="num">{peso(month.inCents)}</td>
                        <td className="num strong">{peso(month.outCents)}</td>
                        <td className="num">{index > 0 && (month.outCents || months[index - 1].outCents) ? <ChangeBadge current={month.outCents} previous={months[index - 1].outCents} goodWhenUp={false} /> : '—'}</td>
                        <td className="num">{peso(month.daysUsed ? Math.round(month.outCents / month.daysUsed) : 0)}</td>
                        <td className="stock-move-bar-col"><MovementBar inCents={month.inCents} outCents={month.outCents} max={monthMax} /></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">{year} total</th>
                      <td className="num">{formatPesoCents(months.reduce((sum, month) => sum + month.inCents, 0))}</td>
                      <td className="num">{formatPesoCents(months.reduce((sum, month) => sum + month.outCents, 0))}</td>
                      <td colSpan={3} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {view === 'items' && (
            <div className="tuna-card">
              <div className="tuna-card-head">
                <div>
                  <h3>Per item · {monthLabel(monthKey)}</h3>
                  <p>Received and consumed per item, highest consumption first.</p>
                </div>
              </div>
              {items.length === 0 ? <p className="tuna-empty">No stock in or consumption this month.</p> : (
                <div className="tuna-table-wrap">
                  <table className="tuna-table">
                    <thead>
                      <tr>
                        <th scope="col">Item</th>
                        <th scope="col">Category</th>
                        <th scope="col" className="num">In qty</th>
                        <th scope="col" className="num">In value</th>
                        <th scope="col" className="num">Used qty</th>
                        <th scope="col" className="num">Used value</th>
                        <th scope="col" className="num">Avg used / day</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item) => (
                        <tr key={item.key}>
                          <th scope="row">{item.name}<small>{item.stockNo ? `${item.stockNo} · ` : ''}{item.unit}{item.unpriced ? ' · no price' : ''}</small></th>
                          <td className="muted">{item.category}</td>
                          <td className="num">{qty(item.inQty)}</td>
                          <td className="num">{peso(item.inCents)}</td>
                          <td className="num">{qty(item.outQty)}</td>
                          <td className="num strong">{peso(item.outCents)}</td>
                          <td className="num">{item.avgDailyOut ? `${qty(item.avgDailyOut)} ${item.unit}` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row" colSpan={3}>Total</th>
                        <td className="num">{formatPesoCents(monthTotals.inCents)}</td>
                        <td />
                        <td className="num">{formatPesoCents(monthTotals.outCents)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          )}

          {view === 'branches' && (
            <div className="tuna-card">
              <div className="tuna-card-head">
                <div>
                  <h3>By branch · {monthLabel(monthKey)}</h3>
                  <p>Select a branch to see only its records.</p>
                </div>
              </div>
              <div className="tuna-table-wrap">
                <table className="tuna-table stock-move-table">
                  <thead>
                    <tr>
                      <th scope="col">Branch</th>
                      <th scope="col" className="num">Stock in</th>
                      <th scope="col" className="num">Consumption</th>
                      <th scope="col" className="num">Avg / day</th>
                      <th scope="col" className="num">Days logged</th>
                    </tr>
                  </thead>
                  <tbody>
                    {branchRows.map((branch) => (
                      <tr key={branch.branch_id} className="is-clickable" onClick={() => setBranchChoice(branch.branch_id)}>
                        <th scope="row">{branch.branch_name}</th>
                        <td className="num">{peso(branch.inCents)}</td>
                        <td className="num strong">{peso(branch.outCents)}</td>
                        <td className="num">{peso(branch.daysUsed ? Math.round(branch.outCents / branch.daysUsed) : 0)}</td>
                        <td className="num">{branch.daysUsed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {view === 'records' && (
            <div className="tuna-card">
              <div className="tuna-card-head">
                <div>
                  <h3>All records · {monthLabel(monthKey)}</h3>
                  <p>{monthLines.length} line{monthLines.length === 1 ? '' : 's'}, newest first.</p>
                </div>
              </div>
              {monthLines.length === 0 ? <p className="tuna-empty">No records this month.</p> : <LinesTable lines={[...monthLines].reverse()} showBranch={showBranch} />}
            </div>
          )}
        </>
      )}
    </section>
  )
}
