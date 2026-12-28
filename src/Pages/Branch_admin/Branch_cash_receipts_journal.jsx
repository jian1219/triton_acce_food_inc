import { useShownTab } from '../../lib/hiddenSections'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useConfirm } from '../../lib/ConfirmationContext'
import { Pencil, Trash2, X } from 'lucide-react'
import {
  createBranchCashReceiptsJournalEntry,
  deleteBranchCashReceiptsJournalEntry,
  listBranchDeposits,
  listBranchCashReceiptsJournalEntries,
  listBranchSalesTargets,
  updateBranchCashReceiptsJournalEntry
} from '../../lib/supabase'

const branchCashReceiptsJournalApi = {
  createBranchCashReceiptsJournalEntry,
  deleteBranchCashReceiptsJournalEntry,
  listBranchDeposits,
  listBranchSalesTargets,
  listBranchCashReceiptsJournalEntries,
  updateBranchCashReceiptsJournalEntry
}

const editableAmountFields = [
  { key: 'totalSales', label: 'Total sales' },
  { key: 'consigmentSales', label: 'Consignment sales' },
  { key: 'discount', label: 'Discount' },
  { key: 'returns', label: 'Returns' },
  { key: 'foodPanda', label: 'Foodpanda' },
  { key: 'gcash', label: 'GCash' },
  { key: 'creditableWithholdingTax', label: 'Creditable withholding tax' },
  { key: 'cashFloat', label: 'Cash float' },
  { key: 'expense', label: 'Expense' },
  { key: 'cashCount', label: 'Cash count' }
]

const entryFormSections = [
  {
    id: 'sales',
    title: 'Sales',
    fields: [
      { key: 'totalSales', label: 'Total sales', type: 'editable' },
      { key: 'consigmentSales', label: 'Consignment sales', type: 'editable' },
      { key: 'grossSales', label: 'Gross sales', type: 'calculated' },
      { key: 'discount', label: 'Discounts', type: 'editable' },
      { key: 'returns', label: 'Returns', type: 'editable' },
      { key: 'netSales', label: 'Net sales', type: 'calculated' }
    ]
  },
  {
    id: 'non-cash',
    title: 'Non Cash',
    fields: [
      { key: 'foodPanda', label: 'Foodpanda', type: 'editable' },
      { key: 'gcash', label: 'GCash', type: 'editable' },
      { key: 'totalNoncashSales', label: 'Total noncash sales', type: 'calculated' }
    ]
  },
  {
    id: '2307',
    title: '2307',
    fields: [
      { key: 'creditableWithholdingTax', label: 'Creditable withholding tax', type: 'editable' }
    ]
  },
  {
    id: 'cash-float',
    title: 'Cash Float',
    fields: [
      { key: 'cashFloat', label: 'Cash Float', type: 'editable' }
    ]
  },
  {
    id: 'expense',
    title: 'Expense',
    fields: [
      { key: 'expense', label: 'Expense', type: 'editable' }
    ]
  },
  {
    id: 'pos-vs-actual-cash',
    title: 'POS vs Actual Cash',
    fields: [
      { key: 'cashCount', label: 'Cash count', type: 'editable' },
      { key: 'difference', label: 'Difference', type: 'calculated' }
    ]
  }
]

// SI No. and Date stay pinned on the left while the other columns scroll (App.css).
const stickyColumnClass = { si_no: 'crj-sticky-si', date: 'crj-sticky-date' }

const journalColumns = [
  { key: 'si_no', label: 'SI No.', isText: true },
  { key: 'date', label: 'Date', isText: true },
  { key: 'day', label: 'Day', isText: true },
  { key: 'total_sales', label: 'Total sales' },
  { key: 'consigment_sales', label: 'Consignment sales' },
  { key: 'gross_sales', label: 'Gross sales' },
  { key: 'discount', label: 'Discount' },
  { key: 'returns', label: 'Returns' },
  { key: 'net_sales', label: 'Net sales' },
  { key: 'food_panda', label: 'Foodpanda' },
  { key: 'gcash', label: 'GCash' },
  { key: 'total_noncash_sales', label: 'Total noncash sales' },
  { key: 'creditable_withholding_tax', label: 'Creditable withholding tax' },
  { key: 'net_cash_sales', label: 'Net cash sales' },
  { key: 'cash_float', label: 'Cash float' },
  { key: 'cash_available', label: 'Cash available' },
  { key: 'expense', label: 'Expense' },
  { key: 'net_cash_available', label: 'Net cash available' },
  { key: 'cash_count', label: 'Cash count' },
  { key: 'difference', label: 'Difference' }
]

