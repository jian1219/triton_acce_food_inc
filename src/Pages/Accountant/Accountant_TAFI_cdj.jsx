import { Fragment, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, ReceiptText, Trash2 } from 'lucide-react'
import { ExpenseSnapshot, FinanceBranchHero } from '../../components/financeWorkspace'
import { useConfirm } from '../../lib/ConfirmationContext'
import FormModal from '../../components/FormModal'
import {
  createAccountantTafiCDJEntry,
  deleteAccountantTafiCDJEntry,
  listAccountantTafiCDJEntries,
  updateAccountantTafiCDJEntry
} from '../../lib/supabase'

const accountTitles = [
  'Accounts Receivable',
  'Advances to Employees',
  'Accounts Payable',
  'Accrued Expenses',
  'Lease Liability',
  'Franchise Payable',
  'VAT/WHHT PAYABLE',
  'Inventory - Tuna',
  'Inventory - Produce',
  'Inventory - Dry Goods',
  'Inventory - Dairy and Chilled Items',
  'Inventory - Spices and Condiments',
  'Inventory - Packaging Materials',
  'Inventory - Beverages',
  'Inventory - Kitchen Supplies',
  'Inventory - Dining Supplies',
  'Admin Supplies',
  'Counter Supplies',
  'Cleaning Supplies',
  'Kitchen Equipment',
  'Dining Equipment',
  'Office Equipment',
  'Kitchen Furnitures & Fixtures',
  'Office Furnitures & Fixtures',
  'Wages - Service Crews',
  'Franchise Royalty Fees',
  'Advertising Expense',
  'Salaries Expense',
  'Employee Benefit Expense',
  'Travel and Accommodation Expense',
  'Performance Bonus Expense',
  'Human Resource Expense',
  'Professional Fees',
  'SSS Expense',
  'PhilHealth Expense',
  'Pag-Ibig Expense',
  'Rent Expense',
  'Insurance Expense',
  'Utilities Expense',
  'Communication Expenses',
  'Parking Attendant Fee',
  'Garbage Fee',
  'Transportation Expense',
  'Repairs and Maintenance',
  'Bank Charges',
  'Miscellaneous Expenses',
  'Taxes and Licenses',
  'Interest Expense',
  'Income Tax Expense'
]

const amountFields = [
  { name: 'cash', label: 'Cash' },
  { name: 'bankTransfer', label: 'Bank Transfer' },
  { name: 'gcash', label: 'GCash' },
  { name: 'cwt', label: 'CWT' }
]

const createEmptyEntry = () => ({
  date: getManilaDateKey(),
  refNo: '',
  disbursementVoucherNo: '',
  description: '',
  accountTitle: '',
  payeeSupplier: '',
  tin: '',
  cash: '0.00',
  bankTransfer: '0.00',
  gcash: '0.00',
  cwt: '0.00'
})

const getManilaDateKey = () => {
  const dateParts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date())
  const dateValues = Object.fromEntries(dateParts.map(({ type, value }) => [type, value]))
  return `${dateValues.year}-${dateValues.month}-${dateValues.day}`
}

const formatCurrency = (amount) => Number(amount).toLocaleString('en-PH', {
  style: 'currency',
  currency: 'PHP',
  minimumFractionDigits: 2
})

const formatMonth = (monthKey) => new Date(`${monthKey}-01T12:00:00`).toLocaleDateString(undefined, {
  month: 'long',
  year: 'numeric'
})

const getAmountInCents = (amount) => Math.round(Number(amount) * 100)
const getAmountInputValue = (amount) => Number(amount).toFixed(2)

const formatDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric'
})

