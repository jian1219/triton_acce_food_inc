import { useShownTab } from '../../lib/hiddenSections'
import { useEffect, useMemo, useState } from 'react'
import { Building2, CalendarDays, ChevronLeft, ChevronRight, Download, Fish, ListChecks, Plus, RefreshCw, Save, Scale, Tags, Wallet } from 'lucide-react'
import { FinanceBranchHero } from '../../components/financeWorkspace'
import { ConsumptionMatrixTable, DailyConsumptionTable } from '../../components/tunaConsumption'
import { daysInMonth, formatPesoCents, manilaToday, monthLabel, shiftMonth } from '../../lib/branchFinance'
import { withoutHeadOffice } from '../../lib/branches'
import { listFinanceTunaConsumption, listFinanceTunaProducts, listTafiAdminBranches, saveFinanceTunaProduct } from '../../lib/supabase'
import { consumptionMatrix, dailyTotals, daysMatrix, formatKg, kgFormatter, lineCents, startedWeeks, weekDates } from '../../lib/tunaRoyalty'
import { useViewOnly } from '../../lib/viewOnly'

const kg = (value) => (value ? kgFormatter.format(value) : '—')
const PRICE_PATTERN = /^\d{0,7}(\.\d{0,2})?$/

function PriceList({ sessionToken, products, onSaved }) {
  const viewOnly = useViewOnly()
  const [drafts, setDrafts] = useState({})
  const [newProduct, setNewProduct] = useState({ name: '', price: '' })
  const [savingId, setSavingId] = useState('')
  const [message, setMessage] = useState(null)

  const valueOf = (product, field) => drafts[product.id]?.[field] ?? (field === 'price' ? String(Number(product.price_per_kg)) : product[field])
  const setField = (product, field, value) => {
    if (field === 'price' && !PRICE_PATTERN.test(value)) return
    setDrafts((current) => ({ ...current, [product.id]: { ...current[product.id], [field]: value } }))
    setMessage(null)
  }
  const isChanged = (product) => {
    const draft = drafts[product.id]
    if (!draft) return false
    return (draft.price !== undefined && Number(draft.price) !== Number(product.price_per_kg))
      || (draft.name !== undefined && draft.name.trim() !== product.name)
      || (draft.is_active !== undefined && draft.is_active !== product.is_active)
  }

  const save = async (product) => {
    setSavingId(product?.id ?? 'new')
    const payload = product
      ? { id: product.id, name: valueOf(product, 'name'), price_per_kg: Number(valueOf(product, 'price')) || 0, sort_order: product.sort_order, is_active: valueOf(product, 'is_active') }
      : { name: newProduct.name, price_per_kg: Number(newProduct.price) || 0, is_active: true }
    const { error } = await saveFinanceTunaProduct(sessionToken, payload)
    setSavingId('')
    if (error) {
      setMessage({ tone: 'error', text: error.message })
      return
    }
    if (product) setDrafts(({ [product.id]: _removed, ...rest }) => rest)
    else setNewProduct({ name: '', price: '' })
    setMessage({ tone: 'success', text: `${payload.name.trim()} saved. New prices apply to weeks the branches save from now on.` })
    onSaved()
  }

  return (
    <div className="tuna-card">
      <div className="tuna-card-head">
        <div>
          <h3><Tags size={17} aria-hidden="true" /> Tuna price list</h3>
          <p>Price per kg used to value the branches’ consumption. Weeks already saved keep the price they were saved with.</p>
        </div>
      </div>
      {message && <p className={`tuna-message is-${message.tone}`} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}
      <div className="tuna-table-wrap">
        <table className="tuna-table tuna-price-table">
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col" className="num">Price / kg (₱)</th>
              <th scope="col">Shown to branches</th>
              <th scope="col" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {products.map((product) => (
              <tr key={product.id} className={valueOf(product, 'is_active') ? '' : 'is-zero'}>
                <td><input type="text" value={valueOf(product, 'name')} onChange={(event) => setField(product, 'name', event.target.value)} aria-label="Product name" readOnly={viewOnly} /></td>
                <td className="num"><input type="text" inputMode="decimal" className="num" value={valueOf(product, 'price')} readOnly={viewOnly} onChange={(event) => setField(product, 'price', event.target.value.trim())} aria-label={`${product.name} price per kg`} /></td>
                <td>
                  <label className="tuna-toggle">
                    <input type="checkbox" checked={Boolean(valueOf(product, 'is_active'))} disabled={viewOnly} onChange={(event) => setField(product, 'is_active', event.target.checked)} />
                    <span>{valueOf(product, 'is_active') ? 'Active' : 'Hidden'}</span>
                  </label>
                </td>
                <td className="num">
                  <button data-write type="button" className="tuna-button small primary" onClick={() => save(product)} disabled={!isChanged(product) || Boolean(savingId)}>
                    <Save size={14} aria-hidden="true" /> {savingId === product.id ? 'Saving…' : 'Save'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot data-write>
            <tr>
              <td><input type="text" placeholder="New product name" value={newProduct.name} onChange={(event) => setNewProduct((current) => ({ ...current, name: event.target.value }))} aria-label="New product name" /></td>
              <td className="num"><input type="text" inputMode="decimal" className="num" placeholder="0.00" value={newProduct.price} onChange={(event) => PRICE_PATTERN.test(event.target.value.trim()) && setNewProduct((current) => ({ ...current, price: event.target.value.trim() }))} aria-label="New product price per kg" /></td>
              <td />
              <td className="num">
                <button type="button" className="tuna-button small" onClick={() => save(null)} disabled={!newProduct.name.trim() || Boolean(savingId)}>
                  <Plus size={14} aria-hidden="true" /> {savingId === 'new' ? 'Adding…' : 'Add'}
                </button>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}

export default function TafiTunaConsumption({ sessionToken, listBranches = listTafiAdminBranches, roleLabel = 'TAFI Admin' }) {
  const [today] = useState(manilaToday)
  const currentMonth = today.slice(0, 7)
  const [monthKey, setMonthKey] = useState(currentMonth)
  const [branchChoice, setBranchChoice] = useState('')
  const [detailWeekNo, setDetailWeekNo] = useState(null)
  const [view, setView] = useShownTab('tuna', useState('branches'))
  const [reloadCount, setReloadCount] = useState(0)
  const [isExporting, setIsExporting] = useState(false)
  const [result, setResult] = useState({ key: '', branches: [], products: [], rows: [], error: '' })

  const year = Number(monthKey.slice(0, 4))
  const requestKey = `${year}:${reloadCount}`
  const isLoading = result.key !== requestKey

  useEffect(() => {
    let cancelled = false
    Promise.all([listBranches(sessionToken), listFinanceTunaProducts(sessionToken), listFinanceTunaConsumption(sessionToken, year)]).then(([branches, products, rows]) => {
      if (cancelled) return
      setResult({
        key: requestKey,
        branches: withoutHeadOffice(branches.data ?? []),
        products: products.data ?? [],
        rows: withoutHeadOffice(rows.data ?? []),
        error: branches.error?.message || products.error?.message || rows.error?.message || ''
      })
    })
    return () => { cancelled = true }
  }, [listBranches, requestKey, sessionToken, year])

  const started = useMemo(() => startedWeeks(monthKey, today), [monthKey, today])
  const startedNos = started.map((week) => week.no)
  const daysSoFar = monthKey === currentMonth ? Number(today.slice(8, 10)) : daysInMonth(monthKey)
  const branchMatrices = useMemo(() => result.branches.map((branch) => ({
    ...branch,
    matrix: consumptionMatrix(result.rows.filter((row) => row.branch_id === branch.branch_id), result.products, monthKey),
    loggedDays: Object.keys(dailyTotals(result.rows.filter((row) => row.branch_id === branch.branch_id && String(row.consumption_date).slice(0, 7) === monthKey))).length
  })), [monthKey, result.branches, result.products, result.rows])

  const detailWeek = started.find((week) => week.no === detailWeekNo) ?? started[started.length - 1] ?? null
  const selectedBranch = branchMatrices.find((branch) => branch.branch_id === branchChoice) ?? branchMatrices[0] ?? null
  const monthRows = result.rows.filter((row) => String(row.consumption_month).slice(0, 7) === monthKey)
  const totalKg = monthRows.reduce((sum, row) => sum + (Number(row.quantity_kg) || 0), 0)
  const totalCents = monthRows.reduce((sum, row) => sum + lineCents(row), 0)
  const completeBranches = branchMatrices.filter((branch) => startedNos.every((no) => branch.matrix.recordedWeeks.includes(no)))

  const productTotals = useMemo(() => {
    const map = new Map()
    monthRows.forEach((row) => {
      const entry = map.get(row.product_id) ?? { name: row.product_name, sortOrder: row.sort_order ?? 0, byBranch: {}, kg: 0, cents: 0 }
      const value = Number(row.quantity_kg) || 0
      entry.byBranch[row.branch_id] = (entry.byBranch[row.branch_id] ?? 0) + value
      entry.kg += value
      entry.cents += lineCents(row)
      map.set(row.product_id, entry)
    })
    return [...map.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  }, [monthRows])

  const yearTotals = useMemo(() => Array.from({ length: 12 }, (_, index) => {
    const key = `${year}-${String(index + 1).padStart(2, '0')}`
    const rows = result.rows.filter((row) => String(row.consumption_month).slice(0, 7) === key)
    const byBranch = {}
    rows.forEach((row) => {
      const entry = byBranch[row.branch_id] ?? { kg: 0, cents: 0 }
      entry.kg += Number(row.quantity_kg) || 0
      entry.cents += lineCents(row)
      byBranch[row.branch_id] = entry
    })
    return { key, byBranch, kg: rows.reduce((s, r) => s + (Number(r.quantity_kg) || 0), 0), cents: rows.reduce((s, r) => s + lineCents(r), 0) }
  }).filter((month) => month.key <= currentMonth), [currentMonth, result.rows, year])

  const changeMonth = (key) => {
    if (!key || key > currentMonth) return
    setMonthKey(key)
    setDetailWeekNo(null)
  }

  const exportExcel = async () => {
    setIsExporting(true)
    try {
      const { downloadTunaConsumption } = await import('../../lib/tunaRoyaltyXlsx')
      await downloadTunaConsumption({
        monthKey,
        branches: branchMatrices.map((branch) => ({ ...branch, rows: monthRows.filter((row) => row.branch_id === branch.branch_id) })),
        productTotals,
        totalKg,
        totalCents
      })
    } finally {
      setIsExporting(false)
    }
  }

  const views = [
    { id: 'branches', label: 'All branches', icon: Building2 },
    { id: 'detail', label: 'Branch detail', icon: ListChecks },
    { id: 'year', label: `${year} overview`, icon: CalendarDays },
    { id: 'prices', label: 'Price list', icon: Tags }
  ]

  return (
    <section className="tuna-page finance-skin">
      <FinanceBranchHero
        eyebrow={`${roleLabel} · Branch consumption`}
        title="Tuna Stock Consumption"
        description="Daily kilos used by each branch, entered by the Branch Admins. Weekly and monthly figures are totals of the days."
        icon={Fish}
        tone="tuna"
        actions={(
          <div className="tuna-month-nav">
            <button type="button" onClick={() => changeMonth(shiftMonth(monthKey, -1))} aria-label="Previous month"><ChevronLeft size={16} /></button>
            <input type="month" value={monthKey} max={currentMonth} onChange={(event) => changeMonth(event.target.value)} aria-label="Month" />
            <button type="button" onClick={() => changeMonth(shiftMonth(monthKey, 1))} disabled={monthKey >= currentMonth} aria-label="Next month"><ChevronRight size={16} /></button>
            <button type="button" onClick={() => setReloadCount((count) => count + 1)} disabled={isLoading} aria-label="Refresh"><RefreshCw size={15} className={isLoading ? 'spin' : ''} /></button>
            <button type="button" className="tuna-hero-button" onClick={exportExcel} disabled={isLoading || isExporting}><Download size={15} aria-hidden="true" /> {isExporting ? 'Preparing…' : 'Excel'}</button>
          </div>
        )}
      >
        <div className={`finance-snapshot${isLoading ? ' is-loading' : ''}`}>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><Scale size={14} aria-hidden="true" />All branches · {monthLabel(monthKey, 'short')}</span>
            <strong>{formatKg(totalKg)}</strong>
            <small>{productTotals.length} products used</small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><Wallet size={14} aria-hidden="true" />Value at TAFI price</span>
            <strong>{formatPesoCents(totalCents)}</strong>
            <small>kilos × price per kg</small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><ListChecks size={14} aria-hidden="true" />Branches up to date</span>
            <strong>{completeBranches.length} of {branchMatrices.length}</strong>
            <small className={completeBranches.length < branchMatrices.length ? 'is-short' : ''}>
              {started.length ? `${started.length} week${started.length === 1 ? '' : 's'} started this month` : 'No week started yet'}
            </small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><Fish size={14} aria-hidden="true" />Most used</span>
            <strong>{productTotals.length ? [...productTotals].sort((a, b) => b.kg - a.kg)[0].name : '—'}</strong>
            <small>{productTotals.length ? formatKg([...productTotals].sort((a, b) => b.kg - a.kg)[0].kg) : 'No entries yet'}</small>
          </div>
        </div>
      </FinanceBranchHero>

      {result.error && <p className="tuna-message is-error" role="alert">{result.error}</p>}

      <div className="tuna-view-tabs" role="tablist">
        {views.map(({ id, label, icon: Icon }) => (
          <button data-part={`tuna#${id}`} key={id} type="button" role="tab" aria-selected={view === id} className={view === id ? 'active' : ''} onClick={() => setView(id)}>
            <Icon size={15} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      {view === 'branches' && (
        <>
          <div className="tuna-card">
            <div className="tuna-card-head">
              <div>
                <h3>Branches · {monthLabel(monthKey)}</h3>
                <p>Weekly totals of the daily entries. “Days logged” shows how many days of the month each branch has entered.</p>
              </div>
            </div>
            {branchMatrices.length === 0 ? <p className="tuna-empty">{isLoading ? 'Loading…' : 'No branches found.'}</p> : (
              <div className="tuna-table-wrap">
                <table className="tuna-table">
                  <thead>
                    <tr>
                      <th scope="col">Branch</th>
                      {(branchMatrices[0]?.matrix.weeks ?? []).map((week) => (
                        <th key={week.no} scope="col" className="num tuna-week-head"><span>{week.label}<small>{week.range}</small></span></th>
                      ))}
                      <th scope="col" className="num">Days logged</th>
                      <th scope="col" className="num">Total kg</th>
                      <th scope="col" className="num">Value</th>
                      <th scope="col" aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody>
                    {branchMatrices.map((branch) => (
                      <tr key={branch.branch_id}>
                        <th scope="row">{branch.branch_name}</th>
                        {branch.matrix.weeks.map((week) => (
                          <td key={week.no} className="num">
                            {branch.matrix.weekTotals[week.no].lines
                              ? kg(branch.matrix.weekTotals[week.no].kg)
                              : startedNos.includes(week.no) ? <span className="tuna-missing-tag">Missing</span> : <span className="muted">—</span>}
                          </td>
                        ))}
                        <td className="num">{branch.loggedDays < daysSoFar ? <span className="tuna-missing-tag">{branch.loggedDays} of {daysSoFar}</span> : `${branch.loggedDays} of ${daysSoFar}`}</td>
                        <td className="num strong">{kg(branch.matrix.totalKg)}</td>
                        <td className="num strong">{formatPesoCents(branch.matrix.totalCents)}</td>
                        <td className="num">
                          <button type="button" className="tuna-button small ghost" onClick={() => { setBranchChoice(branch.branch_id); setView('detail') }}>Details</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">All branches</th>
                      {(branchMatrices[0]?.matrix.weeks ?? []).map((week) => (
                        <td key={week.no} className="num">{kg(branchMatrices.reduce((sum, branch) => sum + branch.matrix.weekTotals[week.no].kg, 0))}</td>
                      ))}
                      <td />
                      <td className="num">{kg(totalKg)}</td>
                      <td className="num">{formatPesoCents(totalCents)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          <div className="tuna-card">
            <div className="tuna-card-head">
              <div>
                <h3>Products across branches</h3>
                <p>Total kilos of each product used in {monthLabel(monthKey)}.</p>
              </div>
            </div>
            {productTotals.length === 0 ? <p className="tuna-empty">No consumption recorded for this month yet.</p> : (
              <div className="tuna-table-wrap">
                <table className="tuna-table">
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      {branchMatrices.map((branch) => <th key={branch.branch_id} scope="col" className="num">{branch.branch_name}</th>)}
                      <th scope="col" className="num">Total kg</th>
                      <th scope="col" className="num">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productTotals.map((product) => (
                      <tr key={product.name}>
                        <th scope="row">{product.name}</th>
                        {branchMatrices.map((branch) => <td key={branch.branch_id} className="num">{kg(product.byBranch[branch.branch_id])}</td>)}
                        <td className="num strong">{kg(product.kg)}</td>
                        <td className="num strong">{formatPesoCents(product.cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {view === 'detail' && (
        <div className="tuna-card">
          <div className="tuna-card-head">
            <div>
              <h3>{selectedBranch?.branch_name ?? 'Branch'} · {monthLabel(monthKey)}</h3>
              <p>Weekly consumption per product, as entered by the branch.</p>
            </div>
            <div className="tuna-chip-row" role="radiogroup" aria-label="Branch">
              {branchMatrices.map((branch) => (
                <button
                  key={branch.branch_id}
                  type="button"
                  role="radio"
                  aria-checked={branch.branch_id === selectedBranch?.branch_id}
                  className={`tuna-chip${branch.branch_id === selectedBranch?.branch_id ? ' active' : ''}`}
                  onClick={() => setBranchChoice(branch.branch_id)}
                >
                  {branch.branch_name}
                </button>
              ))}
            </div>
          </div>
          {selectedBranch ? (
            <>
              <ConsumptionMatrixTable matrix={selectedBranch.matrix} startedWeekNos={startedNos} activeWeekNo={detailWeek?.no} onSelectWeek={setDetailWeekNo} />
              {detailWeek && (
                <>
                  <div className="tuna-card-head">
                    <div>
                      <h3>{detailWeek.label} · {detailWeek.range} · daily</h3>
                      <p>Kilos entered each day. The week total is the sum of the days.</p>
                    </div>
                  </div>
                  <DailyConsumptionTable
                    matrix={daysMatrix(result.rows.filter((row) => row.branch_id === selectedBranch.branch_id), result.products, weekDates(detailWeek))}
                    today={today}
                    weekLabel="Week"
                  />
                </>
              )}
            </>
          ) : <p className="tuna-empty">No branches found.</p>}
        </div>
      )}

      {view === 'year' && (
        <div className="tuna-card">
          <div className="tuna-card-head">
            <div>
              <h3>{year} consumption by month</h3>
              <p>Kilos and value per branch for each month of the year.</p>
            </div>
          </div>
          <div className="tuna-table-wrap">
            <table className="tuna-table">
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  {branchMatrices.map((branch) => <th key={branch.branch_id} scope="col" className="num">{branch.branch_name}</th>)}
                  <th scope="col" className="num">All branches</th>
                </tr>
              </thead>
              <tbody>
                {yearTotals.map((month) => (
                  <tr key={month.key} className={month.key === monthKey ? 'is-current' : ''}>
                    <th scope="row"><button type="button" className="tuna-link" onClick={() => { setMonthKey(month.key); setView('branches') }}>{monthLabel(month.key)}</button></th>
                    {branchMatrices.map((branch) => {
                      const value = month.byBranch[branch.branch_id]
                      return <td key={branch.branch_id} className="num">{value ? <>{kg(value.kg)} kg<small>{formatPesoCents(value.cents)}</small></> : <span className="muted">—</span>}</td>
                    })}
                    <td className="num strong">{month.kg ? <>{kg(month.kg)} kg<small>{formatPesoCents(month.cents)}</small></> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === 'prices' && (
        <PriceList sessionToken={sessionToken} products={result.products} onSaved={() => setReloadCount((count) => count + 1)} />
      )}
    </section>
  )
}