const journalTotalFields = [
  { key: 'total_sales', label: 'Total sales' },
  { key: 'consigment_sales', label: 'Consignment sales' },
  { key: 'gross_sales', label: 'Gross sales' },
  { key: 'discount', label: 'Discount' },
  { key: 'returns', label: 'Returns' },
  { key: 'net_sales', label: 'Net sales' },
  { key: 'food_panda', label: 'Foodpanda' },
  { key: 'gcash', label: 'GCash' },
  { key: 'expense', label: 'Expense' }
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

const getWeekday = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-US', {
  weekday: 'long'
})

const formatDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric'
})

const createEmptyEntry = () => ({
  siNo: '',
  date: getManilaDateKey(),
  totalSales: '',
  consigmentSales: '',
  discount: '',
  returns: '',
  foodPanda: '',
  gcash: '',
  creditableWithholdingTax: '',
  cashFloat: '',
  expense: '',
  cashCount: ''
})

const formatEditableAmount = (value) => {
  const amount = Number(value)
  return Number.isFinite(amount) && amount !== 0 ? amount.toFixed(2) : ''
}

const createFormFromEntry = (entry) => ({
  siNo: entry.si_no,
  date: entry.date,
  totalSales: formatEditableAmount(entry.total_sales),
  consigmentSales: formatEditableAmount(entry.consigment_sales),
  discount: formatEditableAmount(entry.discount),
  returns: formatEditableAmount(entry.returns),
  foodPanda: formatEditableAmount(entry.food_panda),
  gcash: formatEditableAmount(entry.gcash),
  creditableWithholdingTax: formatEditableAmount(entry.creditable_withholding_tax),
  cashFloat: formatEditableAmount(entry.cash_float),
  expense: formatEditableAmount(entry.expense),
  cashCount: formatEditableAmount(entry.cash_count)
})

const getPreviousDayDepositCashFloat = (date, deposits) => {
  if (!date) return ''
  const previousDate = new Date(`${date}T00:00:00.000Z`)
  if (!Number.isFinite(previousDate.getTime())) return ''
  previousDate.setUTCDate(previousDate.getUTCDate() - 1)
  const previousDateKey = previousDate.toISOString().slice(0, 10)
  const deposit = deposits.find((item) => item.date_deposit === previousDateKey)
  const amount = Number(deposit?.deposit_vs_cash_sales)
  return Number.isFinite(amount) && amount > 0 ? amount.toFixed(2) : ''
}

const listDepositEntries = (api, sessionToken) => {
  if (typeof api.listBranchDeposits !== 'function') {
    return Promise.resolve({
      data: null,
      error: new Error('Deposit data is unavailable for Cash Float auto-fill.')
    })
  }
  return api.listBranchDeposits(sessionToken)
}

const toCents = (value) => Math.round(Number(value) * 100)
const formatCurrency = (amount) => Number(amount).toLocaleString('en-PH', {
  style: 'currency',
  currency: 'PHP',
  minimumFractionDigits: 2
})
const formatPercent = (ratio) => new Intl.NumberFormat('en-PH', {
  style: 'percent',
  maximumFractionDigits: 0
}).format(Number(ratio))
const formatTargetRate = (ratio, targetSales) => {
  if (ratio !== null && ratio !== undefined) return formatPercent(ratio)
  if (targetSales === null || targetSales === undefined) return 'Target not set'
  return Number(targetSales) === 0 ? 'N/A (zero target)' : 'Waiting for journal entry'
}
const formatTargetAchieved = (amount, targetSales) => {
  if (amount !== null && amount !== undefined) return formatCurrency(amount)
  return targetSales === null || targetSales === undefined
    ? 'Target not set'
    : 'Waiting for journal entry'
}

