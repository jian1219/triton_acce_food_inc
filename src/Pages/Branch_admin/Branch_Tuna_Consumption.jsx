import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Fish, RefreshCw, Save, Scale, Trophy, Undo2, Wallet } from 'lucide-react'
import { FinanceBranchHero } from '../../components/financeWorkspace'
import { ConsumptionMatrixTable, DailyConsumptionTable } from '../../components/tunaConsumption'
import { daysInMonth, formatPesoCents, manilaToday, monthLabel, shiftMonth } from '../../lib/branchFinance'
import { listBranchAdminTunaConsumption, listBranchAdminTunaProducts, saveBranchAdminTunaConsumptionDay } from '../../lib/supabase'
import { consumptionMatrix, dailyTotals, daysMatrix, formatKg, kgFormatter, shortDay, startedWeeks, tunaWeeks, weekDates, weekOfDate } from '../../lib/tunaRoyalty'

const KG_PATTERN = /^\d{0,6}(\.\d{0,2})?$/

const longDay = (date) => {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
}

function DayEntry({ date, products, dayRows, isSaving, onSave, onDirtyChange }) {
  const savedByProduct = useMemo(() => new Map(dayRows.map((row) => [row.product_id, row])), [dayRows])
  const lines = useMemo(() => {
    const list = products.map((product) => ({
      productId: product.id,
      name: product.name,
      pricePerKg: Number(savedByProduct.get(product.id)?.price_per_kg ?? product.price_per_kg) || 0,
      sortOrder: product.sort_order ?? 0
    }))
    // Lines of products TAFI has since removed from the list stay editable.
    dayRows.forEach((row) => {
      if (!list.some((line) => line.productId === row.product_id)) {
        list.push({ productId: row.product_id, name: row.product_name, pricePerKg: Number(row.price_per_kg) || 0, sortOrder: row.sort_order ?? 0 })
      }
    })
    return list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  }, [products, savedByProduct, dayRows])

  const initialDraft = useMemo(
    () => Object.fromEntries(lines.map((line) => [line.productId, savedByProduct.has(line.productId) ? String(Number(savedByProduct.get(line.productId).quantity_kg)) : ''])),
    [lines, savedByProduct]
  )
  const [draft, setDraft] = useState(initialDraft)
  const [message, setMessage] = useState(null)

  const changed = (next) => lines.some((line) => (Number(next[line.productId]) || 0) !== (Number(initialDraft[line.productId]) || 0))
  const isDirty = changed(draft)
  const totals = lines.reduce((sum, line) => {
    const kg = Number(draft[line.productId]) || 0
    return { kg: sum.kg + kg, cents: sum.cents + Math.round(kg * line.pricePerKg * 100) }
  }, { kg: 0, cents: 0 })

  const update = (productId, value) => {
    if (!KG_PATTERN.test(value)) return
    const next = { ...draft, [productId]: value }
    setDraft(next)
    setMessage(null)
    onDirtyChange(changed(next))
  }

  const reset = () => {
    setDraft(initialDraft)
    setMessage(null)
    onDirtyChange(false)
  }

  const submit = async (event) => {
    event.preventDefault()
    const items = lines.map((line) => ({ product_id: line.productId, quantity_kg: Number(draft[line.productId]) || 0 }))
    const error = await onSave(items)
    if (error) setMessage({ tone: 'error', text: error })
  }

  return (
    <form className="tuna-entry fm-theme fm-card" onSubmit={submit}>
      <div className="tuna-entry-head">
        <div>
          <h3>{longDay(date)}</h3>
          <p>Enter the kilos of each product used today. Leave blank if none. The weekly total adds up the days.</p>
        </div>
        <span className={`tuna-status ${dayRows.length ? 'is-saved' : 'is-open'}`}>
          {dayRows.length ? `Saved · ${dayRows.length} product${dayRows.length === 1 ? '' : 's'}` : 'Not recorded yet'}
        </span>
      </div>

      <div className="tuna-entry-grid">
        {lines.map((line) => {
          const kg = Number(draft[line.productId]) || 0
          return (
            <label key={line.productId} className={`tuna-entry-item${kg ? ' has-value' : ''}`}>
              <span className="tuna-entry-name">
                {line.name}
                <small>{formatPesoCents(Math.round(line.pricePerKg * 100))}/kg</small>
              </span>
              <span className="tuna-entry-input">
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0"
                  value={draft[line.productId] ?? ''}
                  onChange={(event) => update(line.productId, event.target.value.trim())}
                  disabled={isSaving}
                  aria-label={`${line.name} kilos`}
                />
                <em>kg</em>
              </span>
              <small className="tuna-entry-amount">{kg ? formatPesoCents(Math.round(kg * line.pricePerKg * 100)) : '—'}</small>
            </label>
          )
        })}
      </div>

      <div className="tuna-entry-foot">
        <div className="tuna-entry-total">
          <span>Day total</span>
          <strong>{formatKg(totals.kg)}</strong>
          <small>{formatPesoCents(totals.cents)}</small>
        </div>
        {message && <p className={`tuna-message is-${message.tone}`} role="alert">{message.text}</p>}
        <div className="tuna-entry-actions">
          <button type="button" className="tuna-button ghost" onClick={reset} disabled={!isDirty || isSaving}>
            <Undo2 size={15} aria-hidden="true" /> Undo changes
          </button>
          <button type="submit" className="tuna-button primary" disabled={!isDirty || isSaving}>
            <Save size={15} aria-hidden="true" /> {isSaving ? 'Saving…' : 'Save this day'}
          </button>
        </div>
      </div>
    </form>
  )
}