export default function AccountantTafiCDJ({
  sessionToken,
  createEntry = createAccountantTafiCDJEntry,
  listEntries = listAccountantTafiCDJEntries,
  updateEntry = updateAccountantTafiCDJEntry,
  deleteEntry = deleteAccountantTafiCDJEntry,
  sessionRoleLabel = 'Accountant',
  readOnly = false,
  canEditEntries = false,
  canDeleteEntries = false
}) {
  const confirm = useConfirm()
  const [entries, setEntries] = useState([])
  const [form, setForm] = useState(createEmptyEntry)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [deletingEntryId, setDeletingEntryId] = useState('')
  const [editingEntryId, setEditingEntryId] = useState('')
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [selectedMonth, setSelectedMonth] = useState(() => getManilaDateKey().slice(0, 7))
  const [selectedAccountTitle, setSelectedAccountTitle] = useState('')
  const [periodMode, setPeriodMode] = useState('month')
  const [selectedYear, setSelectedYear] = useState(() => getManilaDateKey().slice(0, 4))
  const hasEntryActions = !readOnly && (canEditEntries || canDeleteEntries)
  const currentDate = getManilaDateKey()
  const total = amountFields.reduce((sum, { name }) => sum + (Number(form[name]) || 0), 0)
  const isYearView = periodMode === 'year'
  const periodPrefix = isYearView ? selectedYear : selectedMonth
  const periodLabel = isYearView ? `year ${selectedYear}` : 'selected month'
  const yearOptions = useMemo(() => {
    const years = new Set([getManilaDateKey().slice(0, 4), selectedYear])
    entries.forEach((entry) => years.add(entry.date.slice(0, 4)))
    return [...years].sort((yearA, yearB) => yearB.localeCompare(yearA))
  }, [entries, selectedYear])
  const monthEntries = useMemo(
    () => entries.filter((entry) => entry.date.startsWith(periodPrefix)),
    [entries, periodPrefix]
  )
  const filteredEntries = useMemo(
    () => selectedAccountTitle
      ? monthEntries.filter((entry) => entry.account_titles === selectedAccountTitle)
      : monthEntries,
    [monthEntries, selectedAccountTitle]
  )
  const groupedEntries = useMemo(() => {
    const groups = new Map()
    filteredEntries.forEach((entry) => {
      if (!groups.has(entry.date)) groups.set(entry.date, [])
      groups.get(entry.date).push(entry)
    })
    return [...groups.entries()]
      .sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
      .map(([date, dateEntries]) => ({
        date,
        entries: dateEntries,
        totals: dateEntries.reduce((totals, entry) => ({
          cash: totals.cash + getAmountInCents(entry.cash),
          bankTransfer: totals.bankTransfer + getAmountInCents(entry.bank_transfer),
          gcash: totals.gcash + getAmountInCents(entry.gcash),
          cwt: totals.cwt + getAmountInCents(entry.cwt)
        }), { cash: 0, bankTransfer: 0, gcash: 0, cwt: 0 })
      }))
  }, [filteredEntries])
  const monthTotals = useMemo(() => {
    const totals = new Map()
    groupedEntries.forEach((group) => {
      const monthKey = group.date.slice(0, 7)
      const current = totals.get(monthKey) ?? { cash: 0, bankTransfer: 0, gcash: 0, cwt: 0, count: 0 }
      totals.set(monthKey, {
        cash: current.cash + group.totals.cash,
        bankTransfer: current.bankTransfer + group.totals.bankTransfer,
        gcash: current.gcash + group.totals.gcash,
        cwt: current.cwt + group.totals.cwt,
        count: current.count + group.entries.length
      })
    })
    return totals
  }, [groupedEntries])
  const grandTotals = useMemo(() => filteredEntries.reduce((totals, entry) => ({
    cash: totals.cash + getAmountInCents(entry.cash),
    bankTransfer: totals.bankTransfer + getAmountInCents(entry.bank_transfer),
    gcash: totals.gcash + getAmountInCents(entry.gcash),
    cwt: totals.cwt + getAmountInCents(entry.cwt)
  }), {
    cash: 0,
    bankTransfer: 0,
    gcash: 0,
    cwt: 0
  }), [filteredEntries])

  useEffect(() => {
    let isCurrent = true

    const loadEntries = async () => {
      if (!sessionToken) {
        setError(`${sessionRoleLabel} session is missing. Sign out and sign in again to continue.`)
        setStatus('error')
        return
      }

      const { data, error: loadError } = await listEntries(sessionToken)
      if (!isCurrent) return
      if (loadError) {
        setError(loadError.message)
        setStatus('error')
        return
      }

      setEntries(data ?? [])
      setError('')
      setStatus('ready')
    }

    loadEntries()
    return () => {
      isCurrent = false
    }
  }, [listEntries, sessionRoleLabel, sessionToken])

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (readOnly) return
    setError('')
    setMessage('')

    const isUpdating = Boolean(editingEntryId)
    if (!form.date) {
      setError('Select a date for the Cash Disbursement Journal entry.')
      return
    }
    if (isUpdating && typeof updateEntry !== 'function') {
      setError('Updating TAFI Cash Disbursement Journal entries is not available for this account.')
      return
    }
    const amounts = Object.fromEntries(
      amountFields.map(({ name }) => [name, Number(form[name])])
    )
    if (Object.values(amounts).some((amount) => !Number.isFinite(amount) || amount < 0)) {
      setError('Enter valid amounts of zero or greater for each payment method.')
      return
    }
    if (Object.values(amounts).some((amount) => Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001)) {
      setError('Amounts can have up to two decimal places.')
      return
    }
    if (Object.values(amounts).every((amount) => amount === 0)) {
      setError('Enter an amount greater than zero.')
      return
    }

    setIsSaving(true)
    const entry = {
      ...form,
      ...amounts
    }
    const { error: saveError } = isUpdating
      ? await updateEntry(sessionToken, editingEntryId, entry)
      : await createEntry(sessionToken, entry)
    if (saveError) {
      setError(saveError.message)
      setIsSaving(false)
      return
    }

    setIsFormOpen(false)
    setEditingEntryId('')
    setSelectedMonth(form.date.slice(0, 7))
    setForm(createEmptyEntry())
    const { data, error: loadError } = await listEntries(sessionToken)
    setIsSaving(false)
    if (loadError) {
      setError(`Entry ${isUpdating ? 'updated' : 'saved'}, but the journal could not refresh: ${loadError.message}`)
      setStatus('error')
      return
    }

    setEntries(data ?? [])
    setStatus('ready')
    setMessage(`TAFI Cash Disbursement Journal entry ${isUpdating ? 'updated' : 'saved'}.`)
  }

  const handleEdit = (entry) => {
    setEditingEntryId(entry.id)
    setIsFormOpen(false)
    setForm({
      date: entry.date,
      refNo: entry.ref_no ?? '',
      disbursementVoucherNo: entry.disbursement_voucher_no ?? '',
      description: entry.description ?? '',
      accountTitle: entry.account_titles ?? '',
      payeeSupplier: entry.payee_supplier ?? '',
      tin: entry.tin ?? '',
      cash: getAmountInputValue(entry.cash),
      bankTransfer: getAmountInputValue(entry.bank_transfer),
      gcash: getAmountInputValue(entry.gcash),
      cwt: getAmountInputValue(entry.cwt)
    })
    setSelectedMonth(entry.date.slice(0, 7))
    setError('')
    setMessage('')
  }

  const cancelEdit = () => {
    setEditingEntryId('')
    setForm(createEmptyEntry())
    setError('')
    setMessage('')
  }

  const handleDelete = async (entry) => {
    if (!await confirm({
      title: 'Delete this TAFI Cash Disbursement Journal entry?',
      message: `Delete this TAFI Cash Disbursement Journal entry for ${formatDate(entry.date)} (${entry.payee_supplier}, ${formatCurrency(entry.total)})? This cannot be undone.`,
      confirmLabel: 'Delete'
    })) {
      return
    }
    if (typeof deleteEntry !== 'function') {
      setError('Deleting TAFI Cash Disbursement Journal entries is not available for this account.')
      setMessage('')
      return
    }

    setError('')
    setMessage('')
    setDeletingEntryId(entry.id)
    const { error: deleteError } = await deleteEntry(sessionToken, entry.id)
    if (deleteError) {
      setError(deleteError.message)
      setDeletingEntryId('')
      return
    }

    const { data, error: loadError } = await listEntries(sessionToken)
    setDeletingEntryId('')
    if (editingEntryId === entry.id) cancelEdit()
    if (loadError) {
      setEntries((current) => current.filter((item) => item.id !== entry.id))
      setError(`Entry deleted, but the journal could not refresh: ${loadError.message}`)
      setStatus('error')
      return
    }

    setEntries(data ?? [])
    setStatus('ready')
    setMessage('TAFI Cash Disbursement Journal entry deleted.')
  }

  return (
    <section className="branch-cdj-page finance-skin">
      <FinanceBranchHero
        eyebrow="TAFI head office · Expense"
        title="TAFI Cash Disbursement Journal"
        description={readOnly ? 'Review TAFI disbursements and saved entries.' : 'Record TAFI disbursements and review saved entries.'}
        icon={ReceiptText}
        tone="expense"
        actions={!readOnly && <button
          type="button"
          className="branch-cdj-add-entry"
          disabled={isSaving || Boolean(deletingEntryId) || Boolean(editingEntryId)}
          aria-expanded={isFormOpen}
          aria-controls="tafi-cdj-entry-form"
          onClick={() => {
            setForm(createEmptyEntry())
            setIsFormOpen(true)
            setError('')
            setMessage('')
          }}
        >
          <Plus size={17} aria-hidden="true" />
          Add CDJ Entry
        </button>}
      >
        <ExpenseSnapshot entries={entries} isLoading={status === 'loading'} />
      </FinanceBranchHero>

      {!readOnly && (isFormOpen || editingEntryId) && (
      <FormModal
        title={editingEntryId ? 'Edit TAFI cash disbursement entry' : 'New TAFI cash disbursement entry'}
        subtitle="TAFI Cash Disbursement Journal"
        icon={ReceiptText}
        size="lg"
        busy={isSaving}
        onClose={editingEntryId ? cancelEdit : () => { setIsFormOpen(false); setForm(createEmptyEntry()) }}
      >
      <form id="tafi-cdj-entry-form" className="branch-cdj-form" onSubmit={handleSubmit}>
        {error && <p className="cash-advance-message error" role="alert">{error}</p>}
        <label className="branch-cdj-field">
          <span>Date</span>
          <input
            type="date"
            value={editingEntryId ? form.date : currentDate}
            onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))}
            readOnly={!editingEntryId}
            required
          />
        </label>
        <label className="branch-cdj-field">
          <span>Check / Ref No.</span>
          <input
            type="text"
            value={form.refNo}
            onChange={(event) => setForm((current) => ({ ...current, refNo: event.target.value }))}
          />
        </label>
        <label className="branch-cdj-field">
          <span>Disbursement Voucher No.</span>
          <input
            type="text"
            value={form.disbursementVoucherNo}
            onChange={(event) => setForm((current) => ({
              ...current,
              disbursementVoucherNo: event.target.value
            }))}
          />
        </label>
        <label className="branch-cdj-field">
          <span>Description</span>
          <input
            type="text"
            value={form.description}
            onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
            required
          />
        </label>
        <label className="branch-cdj-field">
          <span>Account Title</span>
          <select
            value={form.accountTitle}
            onChange={(event) => setForm((current) => ({ ...current, accountTitle: event.target.value }))}
            required
          >
            <option value="">Select an account title</option>
            {accountTitles.map((accountTitle) => (
              <option key={accountTitle} value={accountTitle}>{accountTitle}</option>
            ))}
          </select>
        </label>
        <label className="branch-cdj-field">
          <span>Payee / Supplier</span>
          <input
            type="text"
            value={form.payeeSupplier}
            onChange={(event) => setForm((current) => ({ ...current, payeeSupplier: event.target.value }))}
            required
          />
        </label>
        <label className="branch-cdj-field">
          <span>TIN</span>
          <input
            type="text"
            value={form.tin}
            onChange={(event) => setForm((current) => ({ ...current, tin: event.target.value }))}
          />
        </label>
        {amountFields.map(({ name, label }) => (
          <label className="branch-cdj-field" key={name}>
            <span>{label}</span>
            <input
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={form[name]}
              onChange={(event) => setForm((current) => ({ ...current, [name]: event.target.value }))}
            />
          </label>
        ))}
        <div className="branch-cdj-total" aria-live="polite">
          <span>Total</span>
          <strong>{formatCurrency(total)}</strong>
        </div>
        <div className="fm-actions">
          <button
            type="button"
            disabled={isSaving || Boolean(deletingEntryId)}
            onClick={editingEntryId ? cancelEdit : () => { setIsFormOpen(false); setForm(createEmptyEntry()) }}
          >
            Cancel
          </button>
          <button type="submit" disabled={isSaving || Boolean(deletingEntryId) || status !== 'ready'}>
            {isSaving ? (editingEntryId ? 'Updating…' : 'Saving…') : (editingEntryId ? 'Update Entry' : 'Save Entry')}
          </button>
        </div>
      </form>
      </FormModal>
      )}

      {status === 'loading' && (
        <p className="cash-advance-message" role="status">Loading TAFI Cash Disbursement Journal…</p>
      )}
      {!(editingEntryId || isFormOpen) && error && <p className="cash-advance-message error" role="alert">{error}</p>}
      {message && <p className="cash-advance-message" role="status">{message}</p>}

      <div className="cash-advance-history-heading">
        <div>
          <h4>Journal entries</h4>
          <p>{filteredEntries.length} {filteredEntries.length === 1 ? 'entry' : 'entries'} shown</p>
        </div>
        <div className="branch-cdj-journal-filters">
          <label className="cash-advance-month-control">
            <span>Account title</span>
            <select
              value={selectedAccountTitle}
              onChange={(event) => setSelectedAccountTitle(event.target.value)}
            >
              <option value="">All account titles</option>
              {accountTitles.map((accountTitle) => (
                <option key={accountTitle} value={accountTitle}>{accountTitle}</option>
              ))}
            </select>
          </label>
          <label className="cash-advance-month-control">
            <span>Show</span>
            <select value={periodMode} onChange={(event) => setPeriodMode(event.target.value)}>
              <option value="month">One month</option>
              <option value="year">Whole year</option>
            </select>
          </label>
          {isYearView ? (
            <label className="cash-advance-month-control">
              <span>Journal year</span>
              <select value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)}>
                {yearOptions.map((year) => (
                  <option key={year} value={year}>{year}</option>
                ))}
              </select>
            </label>
          ) : (
            <label className="cash-advance-month-control">
              <span>Journal month</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(event) => setSelectedMonth(event.target.value)}
              />
            </label>
          )}
        </div>
      </div>
      <div className="cash-advance-table-wrap" role="region" aria-label="TAFI Cash Disbursement Journal entries" tabIndex="0">
        <table className="cash-advance-table branch-cdj-table">
          <thead>
            <tr>
              <th className="cdj-sticky-date">Date</th>
              <th>Check / Ref No.</th>
              <th>Disbursement Voucher No.</th>
              <th>Description</th>
              <th>Account Title</th>
              <th>Payee / Supplier</th>
              <th>TIN</th>
              <th>Cash</th>
              <th>Bank Transfer</th>
              <th>GCash</th>
              <th>CWT</th>
              <th>Total</th>
              {hasEntryActions && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {groupedEntries.map((group, groupIndex) => {
              const monthKey = group.date.slice(0, 7)
              const isLastOfMonth = groupedEntries[groupIndex + 1]?.date.slice(0, 7) !== monthKey
              const monthTotal = monthTotals.get(monthKey)
              return (
              <Fragment key={group.date}>
            {group.entries.map((entry, index) => (
              <tr key={entry.id}>
                {index === 0 && (
                  <td className="branch-cdj-date-cell" rowSpan={group.entries.length}>
                    {formatDate(group.date)}
                  </td>
                )}
                <td>{entry.ref_no || '—'}</td>
                <td>{entry.disbursement_voucher_no || '—'}</td>
                <td>{entry.description}</td>
                <td>{entry.account_titles}</td>
                <td>{entry.payee_supplier}</td>
                <td>{entry.tin || '—'}</td>
                <td>{formatCurrency(entry.cash)}</td>
                <td>{formatCurrency(entry.bank_transfer)}</td>
                <td>{formatCurrency(entry.gcash)}</td>
                <td>{formatCurrency(entry.cwt)}</td>
                <td><strong>{formatCurrency(entry.total)}</strong></td>
                {hasEntryActions && (
                  <td>
                    {canEditEntries && (
                      <button
                        type="button"
                        className="branch-cdj-row-edit"
                        aria-label={`Edit TAFI CDJ entry for ${entry.payee_supplier} on ${formatDate(entry.date)}`}
                        title="Edit TAFI CDJ entry"
                        disabled={isSaving || Boolean(deletingEntryId)}
                        onClick={() => handleEdit(entry)}
                      >
                        <Pencil size={14} aria-hidden="true" />
                      </button>
                    )}
                    {canDeleteEntries && (
                      <button
                        type="button"
                        className="branch-cdj-row-delete"
                        aria-label={`${deletingEntryId === entry.id ? 'Deleting' : 'Delete'} TAFI CDJ entry for ${entry.payee_supplier} on ${formatDate(entry.date)}`}
                        title={deletingEntryId === entry.id ? 'Deleting TAFI CDJ entry' : 'Delete TAFI CDJ entry'}
                        disabled={isSaving || Boolean(deletingEntryId)}
                        onClick={() => handleDelete(entry)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
              <tr className="branch-cdj-date-total">
                <td colSpan={7}>
                  Daily total · {formatDate(group.date)} ({group.entries.length} {group.entries.length === 1 ? 'entry' : 'entries'})
                </td>
                <td>{formatCurrency(group.totals.cash / 100)}</td>
                <td>{formatCurrency(group.totals.bankTransfer / 100)}</td>
                <td>{formatCurrency(group.totals.gcash / 100)}</td>
                <td>{formatCurrency(group.totals.cwt / 100)}</td>
                <td>
                  <strong>
                    {formatCurrency(
                      (group.totals.cash + group.totals.bankTransfer + group.totals.gcash + group.totals.cwt) / 100
                    )}
                  </strong>
                </td>
                {hasEntryActions && <td />}
              </tr>
              {isYearView && isLastOfMonth && monthTotal && (
                <tr className="branch-cdj-month-total">
                  <td colSpan={7}>
                    Month total · {formatMonth(monthKey)} ({monthTotal.count} {monthTotal.count === 1 ? 'entry' : 'entries'})
                  </td>
                  <td>{formatCurrency(monthTotal.cash / 100)}</td>
                  <td>{formatCurrency(monthTotal.bankTransfer / 100)}</td>
                  <td>{formatCurrency(monthTotal.gcash / 100)}</td>
                  <td>{formatCurrency(monthTotal.cwt / 100)}</td>
                  <td>
                    <strong>
                      {formatCurrency((monthTotal.cash + monthTotal.bankTransfer + monthTotal.gcash + monthTotal.cwt) / 100)}
                    </strong>
                  </td>
                  {hasEntryActions && <td />}
                </tr>
              )}
              </Fragment>
              )
            })}
            {status === 'ready' && filteredEntries.length === 0 && (
              <tr>
                <td className="employee-empty-state" colSpan={hasEntryActions ? 13 : 12}>
                  {selectedAccountTitle
                    ? `No ${selectedAccountTitle} entries for the ${periodLabel}.`
                    : `No TAFI cash disbursement entries for the ${periodLabel}.`}
                </td>
              </tr>
            )}
            {filteredEntries.length > 0 && (
              <tr className="branch-cdj-grand-total">
                <td colSpan={7}>{isYearView ? `Year total · ${selectedYear}` : 'Month total'}</td>
                <td>{formatCurrency(grandTotals.cash / 100)}</td>
                <td>{formatCurrency(grandTotals.bankTransfer / 100)}</td>
                <td>{formatCurrency(grandTotals.gcash / 100)}</td>
                <td>{formatCurrency(grandTotals.cwt / 100)}</td>
                <td>
                  <strong>
                    {formatCurrency(
                      (grandTotals.cash + grandTotals.bankTransfer + grandTotals.gcash + grandTotals.cwt) / 100
                    )}
                  </strong>
                </td>
                {hasEntryActions && <td />}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}