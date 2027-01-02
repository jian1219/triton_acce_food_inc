import { useEffect, useMemo, useState } from 'react'
import { Banknote, CalendarClock, ChevronLeft, ChevronRight, Download, FilePlus2, Landmark, Paperclip, Pencil, Percent, RefreshCw, Save, Trash2, X } from 'lucide-react'
import { FinanceBranchHero } from '../../components/financeWorkspace'
import { formatPesoCents, manilaToday, monthLabel } from '../../lib/branchFinance'
import { withoutHeadOffice } from '../../lib/branches'
import { countFinanceRoyaltyFeeReceipts, deleteFinanceRoyaltyFeeBilling, listFinanceRoyaltyFeeBillings, saveFinanceRoyaltyFeeBilling } from '../../lib/supabase'
import RoyaltyBillingDetails, { PendingRoyaltyReceipts, RoyaltyReceipts } from './RoyaltyBillingDetails'
import { uploadRoyaltyReceiptFiles } from '../../lib/royaltyReceipts'
import { PAYMENT_STATUSES, ROYALTY_RATES, rateLabel, royaltyBreakdown, sumBreakdowns } from '../../lib/tunaRoyalty'
import { useViewOnly } from '../../lib/viewOnly'

const AMOUNT_PATTERN = /^\d{0,12}(\.\d{0,2})?$/
const ALL = 'all'
const statusLabel = (value) => PAYMENT_STATUSES.find((status) => status.value === value)?.label ?? 'Pending'

function StatusPill({ value }) {
  return <span className={`royalty-status is-${value || 'pending'}`}>{statusLabel(value)}</span>
}

function BreakdownLine({ label, hint, value, tone = '', sign = '' }) {
  return (
    <div className={`royalty-line ${tone}`}>
      <span>{label}{hint && <small>{hint}</small>}</span>
      <strong>{sign}{formatPesoCents(value)}</strong>
    </div>
  )
}

function RoyaltyBreakdown({ breakdown, rate }) {
  return (
    <div className="royalty-breakdown">
      <BreakdownLine label="Subtotal" value={breakdown.subtotal} />
      <BreakdownLine label={`Royalty fee (${rateLabel(rate)})`} hint="Subtotal × rate" value={breakdown.royaltyFee} tone="is-strong" />
      <div className="royalty-split">
        <div>
          <span>20% Check</span>
          <strong>{formatPesoCents(breakdown.check20)}</strong>
        </div>
        <div>
          <span>80% Cash</span>
          <strong>{formatPesoCents(breakdown.cash80)}</strong>
        </div>
      </div>
      <p className="royalty-section-label">VAT computation of the 20% check</p>
      <BreakdownLine label="Royalty fee (20%)" value={breakdown.check20} />
      <BreakdownLine label="Less VAT" hint="20% × 12 ÷ 112" value={breakdown.vat} sign="− " tone="is-minus" />
      <BreakdownLine label="Net of VAT" value={breakdown.netOfVat} />
      <BreakdownLine label="Less 20% EWT" hint="BIR remittance" value={breakdown.ewt} sign="− " tone="is-minus" />
      <BreakdownLine label="Amount due" value={breakdown.amountDue} />
      <BreakdownLine label="Add VAT" value={breakdown.vat} sign="+ " />
      <BreakdownLine label="Total amount due" hint="Check issuance" value={breakdown.totalAmountDue} tone="is-strong" />
      <div className="royalty-grand">
        <span>Grand total<small>Total amount due + 80% cash</small></span>
        <strong>{formatPesoCents(breakdown.grandTotal)}</strong>
      </div>
    </div>
  )
}