export default function BranchTunaConsumption({ branchAdmin, branchName, readOnly = false }) {
  const sessionToken = branchAdmin?.session_token
  const [today] = useState(manilaToday)
  const currentMonth = today.slice(0, 7)
  const [selectedDate, setSelectedDate] = useState(today)
  const [reloadCount, setReloadCount] = useState(0)
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [result, setResult] = useState({ key: '', products: [], rows: [], error: '' })

  const monthKey = selectedDate.slice(0, 7)
  const year = Number(monthKey.slice(0, 4))
  const requestKey = `${year}:${reloadCount}`
  const isLoading = result.key !== requestKey

  useEffect(() => {
    let cancelled = false
    Promise.all([listBranchAdminTunaProducts(sessionToken), listBranchAdminTunaConsumption(sessionToken, year)]).then(([products, rows]) => {
      if (cancelled) return
      setResult({
        key: requestKey,
        products: products.data ?? [],
        rows: rows.data ?? [],
        error: products.error?.message || rows.error?.message || ''
      })
    })
    return () => { cancelled = true }
  }, [requestKey, sessionToken, year])

  const weeks = useMemo(() => tunaWeeks(monthKey), [monthKey])
  const started = useMemo(() => startedWeeks(monthKey, today), [monthKey, today])
  const activeWeek = weeks.find((week) => week.no === weekOfDate(selectedDate)) ?? null
  const monthRows = useMemo(() => result.rows.filter((row) => String(row.consumption_date).slice(0, 7) === monthKey), [monthKey, result.rows])
  const perDay = useMemo(() => dailyTotals(monthRows), [monthRows])
  const matrix = useMemo(() => consumptionMatrix(result.rows, result.products, monthKey), [result.rows, result.products, monthKey])
  const weekMatrix = useMemo(() => daysMatrix(monthRows, result.products, weekDates(activeWeek)), [activeWeek, monthRows, result.products])
  const dayRows = useMemo(() => monthRows.filter((row) => String(row.consumption_date).slice(0, 10) === selectedDate), [monthRows, selectedDate])

  const daysSoFar = monthKey === currentMonth ? Number(today.slice(8, 10)) : daysInMonth(monthKey)
  const loggedDays = Object.keys(perDay).length
  const topProduct = [...matrix.items].sort((a, b) => b.totalKg - a.totalKg)[0]

  const confirmLeave = () => !isDirty || window.confirm('You have unsaved kilos for this day. Leave without saving?')

  const selectDate = (date) => {
    if (!date || date > today || date === selectedDate || !confirmLeave()) return
    setSelectedDate(date)
    setIsDirty(false)
    setNotice('')
  }

  const changeMonth = (key) => {
    if (!key || key > currentMonth) return
    selectDate(key === currentMonth ? today : `${key}-${String(daysInMonth(key)).padStart(2, '0')}`)
  }

  const selectWeek = (no) => {
    const week = weeks.find((item) => item.no === no)
    if (!week || week.startDate > today) return
    selectDate(week.endDate < today ? week.endDate : today)
  }

  const saveDay = async (items) => {
    setIsSaving(true)
    const { error } = await saveBranchAdminTunaConsumptionDay(sessionToken, selectedDate, items)
    setIsSaving(false)
    if (error) return error.message || 'Unable to save this day.'
    setIsDirty(false)
    setNotice(`${longDay(selectedDate)} saved. TAFI and the Accountant can now see it.`)
    setReloadCount((count) => count + 1)
    return null
  }

  return (
    <section className="tuna-page finance-skin">
      <FinanceBranchHero
        eyebrow={branchName}
        title="Tuna Stock Consumption"
        description={readOnly
          ? 'Kilos of each tuna product the branch used every day, with weekly and monthly totals.'
          : 'Record the kilos of each tuna product used every day. Weekly and monthly totals add up the days.'}
        icon={Fish}
        tone="tuna"
        actions={(
          <div className="tuna-month-nav">
            <button type="button" onClick={() => changeMonth(shiftMonth(monthKey, -1))} aria-label="Previous month"><ChevronLeft size={16} /></button>
            <input type="date" value={selectedDate} max={today} onChange={(event) => selectDate(event.target.value)} aria-label="Date" />
            <button type="button" onClick={() => changeMonth(shiftMonth(monthKey, 1))} disabled={monthKey >= currentMonth} aria-label="Next month"><ChevronRight size={16} /></button>
            <button type="button" onClick={() => setReloadCount((count) => count + 1)} disabled={isLoading} aria-label="Refresh"><RefreshCw size={15} className={isLoading ? 'spin' : ''} /></button>
          </div>
        )}
      >
        <div className={`finance-snapshot${isLoading ? ' is-loading' : ''}`}>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><Scale size={14} aria-hidden="true" />Used in {monthLabel(monthKey, 'short')}</span>
            <strong>{formatKg(matrix.totalKg)}</strong>
            <small>{matrix.items.filter((item) => item.totalKg).length} products</small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><Wallet size={14} aria-hidden="true" />Value at TAFI price</span>
            <strong>{formatPesoCents(matrix.totalCents)}</strong>
            <small>kilos × price per kg</small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><CalendarDays size={14} aria-hidden="true" />Days recorded</span>
            <strong>{loggedDays} of {daysSoFar}</strong>
            <small className={loggedDays < daysSoFar ? 'is-short' : ''}>
              {loggedDays < daysSoFar ? `${daysSoFar - loggedDays} day${daysSoFar - loggedDays === 1 ? '' : 's'} without entries` : 'Every day is recorded'}
            </small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><Trophy size={14} aria-hidden="true" />Most used</span>
            <strong>{topProduct?.totalKg ? topProduct.name : '—'}</strong>
            <small>{topProduct?.totalKg ? formatKg(topProduct.totalKg) : 'No entries yet'}</small>
          </div>
        </div>
      </FinanceBranchHero>

      {result.error && <p className="tuna-message is-error" role="alert">{result.error}</p>}
      {notice && <p className="tuna-message is-success" role="status">{notice}</p>}

      <div className="tuna-card">
        <div className="tuna-week-tabs" role="tablist" aria-label="Week">
          {weeks.map((week) => {
            const isStarted = started.some((item) => item.no === week.no)
            const total = matrix.weekTotals[week.no]
            return (
              <button
                key={week.no}
                type="button"
                role="tab"
                aria-selected={week.no === activeWeek?.no}
                className={`tuna-week-tab${week.no === activeWeek?.no ? ' active' : ''}${total.lines ? ' is-done' : isStarted ? ' is-missing' : ''}`}
                onClick={() => selectWeek(week.no)}
                disabled={!isStarted}
                title={isStarted ? '' : 'This week has not started yet'}
              >
                <strong>{week.label}</strong>
                <span>{week.range}</span>
                <em>{total.lines ? `${kgFormatter.format(total.kg)} kg` : isStarted ? 'No entries' : 'Upcoming'}</em>
              </button>
            )
          })}
        </div>

        <div className="tuna-day-strip" role="tablist" aria-label="Day">
          {weekDates(activeWeek).map((date) => {
            const upcoming = date > today
            const total = perDay[date]
            return (
              <button
                key={date}
                type="button"
                role="tab"
                aria-selected={date === selectedDate}
                className={`tuna-day-chip${date === selectedDate ? ' active' : ''}${total ? ' is-done' : upcoming ? '' : ' is-missing'}`}
                onClick={() => selectDate(date)}
                disabled={upcoming}
              >
                <strong>{shortDay(date)}</strong>
                <em>{total ? `${kgFormatter.format(total.kg)} kg` : upcoming ? '—' : 'Missing'}</em>
              </button>
            )
          })}
        </div>

        {readOnly ? null : isLoading && result.key === '' ? <p className="tuna-empty">Loading…</p> : (
          <DayEntry
            key={`${selectedDate}-${result.key}`}
            date={selectedDate}
            products={result.products}
            dayRows={dayRows}
            isSaving={isSaving}
            onSave={saveDay}
            onDirtyChange={setIsDirty}
          />
        )}
      </div>

      {activeWeek && (
        <div data-part="branch-tuna#week" className="tuna-card">
          <div className="tuna-card-head">
            <div>
              <h3>{activeWeek.label} · {activeWeek.range}</h3>
              <p>Daily kilos per product and the total consumption for the week. Select a day to edit it.</p>
            </div>
          </div>
          <DailyConsumptionTable matrix={weekMatrix} today={today} activeDate={selectedDate} onSelectDate={selectDate} weekLabel="Week" />
        </div>
      )}

      <div data-part="branch-tuna#month" className="tuna-card">
        <div className="tuna-card-head">
          <div>
            <h3>{monthLabel(monthKey)} summary</h3>
            <p>Weekly totals per product for the month. Select a week to open it.</p>
          </div>
        </div>
        <ConsumptionMatrixTable
          matrix={matrix}
          startedWeekNos={started.map((week) => week.no)}
          activeWeekNo={activeWeek?.no}
          onSelectWeek={selectWeek}
        />
      </div>
    </section>
  )
}
