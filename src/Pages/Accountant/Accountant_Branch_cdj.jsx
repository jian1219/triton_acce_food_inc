import { Fragment, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, ReceiptText, Trash2, X } from 'lucide-react'
import { ExpenseSnapshot, FinanceBranchHero } from '../../components/financeWorkspace'
import { ExpenseMonthlySummary } from '../../components/monthlySummary'
import { useConfirm } from '../../lib/ConfirmationContext'
import {
  listAccountantBranchDailySummaryCDJ,
  listAccountantBranchCDJEntries,
  listAccountantInventoryBranches,
  updateAccountantBranchCDJEntry,
  deleteAccountantBranchCDJEntry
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

const getAmountInCents = (amount) => Math.round(Number(amount) * 100)

const formatDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric'
})

const createEmptyEntryForm = () => ({
  date: getManilaDateKey(),
  refNo: '',
  disbursementVoucherNo: '',
  description: '',
  accountTitle: '',
  payeeSupplier: '',
  tin: '',
  cash: '',
  bankTransfer: '',
  gcash: '',
  cwt: ''
})

const paymentFields = [
  { name: 'cash', label: 'Cash' },
  { name: 'bankTransfer', label: 'Bank Transfer' },
  { name: 'gcash', label: 'GCash' },
  { name: 'cwt', label: 'CWT' }
]

// editingEntryId value while the dialog is adding a new expense instead of editing one.
const NEW_ENTRY = 'new'

const getAmountInputValue = (amount) => {
  const value = Number(amount)
  return Number.isFinite(value) && value !== 0 ? value.toFixed(2) : ''
}