function BillingEditor({ row, defaultRate, isSaving, saveProgress, error, sessionToken, onClose, onSave, onDelete, onReceiptsChanged }) {
  const [pendingReceipts, setPendingReceipts] = useState([])
  const [receiptsBusy, setReceiptsBusy] = useState(false)
  const isBusy = isSaving || receiptsBusy
  const [form, setForm] = useState(() => ({
    subtotal: row.billing_id ? String(Number(row.subtotal)) : '',
    royalty_rate: row.billing_id ? Number(row.royalty_rate) : defaultRate,
    check_no: row.check_no ?? '',
    check_ref_no: row.check_ref_no ?? '',
    check_status: row.check_status ?? 'pending',
    check_remarks: row.check_remarks ?? '',
    cash_check_no: row.cash_check_no ?? '',
    cash_ref_no: row.cash_ref_no ?? '',
    cash_status: row.cash_status ?? 'pending',
    cash_remarks: row.cash_remarks ?? '',
    notes: row.notes ?? ''
  }))
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }))
  const breakdown = royaltyBreakdown(form.subtotal, form.royalty_rate)
  const netSales = Number(row.crj_net_sales) || 0
  const grossSales = Number(row.crj_gross_sales) || 0
  const monthKey = String(row.billing_month).slice(0, 7)

  const submit = (event) => {
    event.preventDefault()
    if (form.subtotal === '' || !AMOUNT_PATTERN.test(form.subtotal)) return
    onSave({ ...form, subtotal: Number(form.subtotal), branch_id: row.branch_id, month_key: monthKey }, pendingReceipts)
  }

  return (
    <div className="royalty-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !isBusy && onClose()}>
      <form className="royalty-modal fm-theme" role="dialog" aria-modal="true" aria-labelledby="royalty-modal-title" onSubmit={submit}>
        <header className="royalty-modal-head">
          <div>
            <p>{row.billing_id ? 'Edit billing' : 'New billing'}</p>
            <h3 id="royalty-modal-title">{monthLabel(monthKey)} · {row.branch_name}</h3>
          </div>
          <button type="button" className="royalty-icon-button" onClick={onClose} disabled={isBusy} aria-label="Close"><X size={18} /></button>
        </header>

        <div className="royalty-modal-body">
          <div className="royalty-modal-inputs">
            <label className="royalty-field">
              <span>Subtotal (₱)</span>
              <input
                type="text"
                inputMode="decimal"
                className="royalty-subtotal-input"
                placeholder="0.00"
                value={form.subtotal}
                onChange={(event) => AMOUNT_PATTERN.test(event.target.value.trim().replace(/,/g, '')) && setForm((current) => ({ ...current, subtotal: event.target.value.trim().replace(/,/g, '') }))}
                required
                autoFocus
              />
            </label>
            {(netSales > 0 || grossSales > 0) && (
              <div className="royalty-quickfill">
                <span>From this month’s CRJ:</span>
                {netSales > 0 && <button type="button" onClick={() => setForm((current) => ({ ...current, subtotal: String(netSales) }))}>Net sales {formatPesoCents(Math.round(netSales * 100))}</button>}
                {grossSales > 0 && <button type="button" onClick={() => setForm((current) => ({ ...current, subtotal: String(grossSales) }))}>Gross sales {formatPesoCents(Math.round(grossSales * 100))}</button>}
              </div>
            )}

            <div className="royalty-field">
              <span>Royalty rate</span>
              <div className="royalty-rate-toggle" role="radiogroup" aria-label="Royalty rate">
                {ROYALTY_RATES.map((rate) => (
                  <button
                    key={rate.value}
                    type="button"
                    role="radio"
                    aria-checked={form.royalty_rate === rate.value}
                    className={form.royalty_rate === rate.value ? 'active' : ''}
                    onClick={() => setForm((current) => ({ ...current, royalty_rate: rate.value }))}
                  >
                    {rate.label}
                  </button>
                ))}
              </div>
            </div>

            <fieldset className="royalty-payment">
              <legend>20% Check · {formatPesoCents(breakdown.totalAmountDue)}</legend>
              <label className="royalty-field"><span>Check no.</span><input type="text" value={form.check_no} onChange={set('check_no')} maxLength={80} /></label>
              <label className="royalty-field"><span>Ref no.</span><input type="text" value={form.check_ref_no} onChange={set('check_ref_no')} maxLength={80} /></label>
              <label className="royalty-field"><span>Status</span>
                <select value={form.check_status} onChange={set('check_status')}>
                  {PAYMENT_STATUSES.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                </select>
              </label>
              <label className="royalty-field"><span>Remarks</span><input type="text" value={form.check_remarks} onChange={set('check_remarks')} maxLength={300} placeholder="e.g. PAID" /></label>
            </fieldset>

            <fieldset className="royalty-payment">
              <legend>80% Cash · {formatPesoCents(breakdown.cash80)}</legend>
              <label className="royalty-field"><span>Check no.</span><input type="text" value={form.cash_check_no} onChange={set('cash_check_no')} maxLength={80} /></label>
              <label className="royalty-field"><span>Ref no.</span><input type="text" value={form.cash_ref_no} onChange={set('cash_ref_no')} maxLength={80} /></label>
              <label className="royalty-field"><span>Status</span>
                <select value={form.cash_status} onChange={set('cash_status')}>
                  {PAYMENT_STATUSES.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                </select>
              </label>
              <label className="royalty-field"><span>Remarks</span><input type="text" value={form.cash_remarks} onChange={set('cash_remarks')} maxLength={300} placeholder="e.g. PAID" /></label>
            </fieldset>

            <label className="royalty-field">
              <span>Notes</span>
              <textarea rows={2} value={form.notes} onChange={set('notes')} maxLength={1000} />
            </label>
          </div>

          <RoyaltyBreakdown breakdown={breakdown} rate={form.royalty_rate} />
        </div>

        {row.billing_id ? (
          <RoyaltyReceipts
            billingId={row.billing_id}
            sessionToken={sessionToken}
            onReceiptsChanged={onReceiptsChanged}
            onBusyChange={setReceiptsBusy}
          />
        ) : (
          <PendingRoyaltyReceipts items={pendingReceipts} onChange={setPendingReceipts} disabled={isSaving} />
        )}

        {error && <p className="tuna-message is-error" role="alert">{error}</p>}

        <footer className="royalty-modal-foot">
          {row.billing_id && (
            <button type="button" className="tuna-button danger" onClick={onDelete} disabled={isBusy}>
              <Trash2 size={15} aria-hidden="true" /> Delete
            </button>
          )}
          {row.updated_by_role && <small>Last saved by {row.updated_by_role}{row.updated_at ? ` · ${new Date(row.updated_at).toLocaleString('en-PH')}` : ''}</small>}
          <button type="button" className="tuna-button ghost" onClick={onClose} disabled={isBusy}>Cancel</button>
          <button type="submit" className="tuna-button primary" disabled={isBusy || form.subtotal === ''}>
            <Save size={15} aria-hidden="true" /> {isSaving ? (saveProgress || 'Saving…') : 'Save billing'}
          </button>
        </footer>
      </form>
    </div>
  )
}

export default function TafiRoyaltyFeeBilling({ sessionToken, roleLabel = 'TAFI Admin' }) {
  const viewOnly = useViewOnly()
  const [today] = useState(manilaToday)
  const currentMonth = today.slice(0, 7)
  const [year, setYear] = useState(Number(today.slice(0, 4)))
  const [branchFilter, setBranchFilter] = useState(ALL)
  const [monthFilter, setMonthFilter] = useState(ALL)
  const [statusFilter, setStatusFilter] = useState(ALL)
  const [rateFilter, setRateFilter] = useState(ALL)
  const [reloadCount, setReloadCount] = useState(0)
  const [editing, setEditing] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [receiptCounts, setReceiptCounts] = useState({})
  const [editorError, setEditorError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [saveProgress, setSaveProgress] = useState('')
  const [isExporting, setIsExporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [result, setResult] = useState({ key: '', rows: [], error: '' })

  const requestKey = `${year}:${reloadCount}`
  const isLoading = result.key !== requestKey

  useEffect(() => {
    let cancelled = false
    Promise.all([
      listFinanceRoyaltyFeeBillings(sessionToken, year),
      countFinanceRoyaltyFeeReceipts(sessionToken, year)
    ]).then(([{ data, error }, counts]) => {
      if (cancelled) return
      setReceiptCounts(Object.fromEntries((counts.data ?? []).map((item) => [item.billing_id, item.receipt_count])))
      setResult({ key: requestKey, rows: withoutHeadOffice(data ?? []), error: error?.message || counts.error?.message || '' })
    })
    return () => { cancelled = true }
  }, [requestKey, sessionToken, year])

  const rows = useMemo(() => result.rows
    .filter((row) => String(row.billing_month).slice(0, 7) <= currentMonth)
    .map((row) => ({ ...row, monthKey: String(row.billing_month).slice(0, 7), breakdown: row.billing_id ? royaltyBreakdown(row.subtotal, row.royalty_rate) : null })),
  [currentMonth, result.rows])

  const branches = useMemo(() => {
    const seen = new Map()
    rows.forEach((row) => { if (!seen.has(row.branch_id)) seen.set(row.branch_id, { branch_id: row.branch_id, branch_name: row.branch_name }) })
    return [...seen.values()]
  }, [rows])

  const matchesStatus = (row) => {
    if (statusFilter === ALL) return true
    if (statusFilter === 'not-billed') return !row.billing_id
    if (!row.billing_id) return false
    const pending = row.check_status === 'pending' || row.cash_status === 'pending'
    if (statusFilter === 'pending') return pending
    if (statusFilter === 'paid') return !pending
    return row.check_status === statusFilter || row.cash_status === statusFilter
  }
  const visible = rows
    .filter((row) => branchFilter === ALL || row.branch_id === branchFilter)
    .filter((row) => monthFilter === ALL || row.monthKey.slice(5, 7) === monthFilter)
    .filter((row) => rateFilter === ALL || (row.billing_id && Math.abs(Number(row.royalty_rate) - Number(rateFilter)) < 1e-9))
    .filter(matchesStatus)
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey) || a.branch_name.localeCompare(b.branch_name))
  const billed = visible.filter((row) => row.billing_id)
  const totals = sumBreakdowns(billed.map((row) => row.breakdown))
  const toBill = visible.filter((row) => !row.billing_id && row.monthKey < currentMonth)
  const unpaid = billed.filter((row) => row.check_status === 'pending' || row.cash_status === 'pending')

  const defaultRateFor = (row) => {
    const previous = rows
      .filter((item) => item.branch_id === row.branch_id && item.billing_id && item.monthKey < row.monthKey)
      .sort((a, b) => b.monthKey.localeCompare(a.monthKey))[0]
    return previous ? Number(previous.royalty_rate) : ROYALTY_RATES[0].value
  }

  const openEditor = (row) => {
    setEditorError('')
    setNotice('')
    setViewing(null)
    setEditing(row)
  }

  const openRow = (row) => {
    if (!row.billing_id) {
      if (viewOnly) return
      openEditor(row)
      return
    }
    setNotice('')
    setViewing(row)
  }

  const saveBilling = async (billing, pendingReceipts = []) => {
    setIsSaving(true)
    setEditorError('')
    const { data: billingId, error } = await saveFinanceRoyaltyFeeBilling(sessionToken, billing)
    if (error) {
      setIsSaving(false)
      setEditorError(error.message || 'Unable to save the billing.')
      return
    }
    let receiptNote = ''
    if (pendingReceipts.length > 0 && billingId) {
      const { uploaded, failures } = await uploadRoyaltyReceiptFiles(
        sessionToken,
        billingId,
        pendingReceipts.map(({ file, part }) => ({ file, part })),
        setSaveProgress
      )
      if (uploaded > 0) receiptNote += ` ${uploaded} receipt${uploaded === 1 ? '' : 's'} uploaded.`
      if (failures.length > 0) receiptNote += ` Could not upload ${failures.join('; ')} — open the billing to try again.`
    }
    setIsSaving(false)
    setNotice(`${monthLabel(billing.month_key)} royalty fee for ${editing.branch_name} saved.${receiptNote}`)
    setEditing(null)
    setReloadCount((count) => count + 1)
  }

  const deleteBilling = async () => {
    if (!window.confirm(`Delete the ${monthLabel(editing.monthKey)} royalty fee billing of ${editing.branch_name}?`)) return
    setIsSaving(true)
    const { error } = await deleteFinanceRoyaltyFeeBilling(sessionToken, editing.billing_id)
    setIsSaving(false)
    if (error) {
      setEditorError(error.message || 'Unable to delete the billing.')
      return
    }
    setNotice(`${monthLabel(editing.monthKey)} billing for ${editing.branch_name} deleted.`)
    setEditing(null)
    setReloadCount((count) => count + 1)
  }

  const exportExcel = async () => {
    setIsExporting(true)
    try {
      const { downloadRoyaltyFeeBilling } = await import('../../lib/tunaRoyaltyXlsx')
      await downloadRoyaltyFeeBilling({ year, rows: billed })
    } finally {
      setIsExporting(false)
    }
  }

  const heroBranches = [{ branch_id: ALL, branch_name: 'All branches' }, ...branches]
  const firstYear = 2026
  const yearOptions = Array.from({ length: Math.max(1, Number(currentMonth.slice(0, 4)) - firstYear + 1) }, (_, index) => firstYear + index)
  const monthOptions = Array.from({ length: 12 }, (_, index) => {
    const value = String(index + 1).padStart(2, '0')
    return { value, label: new Date(2026, index, 1).toLocaleDateString('en-PH', { month: 'long' }), disabled: `${year}-${value}` > currentMonth }
  })
  const filtersActive = monthFilter !== ALL || statusFilter !== ALL || rateFilter !== ALL || branchFilter !== ALL
  const clearFilters = () => {
    setMonthFilter(ALL)
    setStatusFilter(ALL)
    setRateFilter(ALL)
    setBranchFilter(ALL)
  }
  const periodLabel = monthFilter === ALL ? String(year) : monthLabel(`${year}-${monthFilter}`)

  return (
    <section className="tuna-page royalty-page finance-skin">
      <FinanceBranchHero
        eyebrow={`${roleLabel} · Billing`}
        title="Monthly Royalty Fee Billing"
        description="Enter each branch’s monthly subtotal and choose 3% or 1.5%. The split, VAT and EWT are computed for you."
        icon={Landmark}
        tone="royalty"
        branches={heroBranches}
        selectedBranchId={branchFilter}
        onSelectBranch={setBranchFilter}
        isLoadingBranches={isLoading && result.key === ''}
        actions={(
          <div className="tuna-month-nav">
            <button type="button" onClick={() => setYear((value) => value - 1)} aria-label="Previous year"><ChevronLeft size={16} /></button>
            <span className="tuna-year">{year}</span>
            <button type="button" onClick={() => setYear((value) => value + 1)} disabled={year >= Number(currentMonth.slice(0, 4))} aria-label="Next year"><ChevronRight size={16} /></button>
            <button type="button" onClick={() => setReloadCount((count) => count + 1)} disabled={isLoading} aria-label="Refresh"><RefreshCw size={15} className={isLoading ? 'spin' : ''} /></button>
            <button type="button" className="tuna-hero-button" onClick={exportExcel} disabled={isLoading || isExporting || billed.length === 0}><Download size={15} aria-hidden="true" /> {isExporting ? 'Preparing…' : 'Excel'}</button>
          </div>
        )}
      >
        <div className={`finance-snapshot${isLoading ? ' is-loading' : ''}`}>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><Percent size={14} aria-hidden="true" />Royalty fees · {periodLabel}</span>
            <strong>{formatPesoCents(totals.royaltyFee)}</strong>
            <small>{billed.length} billing{billed.length === 1 ? '' : 's'} · subtotal {formatPesoCents(totals.subtotal)}</small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><Landmark size={14} aria-hidden="true" />20% check due</span>
            <strong>{formatPesoCents(totals.totalAmountDue)}</strong>
            <small>EWT to BIR {formatPesoCents(totals.ewt)}</small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><Banknote size={14} aria-hidden="true" />80% cash</span>
            <strong>{formatPesoCents(totals.cash80)}</strong>
            <small>Grand total {formatPesoCents(totals.grandTotal)}</small>
          </div>
          <div className="finance-snapshot-tile">
            <span className="finance-snapshot-label"><CalendarClock size={14} aria-hidden="true" />To follow up</span>
            <strong>{toBill.length} to bill</strong>
            <small className={unpaid.length ? 'is-short' : ''}>{unpaid.length ? `${unpaid.length} with a pending payment` : 'All billed payments recorded'}</small>
          </div>
        </div>
      </FinanceBranchHero>

      {result.error && <p className="tuna-message is-error" role="alert">{result.error}</p>}
      {notice && <p className="tuna-message is-success" role="status">{notice}</p>}

      <div className="tuna-card">
        <div className="royalty-filters" role="group" aria-label="Filter billings">
          <label className="royalty-filter">
            <span>Year</span>
            <select value={year} onChange={(event) => { setYear(Number(event.target.value)); setMonthFilter(ALL) }}>
              {yearOptions.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="royalty-filter">
            <span>Month</span>
            <select value={monthFilter} onChange={(event) => setMonthFilter(event.target.value)}>
              <option value={ALL}>All months</option>
              {monthOptions.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
            </select>
          </label>
          <label className="royalty-filter">
            <span>Branch</span>
            <select value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}>
              {heroBranches.map((branch) => <option key={branch.branch_id} value={branch.branch_id}>{branch.branch_name}</option>)}
            </select>
          </label>
          <label className="royalty-filter">
            <span>Payment status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value={ALL}>All</option>
              <option value="not-billed">Not billed yet</option>
              <option value="pending">Has a pending payment</option>
              <option value="paid">Fully paid (no pending)</option>
              <option value="deposited">Deposited</option>
              <option value="cleared">Cleared</option>
            </select>
          </label>
          <label className="royalty-filter">
            <span>Rate</span>
            <select value={rateFilter} onChange={(event) => setRateFilter(event.target.value)}>
              <option value={ALL}>All rates</option>
              {ROYALTY_RATES.map((rate) => <option key={rate.value} value={String(rate.value)}>{rate.label}</option>)}
            </select>
          </label>
          <button type="button" className="tuna-button small ghost royalty-filter-clear" onClick={clearFilters} disabled={!filtersActive}>Clear filters</button>
        </div>
        <div className="tuna-card-head">
          <div>
            <h3>{periodLabel} billings</h3>
            <p>{visible.length} row{visible.length === 1 ? '' : 's'} shown · {billed.length} billed. Months without a billing show that month’s CRJ net sales for reference.</p>
          </div>
        </div>
        {visible.length === 0 ? <p className="tuna-empty">{isLoading ? 'Loading…' : 'No billings match these filters.'}</p> : (
          <div className="tuna-table-wrap">
            <table className="tuna-table royalty-table">
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Branch</th>
                  <th scope="col" className="num">Subtotal</th>
                  <th scope="col" className="num">Rate</th>
                  <th scope="col" className="num">Royalty fee</th>
                  <th scope="col" className="num">20% check due</th>
                  <th scope="col" className="num">80% cash</th>
                  <th scope="col" className="num">Grand total</th>
                  <th scope="col">Check</th>
                  <th scope="col">Cash</th>
                  <th scope="col" className="num">Receipts</th>
                  <th scope="col" aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={`${row.branch_id}-${row.monthKey}`}
                    className={`royalty-row-clickable${row.billing_id ? '' : ' is-unbilled'}`}
                    tabIndex={0}
                    onClick={() => openRow(row)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        openRow(row)
                      }
                    }}
                    title={row.billing_id ? 'View billing details and receipts' : viewOnly ? 'Not billed yet' : 'Create this billing'}
                  >
                    <th scope="row">{monthLabel(row.monthKey, 'short')}</th>
                    <td>{row.branch_name}</td>
                    {row.billing_id ? (
                      <>
                        <td className="num">{formatPesoCents(row.breakdown.subtotal)}</td>
                        <td className="num"><span className={`royalty-rate-pill${Number(row.royalty_rate) === 0.03 ? ' is-high' : ''}`}>{rateLabel(row.royalty_rate)}</span></td>
                        <td className="num strong">{formatPesoCents(row.breakdown.royaltyFee)}</td>
                        <td className="num">{formatPesoCents(row.breakdown.totalAmountDue)}</td>
                        <td className="num">{formatPesoCents(row.breakdown.cash80)}</td>
                        <td className="num strong">{formatPesoCents(row.breakdown.grandTotal)}</td>
                        <td><StatusPill value={row.check_status} /></td>
                        <td><StatusPill value={row.cash_status} /></td>
                        <td className="num">
                          {receiptCounts[row.billing_id]
                            ? <span className="royalty-receipt-count"><Paperclip size={13} aria-hidden="true" /> {receiptCounts[row.billing_id]}</span>
                            : <span className="muted">—</span>}
                        </td>
                        <td className="num">
                          <button data-write type="button" className="tuna-button small ghost" onClick={(event) => { event.stopPropagation(); openEditor(row) }}><Pencil size={14} aria-hidden="true" /> Edit</button>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="num muted" colSpan={6}>
                          {row.monthKey === currentMonth ? 'Month in progress' : 'Not billed yet'}
                          {Number(row.crj_net_sales) > 0 && <small> · CRJ net sales {formatPesoCents(Math.round(Number(row.crj_net_sales) * 100))}</small>}
                        </td>
                        <td colSpan={3} />
                        <td className="num">
                          <button data-write type="button" className="tuna-button small primary" onClick={(event) => { event.stopPropagation(); openEditor(row) }}><FilePlus2 size={14} aria-hidden="true" /> Bill</button>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
              {billed.length > 0 && (
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={2}>Total billed</th>
                    <td className="num">{formatPesoCents(totals.subtotal)}</td>
                    <td />
                    <td className="num">{formatPesoCents(totals.royaltyFee)}</td>
                    <td className="num">{formatPesoCents(totals.totalAmountDue)}</td>
                    <td className="num">{formatPesoCents(totals.cash80)}</td>
                    <td className="num">{formatPesoCents(totals.grandTotal)}</td>
                    <td colSpan={4} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>

      {viewing && (
        <RoyaltyBillingDetails
          key={viewing.billing_id}
          row={viewing}
          sessionToken={sessionToken}
          breakdownView={<RoyaltyBreakdown breakdown={viewing.breakdown} rate={viewing.royalty_rate} />}
          onClose={() => setViewing(null)}
          onEdit={() => openEditor(viewing)}
          onReceiptsChanged={(billingId, count) => setReceiptCounts((current) => ({ ...current, [billingId]: count }))}
        />
      )}

      {editing && (
        <BillingEditor
          key={`${editing.branch_id}-${editing.monthKey}`}
          row={editing}
          defaultRate={defaultRateFor(editing)}
          isSaving={isSaving}
          saveProgress={saveProgress}
          error={editorError}
          sessionToken={sessionToken}
          onClose={() => setEditing(null)}
          onSave={saveBilling}
          onDelete={deleteBilling}
          onReceiptsChanged={(billingId, count) => setReceiptCounts((current) => ({ ...current, [billingId]: count }))}
        />
      )}
    </section>
  )
}