const calculateAmounts = (form) => {
  const totalSales = toCents(form.totalSales)
  const consigmentSales = toCents(form.consigmentSales)
  const grossSales = totalSales - consigmentSales
  const discount = toCents(form.discount)
  const returns = toCents(form.returns)
  const netSales = grossSales - discount - returns
  const foodPanda = toCents(form.foodPanda)
  const gcash = toCents(form.gcash)
  const totalNoncashSales = foodPanda + gcash
  const creditableWithholdingTax = toCents(form.creditableWithholdingTax)
  const netCashSales = netSales - totalNoncashSales - creditableWithholdingTax
  const cashFloat = toCents(form.cashFloat)
  const cashAvailable = netCashSales + cashFloat
  const expense = toCents(form.expense)
  const netCashAvailable = cashAvailable - expense
  const cashCount = toCents(form.cashCount)

  return {
    grossSales,
    netSales,
    totalNoncashSales,
    netCashSales,
    cashAvailable,
    netCashAvailable,
    difference: cashCount - netCashAvailable
  }
}

export default function BranchCashReceiptsJournal({
  branchName = 'Branch',
  branchAdmin,
  api = branchCashReceiptsJournalApi,
  canManageTargets = false,
  canManageEntries = true,
  canDeleteEntries = false,
  canEditEntries = false
}) {
  const confirm = useConfirm()
  const canEditJournalEntries = canManageEntries || canEditEntries
  const sessionToken = branchAdmin?.session_token
  const [entries, setEntries] = useState([])
  const [targets, setTargets] = useState([])
  const [deposits, setDeposits] = useState([])
  const [form, setForm] = useState(createEmptyEntry)
  const [targetDate, setTargetDate] = useState(getManilaDateKey)
  const [targetSalesDraft, setTargetSalesDraft] = useState(null)
  const [editingEntryId, setEditingEntryId] = useState('')
  const [selectedEntryId, setSelectedEntryId] = useState('')
  const [selectedTargetId, setSelectedTargetId] = useState('')
  const [activePageSection, setActivePageSection] = useShownTab('crj', useState(
    canManageEntries ? 'entry' : 'journal'
  ))
  const [activeSection, setActiveSection] = useState(entryFormSections[0].id)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [deletingEntryId, setDeletingEntryId] = useState('')
  const [isSavingTarget, setIsSavingTarget] = useState(false)
  const [selectedMonth, setSelectedMonth] = useState(() => getManilaDateKey().slice(0, 7))
  const cashFloatManuallyEdited = useRef(false)
  const calculatedAmounts = useMemo(() => calculateAmounts(form), [form])
  const nextSiNo = useMemo(() => {
    const year = form.date.slice(0, 4)
    const highestSiNo = entries.reduce((highest, entry) => {
      const match = new RegExp(`^${year}-(\\d+)$`).exec(String(entry.si_no ?? ''))
      if (!match) return highest
      const currentSiNo = BigInt(match[1])
      return currentSiNo > highest ? currentSiNo : highest
    }, 2100n)
    return `${year}-${highestSiNo + 1n}`
  }, [entries, form.date])
  const selectedFormSection = entryFormSections.find((section) => section.id === activeSection)
    ?? entryFormSections[0]
  const visibleEntries = useMemo(() => entries.filter(
    (entry) => entry.date?.slice(0, 7) === selectedMonth
  ), [entries, selectedMonth])
  const visibleEntryTotals = useMemo(
    () => journalTotalFields.map(({ key, label }) => ({
      label,
      amountCents: visibleEntries.reduce((total, entry) => total + toCents(entry[key]), 0)
    })),
    [visibleEntries]
  )
  const visibleTargets = useMemo(() => targets.filter(
    (target) => target.date?.slice(0, 7) === selectedMonth
  ), [targets, selectedMonth])
  const targetForSelectedDate = targets.reduce((latestTarget, target) => {
    if (target.date > targetDate || target.target_sales === null || target.target_sales === undefined) {
      return latestTarget
    }
    return !latestTarget || target.date > latestTarget.date ? target : latestTarget
  }, null)
  const targetSalesValue = targetSalesDraft ?? (
    targetForSelectedDate?.target_sales === null || targetForSelectedDate?.target_sales === undefined
      ? ''
      : Number(targetForSelectedDate.target_sales).toFixed(2)
  )

  useEffect(() => {
    let isCurrent = true

    const loadEntries = async () => {
      if (!sessionToken) {
        setError('Your Branch Admin session is missing. Sign out and sign in again to continue.')
        setStatus('error')
        return
      }

      const [entriesResult, targetsResult, depositsResult] = await Promise.all([
        api.listBranchCashReceiptsJournalEntries(sessionToken),
        api.listBranchSalesTargets(sessionToken),
        listDepositEntries(api, sessionToken)
      ])
      if (!isCurrent) return
      if (entriesResult.error || targetsResult.error) {
        setError(entriesResult.error?.message ?? targetsResult.error.message)
        setStatus('error')
        return
      }

      setEntries(entriesResult.data ?? [])
      setTargets(targetsResult.data ?? [])
      setDeposits(depositsResult.data ?? [])
      setForm((current) => (
        cashFloatManuallyEdited.current
          ? current
          : {
              ...current,
              cashFloat: getPreviousDayDepositCashFloat(current.date, depositsResult.data ?? [])
            }
      ))
      setError(
        depositsResult.error
          ? `Cash Float auto-fill is unavailable: ${depositsResult.error.message}`
          : ''
      )
      setStatus('ready')
    }

    loadEntries()
    return () => {
      isCurrent = false
    }
  }, [api, sessionToken])

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (deletingEntryId) {
      setError('Wait for the journal entry deletion to finish before saving.')
      return
    }
    setError('')
    setMessage('')

    const amounts = Object.fromEntries(
      editableAmountFields.map(({ key }) => [key, Number(form[key])])
    )
    if (Object.values(amounts).some((amount) => !Number.isFinite(amount) || amount < 0)) {
      setError('Enter valid amounts of zero or greater.')
      return
    }
    if (Object.values(amounts).some((amount) =>
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001
    )) {
      setError('Amounts can have up to two decimal places.')
      return
    }

    setIsSaving(true)
    const entry = {
      ...amounts,
      date: form.date,
      siNo: form.siNo || null
    }
    const saveResult = editingEntryId
      ? await api.updateBranchCashReceiptsJournalEntry(sessionToken, editingEntryId, entry)
      : await api.createBranchCashReceiptsJournalEntry(sessionToken, entry)
    const { data: savedSiNo, error: saveError } = saveResult
    if (saveError) {
      setError(saveError.message)
      setIsSaving(false)
      return
    }

    const [entriesResult, targetsResult, depositsResult] = await Promise.all([
      api.listBranchCashReceiptsJournalEntries(sessionToken),
      api.listBranchSalesTargets(sessionToken),
      listDepositEntries(api, sessionToken)
    ])
    setIsSaving(false)
    if (entriesResult.error || targetsResult.error) {
      const refreshError = entriesResult.error ?? targetsResult.error
      setError(`Entry ${editingEntryId ? 'updated' : 'saved'}, but the journal or targets could not refresh: ${refreshError.message}`)
      setStatus('error')
      return
    }

    setEntries(entriesResult.data ?? [])
    setTargets(targetsResult.data ?? [])
    setDeposits(depositsResult.data ?? [])
    setSelectedMonth(form.date.slice(0, 7))
    setEditingEntryId('')
    cashFloatManuallyEdited.current = false
    const emptyEntry = createEmptyEntry()
    setForm({
      ...emptyEntry,
      cashFloat: getPreviousDayDepositCashFloat(emptyEntry.date, depositsResult.data ?? [])
    })
    setStatus('ready')
    if (!canManageEntries && editingEntryId) setActivePageSection('journal')
    setError(
      depositsResult.error
        ? `Entry ${editingEntryId ? 'updated' : 'saved'}, but Cash Float auto-fill could not refresh: ${depositsResult.error.message}`
        : ''
    )
    setMessage(`Cash receipts journal entry SI No. ${savedSiNo} ${editingEntryId ? 'updated' : 'saved'}.`)
  }

  const handleEdit = (entry) => {
    cashFloatManuallyEdited.current = true
    setEditingEntryId(entry.id)
    if (canManageEntries) setActivePageSection('entry')
    setForm(createFormFromEntry(entry))
    setSelectedMonth(entry.date.slice(0, 7))
    setActiveSection('sales')
    setError('')
    setMessage(`Editing SI No. ${entry.si_no}.`)
  }

  const cancelEdit = () => {
    cashFloatManuallyEdited.current = false
    setEditingEntryId('')
    const emptyEntry = createEmptyEntry()
    setForm({
      ...emptyEntry,
      cashFloat: getPreviousDayDepositCashFloat(emptyEntry.date, deposits)
    })
    setError('')
    setMessage('')
    if (!canManageEntries) setActivePageSection('journal')
  }

  const handleDelete = async (entry) => {
    if (!await confirm({
      title: 'Delete this Cash Receipts Journal entry?',
      message: `Delete Cash Receipts Journal entry SI No. ${entry.si_no}? This cannot be undone.`,
      confirmLabel: 'Delete'
    })) {
      return
    }
    if (typeof api.deleteBranchCashReceiptsJournalEntry !== 'function') {
      setError('Deleting Cash Receipts Journal entries is not available for this account.')
      setMessage('')
      return
    }

    setError('')
    setMessage('')
    setDeletingEntryId(entry.id)
    const { error: deleteError } = await api.deleteBranchCashReceiptsJournalEntry(sessionToken, entry.id)
    if (deleteError) {
      setError(deleteError.message)
      setDeletingEntryId('')
      return
    }

    const [entriesResult, targetsResult] = await Promise.all([
      api.listBranchCashReceiptsJournalEntries(sessionToken),
      api.listBranchSalesTargets(sessionToken)
    ])
    setDeletingEntryId('')
    setSelectedEntryId((current) => current === entry.id ? '' : current)
    if (editingEntryId === entry.id) cancelEdit()

    if (entriesResult.error || targetsResult.error) {
      setEntries((current) => current.filter((item) => item.id !== entry.id))
      if (targetsResult.data) setTargets(targetsResult.data)
      const refreshError = entriesResult.error ?? targetsResult.error
      setError(`SI No. ${entry.si_no} was deleted, but the journal or targets could not refresh: ${refreshError.message}`)
      setStatus('error')
      return
    }

    setEntries(entriesResult.data ?? [])
    setTargets(targetsResult.data ?? [])
    setStatus('ready')
    setMessage(`Cash receipts journal entry SI No. ${entry.si_no} deleted.`)
  }

  const handleTargetSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')

    const targetSales = Number(targetSalesValue)
    if (!targetDate || !Number.isFinite(targetSales) || targetSales < 0) {
      setError('Enter a target date and a target sales amount of zero or greater.')
      return
    }
    if (Math.abs(targetSales * 100 - Math.round(targetSales * 100)) > 0.000001) {
      setError('Target sales can have up to two decimal places.')
      return
    }
    if (typeof api.setBranchSalesTarget !== 'function') {
      setError('Saving sales targets is not available for this account.')
      return
    }

    setIsSavingTarget(true)
    const saveResult = await api.setBranchSalesTarget(sessionToken, targetDate, targetSales)
    if (saveResult.error) {
      setError(saveResult.error.message)
      setIsSavingTarget(false)
      return
    }

    const targetsResult = await api.listBranchSalesTargets(sessionToken)
    setIsSavingTarget(false)
    if (targetsResult.error) {
      setError(`Target saved, but target data could not refresh: ${targetsResult.error.message}`)
      setStatus('error')
      return
    }

    setTargets(targetsResult.data ?? [])
    setTargetSalesDraft(null)
    setSelectedMonth(targetDate.slice(0, 7))
    setStatus('ready')
    setMessage(
      `Daily target ${formatCurrency(targetSales)} applies to ${branchName} starting ${formatDate(targetDate)}.`
    )
  }

  return (
    <section className="branch-cdj-page">
      <header className="branch-cash-advance-header">
        <div>
          <p className="employee-info-eyebrow">{branchName}</p>
          <h3>Cash Receipts Journal</h3>
          <p className="employee-info-description">
            {canManageEntries
              ? 'Record daily sales, cash availability, and cash count for this branch.'
              : 'Review journal entries and sales targets for this branch.'}
          </p>
        </div>
      </header>

      <div
        className="accountant-inventory-tabs crj-page-tabs"
        role="tablist"
        aria-label="Cash Receipts Journal sections"
      >
        {canManageEntries && (
          <button
            data-part="crj#entry"
            type="button"
            id="cash-receipt-entry-tab"
            className={`accountant-inventory-tab${activePageSection === 'entry' ? ' active' : ''}`}
            role="tab"
            aria-selected={activePageSection === 'entry'}
            aria-controls="cash-receipt-entry-panel"
            onClick={() => setActivePageSection('entry')}
          >
            Cash Receipt entry
          </button>
        )}
        <button
          data-part="crj#journal"
          type="button"
          id="cash-receipts-journal-entries-tab"
          className={`accountant-inventory-tab${activePageSection === 'journal' ? ' active' : ''}`}
          role="tab"
          aria-selected={activePageSection === 'journal'}
          aria-controls="cash-receipts-journal-entries-panel"
          onClick={() => setActivePageSection('journal')}
        >
          Journal Entries
        </button>
        <button
          data-part="crj#targets"
          type="button"
          id="cash-receipts-targets-tab"
          className={`accountant-inventory-tab${activePageSection === 'targets' ? ' active' : ''}`}
          role="tab"
          aria-selected={activePageSection === 'targets'}
          aria-controls="cash-receipts-targets-panel"
          onClick={() => setActivePageSection('targets')}
        >
          Targets
        </button>
      </div>

      {status === 'loading' && (
        <p className="cash-advance-message" role="status">Loading Cash Receipts Journal…</p>
      )}
      {!(canEditEntries && !canManageEntries && editingEntryId) && error && (
        <p className="cash-advance-message error" role="alert">{error}</p>
      )}
      {!(canEditEntries && !canManageEntries && editingEntryId) && message && (
        <p className="cash-advance-message" role="status">{message}</p>
      )}

      {(canManageEntries || (canEditEntries && Boolean(editingEntryId))) && (
        <div
          id="cash-receipt-entry-panel"
          className={canManageEntries ? 'accountant-inventory-panel' : 'accountant-crj-edit-backdrop'}
          role={canManageEntries ? 'tabpanel' : undefined}
          aria-labelledby={canManageEntries ? 'cash-receipt-entry-tab' : undefined}
          hidden={canManageEntries && activePageSection !== 'entry'}
        >
          <form
            className={`branch-cdj-form crj-entry-form fm-theme${canManageEntries ? ' fm-card' : ' accountant-crj-edit-dialog'}`}
            role={canManageEntries ? undefined : 'dialog'}
            aria-modal={canManageEntries ? undefined : 'true'}
            aria-labelledby={canManageEntries ? undefined : 'accountant-crj-edit-title'}
            onKeyDown={(event) => {
              if (!canManageEntries && event.key === 'Escape' && !isSaving) cancelEdit()
            }}
            onSubmit={handleSubmit}
          >
        {!canManageEntries && (
          <header className="accountant-crj-edit-heading">
            <div>
              <p className="employee-info-eyebrow">{branchName}</p>
              <h4 id="accountant-crj-edit-title">Edit Cash Receipts Journal Entry</h4>
            </div>
            <button
              type="button"
              className="accountant-cdj-edit-close"
              aria-label="Close Cash Receipts Journal edit dialog"
              onClick={cancelEdit}
              disabled={isSaving}
              autoFocus
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
        )}
        {!canManageEntries && error && <p className="cash-advance-message error" role="alert">{error}</p>}
        {!canManageEntries && message && <p className="cash-advance-message" role="status">{message}</p>}
        <div className="crj-section-tabs" role="group" aria-label="Cash receipts entry sections">
          {entryFormSections.map((section) => (
            <button
              type="button"
              className="crj-section-tab"
              key={section.id}
              aria-pressed={activeSection === section.id}
              onClick={() => setActiveSection(section.id)}
            >
              {section.title}
            </button>
          ))}
        </div>
        <fieldset
          className="crj-form-section"
          key={selectedFormSection.id}
          aria-label={selectedFormSection.title}
        >
          <legend>{selectedFormSection.title}</legend>
          {selectedFormSection.id === 'sales' && (
            <div className="crj-sales-summary" aria-label="Receipt details">
              <label className="branch-cdj-field crj-si-no-field">
                <span>SI No.</span>
                <input
                  type="text"
                  maxLength={64}
                  value={form.siNo || nextSiNo}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    siNo: event.target.value
                  }))}
                  required
                />
              </label>
              <label className="branch-cdj-field">
                <span>Date</span>
                <input
                  type="date"
                  value={form.date}
                  onChange={(event) => {
                    const date = event.target.value
                    cashFloatManuallyEdited.current = false
                    setForm((current) => ({
                      ...current,
                      date,
                      cashFloat: getPreviousDayDepositCashFloat(date, deposits)
                    }))
                  }}
                  required
                />
              </label>
              <div>
                <span>Day</span>
                <strong>{getWeekday(form.date)}</strong>
              </div>
            </div>
          )}
          <div className={`crj-form-section-grid${selectedFormSection.id === 'sales'
            ? ' crj-form-section-grid-sales'
            : ''}`}
          >
            {selectedFormSection.fields.map((field) => (
              field.type === 'calculated' ? (
                <div className="crj-calculated-field" key={field.key}>
                  <span>{field.label}</span>
                  <strong>{formatCurrency(calculatedAmounts[field.key] / 100)}</strong>
                </div>
              ) : (
                <label className="branch-cdj-field" key={field.key}>
                  <span>{field.label}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={form[field.key]}
                    onChange={(event) => {
                      if (field.key === 'cashFloat') cashFloatManuallyEdited.current = true
                      setForm((current) => ({
                        ...current,
                        [field.key]: event.target.value
                      }))
                    }}
                  />
                </label>
              )
            ))}
          </div>
        </fieldset>

        <button type="submit" disabled={isSaving || Boolean(deletingEntryId) || status !== 'ready'}>
          {isSaving ? 'Saving…' : editingEntryId ? 'Save Changes' : 'Save Entry'}
        </button>
        {editingEntryId && (
          <button
            type="button"
            className="crj-cancel-button"
            onClick={cancelEdit}
            disabled={isSaving || Boolean(deletingEntryId)}
          >
            Cancel
          </button>
        )}
          </form>
        </div>
      )}

      <div
        id="cash-receipts-journal-entries-panel"
        className="accountant-inventory-panel"
        role="tabpanel"
        aria-labelledby="cash-receipts-journal-entries-tab"
        hidden={activePageSection !== 'journal'}
      >
        <div className="cash-advance-history-heading">
          <div>
            <h4>Journal entries</h4>
            <p>{visibleEntries.length} {visibleEntries.length === 1 ? 'entry' : 'entries'} shown</p>
          </div>
          <label className="cash-advance-month-control">
            <span>Journal month</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(event) => setSelectedMonth(event.target.value)}
            />
          </label>
        </div>
        {status === 'ready' && (
          <div className="crj-journal-total-grid" aria-label="Totals for shown journal entries">
            {visibleEntryTotals.map(({ label, amountCents }) => (
              <div className="crj-journal-total" key={label}>
                <span>{label}</span>
                <strong>{formatCurrency(amountCents / 100)}</strong>
              </div>
            ))}
          </div>
        )}
        <div
          className="cash-advance-table-wrap"
          role="region"
          aria-label="Cash Receipts Journal entries"
          tabIndex="0"
        >
          <table className="cash-advance-table branch-cdj-table branch-crj-table">
            <thead>
              <tr>
                {journalColumns.map(({ key, label }) => <th key={key} className={stickyColumnClass[key]}>{label}</th>)}
                {canEditJournalEntries && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {visibleEntries.map((entry) => (
                <tr
                  key={entry.id}
                  className={`branch-crj-journal-row${selectedEntryId === entry.id ? ' is-selected' : ''}`}
                  aria-selected={selectedEntryId === entry.id}
                  tabIndex={0}
                  onClick={() => setSelectedEntryId(entry.id)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setSelectedEntryId(entry.id)
                    }
                  }}
                >
                  {journalColumns.map(({ key, isText }) => (
                    <td key={key} className={stickyColumnClass[key]}>
                      {isText ? entry[key] : formatCurrency(entry[key])}
                    </td>
                  ))}
                  {canEditJournalEntries && (
                    <td>
                      <button
                        type="button"
                        className="crj-edit-button"
                        onClick={() => handleEdit(entry)}
                        disabled={isSaving || Boolean(deletingEntryId)}
                        aria-label={`Edit Cash Receipts Journal entry SI No. ${entry.si_no}`}
                        title="Edit journal entry"
                      >
                        <Pencil size={14} aria-hidden="true" />
                      </button>
                      {canDeleteEntries && (
                        <button
                          type="button"
                          className="crj-delete-button"
                          onClick={() => handleDelete(entry)}
                          disabled={isSaving || Boolean(deletingEntryId)}
                          aria-label={`${deletingEntryId === entry.id ? 'Deleting' : 'Delete'} Cash Receipts Journal entry SI No. ${entry.si_no}`}
                          title={deletingEntryId === entry.id ? 'Deleting journal entry' : 'Delete journal entry'}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {status === 'ready' && visibleEntries.length === 0 && (
                <tr>
                  <td className="employee-empty-state" colSpan={journalColumns.length + Number(canEditJournalEntries)}>
                    No cash receipts entries for the selected month.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div
        id="cash-receipts-targets-panel"
        className="accountant-inventory-panel"
        role="tabpanel"
        aria-labelledby="cash-receipts-targets-tab"
        hidden={activePageSection !== 'targets'}
      >
        {canManageTargets && (
          <form className="crj-target-form fm-theme fm-card" onSubmit={handleTargetSubmit}>
            <label className="branch-cdj-field">
              <span>Target date</span>
              <input
                type="date"
                value={targetDate}
                onChange={(event) => {
                  setTargetDate(event.target.value)
                  setTargetSalesDraft(null)
                }}
                required
              />
            </label>
            <label className="branch-cdj-field">
              <span>Target sales</span>
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={targetSalesValue}
                onChange={(event) => setTargetSalesDraft(event.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={isSavingTarget || status !== 'ready'}>
              {isSavingTarget ? 'Saving…' : 'Save Daily Target'}
            </button>
            <p className="crj-target-note">
              This amount applies every day starting on the selected date. Past target dates stay unchanged,
              and future journal dates inherit it automatically.
            </p>
          </form>
        )}

        <div className="cash-advance-history-heading">
          <div>
            <h4>Sales targets</h4>
            <p>{visibleTargets.length} {visibleTargets.length === 1 ? 'target' : 'targets'} shown</p>
            <p>TAFI Admin enters each daily target; actual sales comes from Gross Sales on the matching journal date.</p>
          </div>
          <label className="cash-advance-month-control">
            <span>Target month</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(event) => setSelectedMonth(event.target.value)}
            />
          </label>
        </div>
        <div
          className="cash-advance-table-wrap"
          role="region"
          aria-label="Sales targets"
          tabIndex="0"
        >
          <table className="cash-advance-table crj-target-table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Target sales</th>
                <th scope="col">Total gross sales</th>
                <th scope="col">Target vs achieved</th>
                <th scope="col">Target vs achievement rate</th>
                <th scope="col">Sales variance percentage</th>
              </tr>
            </thead>
            <tbody>
              {visibleTargets.map((target) => (
                <tr
                  key={target.id}
                  className={`crj-target-row${selectedTargetId === target.id ? ' is-selected' : ''}`}
                  aria-selected={selectedTargetId === target.id}
                  tabIndex={0}
                  onClick={() => setSelectedTargetId(target.id)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setSelectedTargetId(target.id)
                    }
                  }}
                >
                  <td>{formatDate(target.date)}</td>
                  <td>
                    {target.target_sales === null || target.target_sales === undefined
                      ? 'Not set'
                      : formatCurrency(target.target_sales)}
                  </td>
                  <td>
                    {target.total_gross_sales === null || target.total_gross_sales === undefined
                      ? 'Waiting for journal entry'
                      : formatCurrency(target.total_gross_sales)}
                  </td>
                  <td>
                    {formatTargetAchieved(target.target_vs_achieved, target.target_sales)}
                  </td>
                  <td>
                    {formatTargetRate(target.target_vs_achievement_rate, target.target_sales)}
                  </td>
                  <td>
                    {formatTargetRate(target.sales_variance_percentage, target.target_sales)}
                  </td>
                </tr>
              ))}
              {status === 'ready' && visibleTargets.length === 0 && (
                <tr>
                  <td className="employee-empty-state" colSpan="6">
                    {canManageTargets
                      ? 'No targets or Cash Receipts Journal entries for this month. Use the form above to set a target for any date.'
                      : 'No sales targets or Cash Receipts Journal entries for this month.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