export default function AccountantBranchCDJ({
  sessionToken,
  listBranches = listAccountantInventoryBranches,
  listEntries = listAccountantBranchCDJEntries,
  listDailySummaries = listAccountantBranchDailySummaryCDJ,
  updateEntry = updateAccountantBranchCDJEntry,
  deleteEntry = deleteAccountantBranchCDJEntry,
  createEntry = null,
  sessionRoleLabel = 'Accountant'
}) {
  const confirm = useConfirm()
  const [branches, setBranches] = useState([])
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [entries, setEntries] = useState([])
  const [dailySummaries, setDailySummaries] = useState([])
  const [editingEntryId, setEditingEntryId] = useState('')
  const [editForm, setEditForm] = useState(createEmptyEntryForm)
  const [isSavingEntry, setIsSavingEntry] = useState(false)
  const [deletingEntryId, setDeletingEntryId] = useState('')
  const [journalActionError, setJournalActionError] = useState('')
  const [journalActionMessage, setJournalActionMessage] = useState('')
  const [selectedMonth, setSelectedMonth] = useState(() => getManilaDateKey().slice(0, 7))
  const [selectedSummaryMonth, setSelectedSummaryMonth] = useState(() => getManilaDateKey().slice(0, 7))
  const [selectedAccountTitle, setSelectedAccountTitle] = useState('')
  const [selectedSummaryDate, setSelectedSummaryDate] = useState('')
  const [activeSection, setActiveSection] = useState('journal')
  const [isLoadingBranches, setIsLoadingBranches] = useState(true)
  const [isLoadingEntries, setIsLoadingEntries] = useState(false)
  const [isLoadingDailySummaries, setIsLoadingDailySummaries] = useState(false)
  const [branchError, setBranchError] = useState('')
  const [entriesError, setEntriesError] = useState('')
  const [dailySummaryError, setDailySummaryError] = useState('')

  useEffect(() => {
    let isCurrent = true

    const loadBranches = async () => {
      if (!sessionToken) {
        setBranchError(`${sessionRoleLabel} session is unavailable. Please sign in again.`)
        setIsLoadingBranches(false)
        return
      }

      const { data, error } = await listBranches(sessionToken)
      if (!isCurrent) return
      setIsLoadingBranches(false)
      if (error) {
        setBranchError(error.message)
        return
      }

      const branchList = (data ?? []).filter((branch) => branch.branch_name !== 'TAFI - HO')
      setBranches(branchList)
      setSelectedBranchId((current) => (
        branchList.some((branch) => branch.branch_id === current)
          ? current
          : branchList[0]?.branch_id ?? ''
      ))
      setBranchError('')
    }

    loadBranches()
    return () => {
      isCurrent = false
    }
  }, [listBranches, sessionRoleLabel, sessionToken])

  useEffect(() => {
    if (!sessionToken || !selectedBranchId) return undefined

    let isCurrent = true
    const loadEntries = async () => {
      setIsLoadingEntries(true)
      setIsLoadingDailySummaries(true)
      setEntriesError('')
      setDailySummaryError('')
      const [entriesResult, summaryResult] = await Promise.all([
        listEntries(sessionToken, selectedBranchId),
        listDailySummaries(sessionToken, selectedBranchId)
      ])
      if (!isCurrent) return
      setIsLoadingEntries(false)
      setIsLoadingDailySummaries(false)
      if (entriesResult.error) {
        setEntries([])
        setEntriesError(entriesResult.error.message)
      } else {
        setEntries(entriesResult.data ?? [])
      }
      if (summaryResult.error) {
        setDailySummaries([])
        setDailySummaryError(summaryResult.error.message)
      } else {
        setDailySummaries(summaryResult.data ?? [])
      }
    }

    loadEntries()
    return () => {
      isCurrent = false
    }
  }, [listDailySummaries, listEntries, selectedBranchId, sessionToken])

  const refreshBranchData = async (branchId) => {
    const [entriesResult, summariesResult] = await Promise.all([
      listEntries(sessionToken, branchId),
      listDailySummaries(sessionToken, branchId)
    ])
    let refreshError = ''
    if (entriesResult.error) {
      setEntriesError(entriesResult.error.message)
      refreshError = entriesResult.error.message
    } else {
      setEntries(entriesResult.data ?? [])
      setEntriesError('')
    }
    if (summariesResult.error) {
      setDailySummaryError(summariesResult.error.message)
      refreshError = refreshError
        ? `${refreshError}; ${summariesResult.error.message}`
        : summariesResult.error.message
    } else {
      setDailySummaries(summariesResult.data ?? [])
      setDailySummaryError('')
    }
    return refreshError
  }

  const monthEntries = useMemo(
    () => entries.filter((entry) => entry.date.startsWith(selectedMonth)),
    [entries, selectedMonth]
  )
  const filteredEntries = useMemo(
    () => selectedAccountTitle
      ? monthEntries.filter((entry) => entry.account_titles === selectedAccountTitle)
      : monthEntries,
    [monthEntries, selectedAccountTitle]
  )
  const monthlyDailySummaries = useMemo(
    () => dailySummaries.filter((summary) => summary.date.startsWith(selectedSummaryMonth)),
    [dailySummaries, selectedSummaryMonth]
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
        }), {
          cash: 0,
          bankTransfer: 0,
          gcash: 0,
          cwt: 0
        })
      }))
  }, [filteredEntries])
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

  const selectedBranch = branches.find((branch) => branch.branch_id === selectedBranchId)
  const isAddingEntry = editingEntryId === NEW_ENTRY

  const handleAddEntry = () => {
    setEditingEntryId(NEW_ENTRY)
    setEditForm(createEmptyEntryForm())
    setActiveSection('journal')
    setJournalActionError('')
    setJournalActionMessage('')
  }

  const handleBranchChange = (branchId) => {
    setEntries([])
    setDailySummaries([])
    setEntriesError('')
    setDailySummaryError('')
    setEditingEntryId('')
    setEditForm(createEmptyEntryForm())
    setJournalActionError('')
    setJournalActionMessage('')
    setSelectedSummaryDate('')
    setSelectedBranchId(branchId)
  }

  const handleEditEntry = (entry) => {
    setEditingEntryId(entry.id)
    setEditForm({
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
    setActiveSection('journal')
    setJournalActionError('')
    setJournalActionMessage('')
  }

  const handleCancelEdit = () => {
    setEditingEntryId('')
    setEditForm(createEmptyEntryForm())
    setJournalActionError('')
    setJournalActionMessage('')
  }

  const handleSaveEdit = async (event) => {
    event.preventDefault()
    setJournalActionError('')
    setJournalActionMessage('')
    if (!sessionToken || !selectedBranchId || !editingEntryId) {
      setJournalActionError('Select a branch and entry before saving.')
      return
    }
    if (
      !editForm.date
      || !editForm.description.trim()
      || !editForm.payeeSupplier.trim()
      || !accountTitles.includes(editForm.accountTitle)
    ) {
      setJournalActionError('Enter a date, description, payee / supplier, and valid account title.')
      return
    }

    const amounts = Object.fromEntries(
      paymentFields.map(({ name }) => [name, Number(editForm[name] || 0)])
    )
    if (Object.values(amounts).some((amount) => !Number.isFinite(amount) || amount < 0)) {
      setJournalActionError('Enter valid amounts of zero or greater for each payment method.')
      return
    }
    if (Object.values(amounts).some((amount) => Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001)) {
      setJournalActionError('Amounts can have up to two decimal places.')
      return
    }
    if (Object.values(amounts).every((amount) => amount === 0)) {
      setJournalActionError('Enter an amount greater than zero.')
      return
    }

    setIsSavingEntry(true)
    const entry = {
      ...editForm,
      description: editForm.description.trim(),
      payeeSupplier: editForm.payeeSupplier.trim(),
      ...amounts
    }
    const { error } = isAddingEntry
      ? await createEntry(sessionToken, selectedBranchId, entry)
      : await updateEntry(sessionToken, selectedBranchId, { id: editingEntryId, ...entry })
    if (error) {
      setJournalActionError(error.message)
      setIsSavingEntry(false)
      return
    }

    setSelectedMonth(editForm.date.slice(0, 7))
    setEditingEntryId('')
    setEditForm(createEmptyEntryForm())
    const refreshError = await refreshBranchData(selectedBranchId)
    setIsSavingEntry(false)
    if (refreshError) {
      setJournalActionError(`${isAddingEntry ? 'Expense added' : 'Entry updated'}, but the journal could not fully refresh: ${refreshError}`)
      return
    }
    setJournalActionMessage(isAddingEntry ? 'Expense added.' : 'Cash disbursement entry updated.')
  }

  const handleDeleteEntry = async (entry) => {
    if (!await confirm({
      title: 'Delete this Cash Disbursement Journal entry?',
      message: `Delete this Cash Disbursement Journal entry for ${formatDate(entry.date)} (${entry.payee_supplier}, ${formatCurrency(entry.total)})? This cannot be undone.`,
      confirmLabel: 'Delete'
    })) {
      return
    }

    setJournalActionError('')
    setJournalActionMessage('')
    setDeletingEntryId(entry.id)
    const { error } = await deleteEntry(sessionToken, selectedBranchId, entry.id)
    if (error) {
      setJournalActionError(error.message)
      setDeletingEntryId('')
      return
    }

    if (editingEntryId === entry.id) handleCancelEdit()
    const refreshError = await refreshBranchData(selectedBranchId)
    setDeletingEntryId('')
    if (refreshError) {
      setJournalActionError(`Entry deleted, but the journal could not fully refresh: ${refreshError}`)
      return
    }
    setJournalActionMessage('Cash disbursement entry deleted.')
  }

  return (
    <section className="branch-cdj-page finance-skin">
      <FinanceBranchHero
        eyebrow={`${sessionRoleLabel} · Expense`}
        title="Cash Disbursement Journal"
        description="Each branch’s disbursements, by account title and payee"
        icon={ReceiptText}
        tone="expense"
        branches={branches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={handleBranchChange}
        isLoadingBranches={isLoadingBranches}
        disabled={isSavingEntry || Boolean(deletingEntryId)}
        actions={createEntry && selectedBranch && !branchError && (
          <button
            type="button"
            className="branch-cdj-add-entry"
            disabled={isSavingEntry || Boolean(deletingEntryId) || Boolean(editingEntryId)}
            onClick={handleAddEntry}
          >
            <Plus size={17} aria-hidden="true" />
            Add expense
          </button>
        )}
      >
        {selectedBranch && !branchError && (
          <ExpenseSnapshot entries={entries} isLoading={isLoadingEntries} error={entriesError} />
        )}
      </FinanceBranchHero>

      {branchError && <p className="cash-advance-message error" role="alert">{branchError}</p>}
      {isLoadingBranches && <p className="cash-advance-message" role="status">Loading branches…</p>}
      {activeSection === 'journal' && entriesError && <p className="cash-advance-message error" role="alert">{entriesError}</p>}
      {activeSection === 'journal' && isLoadingEntries && <p className="cash-advance-message" role="status">Loading journal entries…</p>}
      {activeSection === 'daily-summary' && dailySummaryError && <p className="cash-advance-message error" role="alert">{dailySummaryError}</p>}
      {activeSection === 'daily-summary' && isLoadingDailySummaries && <p className="cash-advance-message" role="status">Loading daily summary…</p>}

      {selectedBranch && !branchError && (
        <>
          <div className="accountant-inventory-tabs" role="tablist" aria-label="Cash Disbursement sections">
            <button
              type="button"
              id="accountant-cdj-journal-tab"
              className={`accountant-inventory-tab${activeSection === 'journal' ? ' active' : ''}`}
              role="tab"
              aria-selected={activeSection === 'journal'}
              aria-controls="accountant-cdj-journal-panel"
              onClick={() => setActiveSection('journal')}
            >
              Journal Entries
            </button>
            <button
              type="button"
              id="accountant-cdj-summary-tab"
              className={`accountant-inventory-tab${activeSection === 'daily-summary' ? ' active' : ''}`}
              role="tab"
              aria-selected={activeSection === 'daily-summary'}
              aria-controls="accountant-cdj-summary-panel"
              onClick={() => setActiveSection('daily-summary')}
            >
              Daily Summary
            </button>
            <button
              type="button"
              id="accountant-cdj-monthly-summary-tab"
              className={`accountant-inventory-tab${activeSection === 'monthly-summary' ? ' active' : ''}`}
              role="tab"
              aria-selected={activeSection === 'monthly-summary'}
              aria-controls="accountant-cdj-monthly-summary-panel"
              onClick={() => setActiveSection('monthly-summary')}
            >
              Monthly Summary
            </button>
          </div>

          {activeSection === 'journal' && (
            <section id="accountant-cdj-journal-panel" role="tabpanel" aria-labelledby="accountant-cdj-journal-tab">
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
                <span>Journal month</span>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(event) => setSelectedMonth(event.target.value)}
                />
              </label>
            </div>
          </div>

          {!editingEntryId && journalActionError && (
            <p className="cash-advance-message error" role="alert">{journalActionError}</p>
          )}
          {!editingEntryId && journalActionMessage && (
            <p className="cash-advance-message" role="status">{journalActionMessage}</p>
          )}
          {editingEntryId && (
            <div className="accountant-cdj-edit-backdrop">
              <section
                className="accountant-cdj-edit-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="accountant-cdj-edit-title"
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !isSavingEntry) handleCancelEdit()
                }}
              >
                <header className="accountant-cdj-edit-heading">
                  <div>
                    <p className="employee-info-eyebrow">{selectedBranch.branch_name}</p>
                    <h4 id="accountant-cdj-edit-title">{isAddingEntry ? 'Add Expense' : 'Edit Cash Disbursement Entry'}</h4>
                  </div>
                  <button
                    type="button"
                    className="accountant-cdj-edit-close"
                    aria-label="Close edit dialog"
                    onClick={handleCancelEdit}
                    disabled={isSavingEntry}
                    autoFocus
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </header>
                {journalActionError && <p className="cash-advance-message error" role="alert">{journalActionError}</p>}
                {journalActionMessage && <p className="cash-advance-message" role="status">{journalActionMessage}</p>}
                <form className="branch-cdj-form" onSubmit={handleSaveEdit}>
              <label className="branch-cdj-field">
                <span>Date</span>
                <input
                  type="date"
                  value={editForm.date}
                  onChange={(event) => setEditForm((current) => ({ ...current, date: event.target.value }))}
                  required
                />
              </label>
              <label className="branch-cdj-field">
                <span>Check / Ref No.</span>
                <input
                  type="text"
                  value={editForm.refNo}
                  onChange={(event) => setEditForm((current) => ({ ...current, refNo: event.target.value }))}
                />
              </label>
              <label className="branch-cdj-field">
                <span>Disbursement Voucher No.</span>
                <input
                  type="text"
                  value={editForm.disbursementVoucherNo}
                  onChange={(event) => setEditForm((current) => ({
                    ...current,
                    disbursementVoucherNo: event.target.value
                  }))}
                />
              </label>
              <label className="branch-cdj-field">
                <span>Description</span>
                <input
                  type="text"
                  value={editForm.description}
                  onChange={(event) => setEditForm((current) => ({ ...current, description: event.target.value }))}
                  required
                />
              </label>
              <label className="branch-cdj-field">
                <span>Account Title</span>
                <select
                  value={editForm.accountTitle}
                  onChange={(event) => setEditForm((current) => ({ ...current, accountTitle: event.target.value }))}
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
                  value={editForm.payeeSupplier}
                  onChange={(event) => setEditForm((current) => ({
                    ...current,
                    payeeSupplier: event.target.value
                  }))}
                  required
                />
              </label>
              <label className="branch-cdj-field">
                <span>TIN</span>
                <input
                  type="text"
                  value={editForm.tin}
                  onChange={(event) => setEditForm((current) => ({ ...current, tin: event.target.value }))}
                />
              </label>
              {paymentFields.map(({ name, label }) => (
                <label className="branch-cdj-field" key={name}>
                  <span>{label}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={editForm[name]}
                    onChange={(event) => setEditForm((current) => ({ ...current, [name]: event.target.value }))}
                  />
                </label>
              ))}
              <div className="branch-cdj-total" aria-live="polite">
                <span>Total</span>
                <strong>
                  {formatCurrency(paymentFields.reduce((total, { name }) => total + (Number(editForm[name]) || 0), 0))}
                </strong>
              </div>
              <button type="submit" disabled={isSavingEntry || Boolean(deletingEntryId)}>
                {isSavingEntry
                  ? (isAddingEntry ? 'Saving…' : 'Updating…')
                  : (isAddingEntry ? 'Save Expense' : 'Update Entry')}
              </button>
              <button type="button" disabled={isSavingEntry || Boolean(deletingEntryId)} onClick={handleCancelEdit}>
                Cancel
              </button>
                </form>
              </section>
            </div>
          )}

          <div
            className="cash-advance-table-wrap"
            role="region"
            aria-label={`${selectedBranch.branch_name} Cash Disbursement Journal entries`}
            tabIndex="0"
          >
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
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {groupedEntries.map((group) => (
                  <Fragment key={group.date}>
                    {group.entries.map((entry, index) => (
                      <tr key={entry.id}>
                        {index === 0 && (
                          <td className="branch-cdj-date-cell" rowSpan={group.entries.length + 1}>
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
                        <td>
                          <button
                            type="button"
                            className="branch-cdj-row-edit"
                            aria-label={`Edit CDJ entry for ${entry.payee_supplier} on ${formatDate(entry.date)}`}
                            disabled={isSavingEntry || Boolean(deletingEntryId)}
                            onClick={() => handleEditEntry(entry)}
                          >
                            <Pencil size={14} aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            className="branch-cdj-row-delete"
                            aria-label={`Delete CDJ entry for ${entry.payee_supplier} on ${formatDate(entry.date)}`}
                            disabled={isSavingEntry || Boolean(deletingEntryId)}
                            onClick={() => handleDeleteEntry(entry)}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            {deletingEntryId === entry.id ? 'Deleting…' : 'Delete'}
                          </button>
                        </td>
                      </tr>
                    ))}
                    <tr className="branch-cdj-date-total" key={`${group.date}-total`}>
                      <td colSpan={6}>{formatDate(group.date)} total</td>
                      <td>{formatCurrency(group.totals.cash / 100)}</td>
                      <td>{formatCurrency(group.totals.bankTransfer / 100)}</td>
                      <td>{formatCurrency(group.totals.gcash / 100)}</td>
                      <td>{formatCurrency(group.totals.cwt / 100)}</td>
                      <td>
                        <strong>
                          {formatCurrency(
                            (group.totals.cash + group.totals.bankTransfer
                              + group.totals.gcash + group.totals.cwt) / 100
                          )}
                        </strong>
                      </td>
                      <td />
                    </tr>
                  </Fragment>
                ))}
                {!isLoadingEntries && !entriesError && filteredEntries.length === 0 && (
                  <tr>
                    <td className="employee-empty-state" colSpan={13}>
                      {selectedAccountTitle
                        ? `No ${selectedAccountTitle} entries for the selected month.`
                        : 'No cash disbursement entries for the selected month.'}
                    </td>
                  </tr>
                )}
                {filteredEntries.length > 0 && (
                  <tr className="branch-cdj-grand-total">
                    <td colSpan={7}>Total</td>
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
                    <td />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
            </section>
          )}

          {activeSection === 'daily-summary' && (
            <section id="accountant-cdj-summary-panel" role="tabpanel" aria-labelledby="accountant-cdj-summary-tab">
          <div className="cash-advance-history-heading">
            <div>
              <h4>Daily Summary</h4>
              <p>{monthlyDailySummaries.length} {monthlyDailySummaries.length === 1 ? 'day' : 'days'} summarized</p>
            </div>
            <label className="cash-advance-month-control">
              <span>Summary month</span>
              <input
                type="month"
                value={selectedSummaryMonth}
                onChange={(event) => {
                  setSelectedSummaryMonth(event.target.value)
                  setSelectedSummaryDate('')
                }}
              />
            </label>
          </div>
          <div
            className="cash-advance-table-wrap"
            role="region"
            aria-label={`${selectedBranch.branch_name} Daily Cash Disbursement Summary`}
            tabIndex="0"
          >
            <table className="cash-advance-table branch-cdj-table branch-daily-summary-cdj-table accountant-daily-summary-cdj-table">
              <thead>
                <tr>
                  <th className="cdj-sticky-date">Date</th>
                  <th>Check / Ref No.</th>
                  <th>Disbursement Voucher No.</th>
                  <th>Cash</th>
                  <th>Bank Transfer</th>
                  <th>GCash</th>
                  <th>CWT</th>
                  <th>Total</th>
                  {accountTitles.map((title) => <th key={title}>{title}</th>)}
                </tr>
              </thead>
              <tbody>
                {monthlyDailySummaries.map((summary) => (
                  <tr
                    key={summary.date}
                    className={`branch-daily-summary-row${selectedSummaryDate === summary.date ? ' branch-daily-summary-row-selected' : ''}`}
                    aria-selected={selectedSummaryDate === summary.date}
                    tabIndex={0}
                    onClick={() => setSelectedSummaryDate((current) => (
                      current === summary.date ? '' : summary.date
                    ))}
                    onKeyDown={(event) => {
                      if (
                        event.target === event.currentTarget
                        && (event.key === 'Enter' || event.key === ' ')
                      ) {
                        event.preventDefault()
                        setSelectedSummaryDate((current) => (
                          current === summary.date ? '' : summary.date
                        ))
                      }
                    }}
                  >
                    <td className="branch-cdj-date-cell">{formatDate(summary.date)}</td>
                    <td>{summary.check_ref_no || '—'}</td>
                    <td>{summary.disbursement_voucher_no || '—'}</td>
                    <td>{formatCurrency(summary.cash)}</td>
                    <td>{formatCurrency(summary.bank_transfer)}</td>
                    <td>{formatCurrency(summary.gcash)}</td>
                    <td>{formatCurrency(summary.cwt)}</td>
                    <td><strong>{formatCurrency(summary.total)}</strong></td>
                    {accountTitles.map((title) => (
                      <td key={title}>{formatCurrency(summary[title])}</td>
                    ))}
                  </tr>
                ))}
                {!isLoadingDailySummaries && !dailySummaryError && monthlyDailySummaries.length === 0 && (
                  <tr>
                    <td className="employee-empty-state" colSpan={accountTitles.length + 8}>
                      {dailySummaries.length === 0
                        ? 'No daily summaries are available for this branch.'
                        : 'No daily summaries are available for the selected month.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
            </section>
          )}

          {activeSection === 'monthly-summary' && (
            <section
              id="accountant-cdj-monthly-summary-panel"
              role="tabpanel"
              aria-labelledby="accountant-cdj-monthly-summary-tab"
            >
              <ExpenseMonthlySummary
                entries={entries}
                isLoading={isLoadingEntries}
                error={entriesError}
                branchName={selectedBranch?.branch_name ?? ''}
              />
            </section>
          )}
        </>
      )}
    </section>
  )
}
