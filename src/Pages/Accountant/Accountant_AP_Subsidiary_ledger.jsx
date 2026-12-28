import { useShownTab } from '../../lib/hiddenSections'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Banknote, Building2, ReceiptText, Contact, FileText, Landmark, Pencil, Smartphone, StickyNote, Trash2, X } from 'lucide-react'
import { useConfirm } from '../../lib/ConfirmationContext'
import FormModal from '../../components/FormModal'
import {
  createAccountantAPSupplier,
  deleteAccountantAPSupplier,
  listAccountantAPSubsidiaryLedger,
  listAccountantAPSuppliers,
  saveAccountantAPSubsidiaryLedgerEntry,
  updateAccountantAPSupplier
} from '../../lib/supabase'

const ledgerFields = [
  { name: 'delivery_date', label: 'Delivery Date', type: 'date' },
  { name: 'po_no', label: 'PO No.' },
  { name: 'dv_no', label: 'DV No.' },
  { name: 'coverage_period', label: 'Coverage Period' },
  { name: 'billing_invoice', label: 'Billing / Invoice' },
  { name: 'description', label: 'Description', multiline: true },
  { name: 'terms', label: 'Terms' },
  { name: 'amount', label: 'Amount', type: 'number' },
  { name: 'discount', label: 'Discount', type: 'number' },
  { name: 'wth', label: 'WTH', type: 'number' },
  { name: 'net_amount', label: 'Net Amount', type: 'number' },
  { name: 'payment_made', label: 'Payment Made', type: 'number' },
  { name: 'check_no', label: 'Check No.' },
  { name: 'check_date', label: 'Check Date' },
  { name: 'invoice_no_ref_no', label: 'Invoice No. / Ref No.' },
  { name: 'date_payment', label: 'Date of Payment', type: 'date' },
  { name: 'balance_due', label: 'Balance Due', type: 'number' },
  { name: 'remarks', label: 'Remarks', multiline: true }
]

const statuses = [
  { value: 'preparing_check', label: 'Preparing check' },
  { value: 'paid', label: 'Paid' },
  { value: 'check_for_pick_up', label: 'Check for pick up' }
]

const createEmptyEntry = () => ({
  delivery_date: '',
  po_no: '',
  dv_no: '',
  coverage_period: '',
  billing_invoice: '',
  description: '',
  payee_supplier_name: '',
  terms: '',
  amount: '',
  discount: '',
  wth: '',
  net_amount: '',
  payment_made: '',
  check_no: '',
  check_date: '',
  invoice_no_ref_no: '',
  date_payment: '',
  balance_due: '',
  status: statuses[0].value,
  remarks: ''
})

const supplierFields = [
  { name: 'supplier_name', label: 'Supplier Name', required: true },
  { name: 'contact_person', label: 'Contact Person' },
  { name: 'contact_no', label: 'Contact No.' },
  { name: 'address', label: 'Address', multiline: true },
  { name: 'product_category', label: 'Product Category' },
  { name: 'payment_terms', label: 'Mode of Payment', options: ['Cash', 'GCash', 'Cheque'] },
  { name: 'tin', label: 'TIN' },
  { name: 'bank_details', label: 'Bank Details', multiline: true },
  { name: 'credit_limit', label: 'Credit Limit', type: 'number' },
  { name: 'delivery_lead_time', label: 'Delivery Lead Time' },
  { name: 'terms', label: 'Terms' },
  { name: 'notes', label: 'Notes', multiline: true }
]

// The supplier ID is an internal code, so the masterlist table does not show it.
const supplierColumns = supplierFields

const createEmptySupplier = () => Object.fromEntries(
  supplierFields.map(({ name }) => [name, ''])
)

const validateSupplier = (supplier) => {
  if (!supplier.supplier_name.trim()) return 'Supplier name is required.'

  if (supplier.credit_limit) {
    const creditLimit = Number(supplier.credit_limit)
    if (!Number.isFinite(creditLimit) || creditLimit < 0 || !/^\d+(\.\d{1,2})?$/.test(String(supplier.credit_limit))) {
      return 'Credit Limit must be a non-negative amount with up to two decimal places.'
    }
  }

  return ''
}

const normalizeSupplier = (supplier) => ({
  ...supplier,
  supplier_name: supplier.supplier_name.trim(),
  credit_limit: supplier.credit_limit === '' ||
    supplier.credit_limit === null ||
    supplier.credit_limit === undefined
    ? null
    : Number(supplier.credit_limit)
})

const getStatusLabel = (value) => statuses.find((status) => status.value === value)?.label ?? value
const getAutomaticStatus = (entry) => {
  const hasBillingInvoice = Boolean(entry.billing_invoice?.trim())
  const hasCheckNumber = Boolean(entry.check_no?.trim())
  const hasInvoiceReference = Boolean(entry.invoice_no_ref_no?.trim())

  if (hasBillingInvoice && hasCheckNumber && hasInvoiceReference) return 'paid'
  if (hasBillingInvoice && hasCheckNumber) return 'check_for_pick_up'
  return 'preparing_check'
}
const formatAmount = (value) => value === null || value === '' || value === undefined
  ? '—'
  : Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const formatPeso = (value) => `₱${formatAmount(value || 0)}`

// '2026-06-20' → '20-Jun-26', like the printed AP Listing. Other text is shown as typed.
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const formatListingDate = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '')
  if (!match) return value || '—'
  return `${Number(match[3])}-${SHORT_MONTHS[Number(match[2]) - 1]}-${match[1].slice(2)}`
}
const monthTitle = (monthKey) => {
  const [year, month] = monthKey.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
}
const sumOf = (rows, field) => rows.reduce((total, row) => total + (Number(row[field]) || 0), 0)
const ledgerTotals = (rows) => ({
  amount: sumOf(rows, 'amount'),
  discount: sumOf(rows, 'discount'),
  wth: sumOf(rows, 'wth'),
  net_amount: sumOf(rows, 'net_amount'),
  payment_made: sumOf(rows, 'payment_made'),
  balance_due: sumOf(rows, 'balance_due')
})
const STATUS_FILTERS = [{ value: 'all', label: 'All' }, ...statuses]

const PAYMENT_MODES = [
  { value: 'Cash', icon: Banknote, hint: 'Paid in cash' },
  { value: 'GCash', icon: Smartphone, hint: 'Sent through GCash' },
  { value: 'Cheque', icon: FileText, hint: 'Paid by cheque' }
]

const SUPPLIER_SECTIONS = [
  { title: 'Supplier', icon: Building2, fields: ['supplier_name', 'product_category', 'tin'] },
  { title: 'Contact', icon: Contact, fields: ['contact_person', 'contact_no', 'address'] },
  { title: 'Payment', icon: Landmark, fields: ['payment_terms', 'credit_limit', 'terms', 'delivery_lead_time', 'bank_details'] },
  { title: 'Notes', icon: StickyNote, fields: ['notes'] }
]

const SUPPLIER_PLACEHOLDER = {
  supplier_name: 'e.g. Butuan Fresh Seafood Trading',
  product_category: 'e.g. Seafood, Packaging',
  tin: '000-000-000-000',
  contact_person: 'Full name',
  contact_no: '09XX XXX XXXX',
  address: 'Street, barangay, city',
  credit_limit: '0.00',
  terms: 'e.g. 30 days',
  delivery_lead_time: 'e.g. 2 days',
  bank_details: 'Bank, account name and number',
  notes: 'Anything else to remember about this supplier'
}

// Add / edit supplier, as a popup over the masterlist.
function SupplierFormModal({ isEditing, form, setForm, error, saving, onSubmit, onClose }) {
  const firstFieldRef = useRef(null)
  const fieldsByName = Object.fromEntries(supplierFields.map((field) => [field.name, field]))
  const setValue = (name, value) => setForm((current) => ({ ...current, [name]: value }))

  const closeRef = useRef(onClose)
  const savingRef = useRef(saving)
  useEffect(() => {
    closeRef.current = onClose
    savingRef.current = saving
  })

  // Once on open: focus the name, stop the page behind from scrolling, Escape closes.
  useEffect(() => {
    firstFieldRef.current?.focus()
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    const onKey = (event) => {
      if (event.key === 'Escape' && !savingRef.current) closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const renderField = (name) => {
    const { label, type = 'text', multiline, required } = fieldsByName[name]
    if (name === 'payment_terms') {
      const legacy = form.payment_terms && !PAYMENT_MODES.some((mode) => mode.value === form.payment_terms)
      return (
        <fieldset className="ap-supplier-modal-field wide" key={name}>
          <legend>{label}</legend>
          <div className="ap-supplier-modal-modes" role="radiogroup" aria-label={label}>
            {PAYMENT_MODES.map(({ value, icon: Icon, hint }) => {
              const selected = form.payment_terms === value
              return (
                <button
                  type="button"
                  key={value}
                  role="radio"
                  aria-checked={selected}
                  className={`ap-supplier-modal-mode${selected ? ' selected' : ''}`}
                  onClick={() => setValue('payment_terms', selected ? '' : value)}
                >
                  <Icon size={20} aria-hidden="true" />
                  <strong>{value}</strong>
                  <small>{hint}</small>
                </button>
              )
            })}
          </div>
          {legacy && (
            <p className="ap-supplier-modal-note">Saved before as “{form.payment_terms}”. Choose Cash, GCash or Cheque to update it.</p>
          )}
        </fieldset>
      )
    }
    const common = {
      id: `ap-supplier-${name}`,
      required,
      value: form[name],
      placeholder: SUPPLIER_PLACEHOLDER[name],
      onChange: (event) => setValue(name, event.target.value),
      ref: name === 'supplier_name' ? firstFieldRef : undefined
    }
    return (
      <div className={`ap-supplier-modal-field${multiline ? ' wide' : ''}`} key={name}>
        <label htmlFor={common.id}>
          {label}{required && <span className="ap-supplier-modal-required" aria-hidden="true"> *</span>}
        </label>
        {multiline
          ? <textarea rows="2" {...common} />
          : <input type={type} min={type === 'number' ? '0' : undefined} step={type === 'number' ? '0.01' : undefined}
            inputMode={type === 'number' ? 'decimal' : undefined} {...common} />}
      </div>
    )
  }

  return (
    <div className="ap-supplier-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !saving && onClose()}>
      <form className="ap-supplier-modal" onSubmit={onSubmit} role="dialog" aria-modal="true" aria-labelledby="ap-supplier-modal-title">
        <header className="ap-supplier-modal-header">
          <span className="ap-supplier-modal-badge" aria-hidden="true"><Building2 size={22} /></span>
          <div>
            <h3 id="ap-supplier-modal-title">{isEditing ? 'Edit supplier' : 'Add supplier'}</h3>
            <p>{isEditing ? 'Update the details in the masterlist.' : 'Add a new supplier to the masterlist. Only the name is required.'}</p>
          </div>
          <button type="button" className="ap-supplier-modal-close" onClick={onClose} disabled={saving} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="ap-supplier-modal-body">
          {error && <p className="ap-ledger-alert" role="alert">{error}</p>}
          {SUPPLIER_SECTIONS.map(({ title, icon: Icon, fields }) => (
            <section className="ap-supplier-modal-section" key={title}>
              <h4><Icon size={15} aria-hidden="true" /> {title}</h4>
              <div className="ap-supplier-modal-grid">{fields.map(renderField)}</div>
            </section>
          ))}
        </div>

        <footer className="ap-supplier-modal-footer">
          <button type="button" className="ap-ledger-secondary-button" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="ap-ledger-primary-button" disabled={saving}>
            {saving ? 'Saving…' : isEditing ? 'Update supplier' : 'Save supplier'}
          </button>
        </footer>
      </form>
    </div>
  )
}

// A month's (or all months') total under the AP Listing, lined up with the amount columns.
function TotalRow({ label, totals, readOnly, grand = false }) {
  return (
    <tr className={`ap-listing-total-row${grand ? ' grand' : ''}`}>
      <th scope="row" colSpan={8}>{label}</th>
      <td className="ap-ledger-amount">{formatAmount(totals.amount)}</td>
      <td className="ap-ledger-amount">{totals.discount ? formatAmount(totals.discount) : '—'}</td>
      <td className="ap-ledger-amount">{totals.wth ? formatAmount(totals.wth) : '—'}</td>
      <td className="ap-ledger-amount">{formatAmount(totals.net_amount)}</td>
      <td className="ap-ledger-amount">{formatAmount(totals.payment_made)}</td>
      <td colSpan={4} />
      <td className="ap-ledger-amount">{totals.balance_due ? formatAmount(totals.balance_due) : '—'}</td>
      <td colSpan={readOnly ? 2 : 3} />
    </tr>
  )
}

export default function AccountantAPSubsidiaryLedger({
  sessionToken,
  listEntries = listAccountantAPSubsidiaryLedger,
  saveEntry = saveAccountantAPSubsidiaryLedgerEntry,
  deleteEntry = null,
  sessionRoleLabel = 'Accountant',
  readOnly = false,
  listSuppliers = listAccountantAPSuppliers,
  createSupplier = createAccountantAPSupplier,
  updateSupplier = updateAccountantAPSupplier,
  deleteSupplier = deleteAccountantAPSupplier
}) {
  const confirm = useConfirm()
  const [entries, setEntries] = useState([])
  const [form, setForm] = useState(createEmptyEntry)
  const [supplierRecords, setSupplierRecords] = useState([])
  const [supplierForm, setSupplierForm] = useState(createEmptySupplier)
  const [editingId, setEditingId] = useState('')
  const [editingSupplierId, setEditingSupplierId] = useState('')
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [isSupplierFormOpen, setIsSupplierFormOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingSuppliers, setIsLoadingSuppliers] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isSavingSupplier, setIsSavingSupplier] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [deletingSupplierId, setDeletingSupplierId] = useState('')
  const [error, setError] = useState('')
  const [supplierError, setSupplierError] = useState('')
  const [message, setMessage] = useState('')
  const [supplierMessage, setSupplierMessage] = useState('')
  const [activeSection, setActiveSection] = useShownTab('ap-ledger', useState('ap_listing'))
  // All months by default: the listing is grouped by month with a total under each.
  const [selectedMonth, setSelectedMonth] = useState('')

  const suppliers = useMemo(() => [...new Set([
    ...supplierRecords.map(({ supplier_name: name }) => name),
    ...entries.map(({ payee_supplier_name: name }) => name).filter(Boolean)
  ])].filter(Boolean).sort((a, b) => a.localeCompare(b)), [entries, supplierRecords])
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')
  const monthEntries = useMemo(
    () => selectedMonth
      ? entries.filter((entry) => entry.delivery_date?.startsWith(selectedMonth))
      : entries,
    [entries, selectedMonth]
  )
  const filteredEntries = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return monthEntries
      .filter((entry) => statusFilter === 'all' || entry.status === statusFilter)
      .filter((entry) => {
        if (!words.length) return true
        const text = [
          entry.payee_supplier_name, entry.billing_invoice, entry.description, entry.po_no, entry.dv_no,
          entry.check_no, entry.invoice_no_ref_no, entry.coverage_period, entry.remarks
        ].filter(Boolean).join(' ').toLowerCase()
        return words.every((word) => text.includes(word))
      })
      .sort((a, b) => (a.delivery_date ?? '').localeCompare(b.delivery_date ?? ''))
  }, [monthEntries, search, statusFilter])
  // Grouped by delivery month, each with its total, like the printed AP Listing.
  const monthGroups = useMemo(() => {
    const groups = new Map()
    for (const entry of filteredEntries) {
      const key = entry.delivery_date?.slice(0, 7) || 'none'
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(entry)
    }
    return [...groups.entries()].map(([key, rows]) => ({
      key,
      title: key === 'none' ? 'No delivery date' : monthTitle(key),
      shortTitle: key === 'none' ? 'No date' : monthTitle(key).split(' ')[0],
      rows,
      totals: ledgerTotals(rows)
    }))
  }, [filteredEntries])
  const listingSummary = useMemo(() => ({
    ...ledgerTotals(filteredEntries),
    counts: Object.fromEntries(statuses.map(({ value }) => [
      value,
      monthEntries.filter((entry) => entry.status === value).length
    ]))
  }), [filteredEntries, monthEntries])

  useEffect(() => {
    let isCurrent = true

    const loadEntries = async () => {
      if (!sessionToken) {
        setError(`${sessionRoleLabel} session is missing. Sign out and sign in again to continue.`)
        setIsLoading(false)
        return
      }

      const { data, error: loadError } = await listEntries(sessionToken)
      if (!isCurrent) return
      if (loadError) {
        setError(loadError.message)
      } else {
        setEntries(data ?? [])
        setError('')
      }
      setIsLoading(false)
    }

    loadEntries()
    return () => {
      isCurrent = false
    }
  }, [listEntries, sessionRoleLabel, sessionToken])

  useEffect(() => {
    let isCurrent = true

    const loadSuppliers = async () => {
      if (readOnly) {
        setSupplierRecords([])
        setIsLoadingSuppliers(false)
        return
      }

      if (!sessionToken) {
        setSupplierError(`${sessionRoleLabel} session is missing. Sign out and sign in again to continue.`)
        setIsLoadingSuppliers(false)
        return
      }

      setIsLoadingSuppliers(true)
      const { data, error: loadError } = await listSuppliers(sessionToken)
      if (!isCurrent) return
      if (loadError) {
        setSupplierError(loadError.message)
      } else {
        setSupplierRecords(data ?? [])
        setSupplierError('')
      }
      setIsLoadingSuppliers(false)
    }

    void loadSuppliers()
    return () => {
      isCurrent = false
    }
  }, [listSuppliers, readOnly, sessionRoleLabel, sessionToken])

  const resetForm = () => {
    setForm(createEmptyEntry())
    setEditingId('')
    setIsFormOpen(false)
  }

  const handleEdit = (entry) => {
    if (readOnly) return
    const updatedForm = Object.fromEntries(
      Object.entries(createEmptyEntry()).map(([key, defaultValue]) => [
        key,
        entry[key] == null ? defaultValue : String(entry[key])
      ])
    )
    updatedForm.status = getAutomaticStatus(updatedForm)
    setForm(updatedForm)
    setEditingId(entry.ledger_id)
    setIsFormOpen(true)
    setError('')
    setMessage('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (readOnly || deletingId) return
    setError('')
    setMessage('')

    for (const { name, label, type } of ledgerFields) {
      if (type !== 'number' || !form[name]) continue
      const amount = Number(form[name])
      if (!Number.isFinite(amount) || amount < 0 || !/^\d+(\.\d{1,2})?$/.test(form[name])) {
        setError(`${label} must be a non-negative amount with up to two decimal places.`)
        return
      }
    }

    setIsSaving(true)
    const { error: saveError } = await saveEntry(sessionToken, {
      ...form,
      status: getAutomaticStatus(form),
      ledger_id: editingId
    })
    if (saveError) {
      setError(saveError.message)
      setIsSaving(false)
      return
    }

    const { data, error: loadError } = await listEntries(sessionToken)
    setIsSaving(false)
    if (loadError) {
      setError(`Entry saved, but the ledger could not refresh: ${loadError.message}`)
      return
    }

    setEntries(data ?? [])
    setSelectedMonth(form.delivery_date?.slice(0, 7) ?? '')
    const wasEditing = Boolean(editingId)
    resetForm()
    setMessage(wasEditing ? 'AP Subsidiary Ledger entry updated.' : 'AP Subsidiary Ledger entry saved.')
  }

  const updateFormField = (name, value) => {
    setForm((current) => {
      const updatedForm = { ...current, [name]: value }
      updatedForm.status = getAutomaticStatus(updatedForm)
      return updatedForm
    })
  }

  const handleDelete = async (entry) => {
    if (readOnly || !deleteEntry || isSaving || deletingId) return
    const entryLabel = [entry.payee_supplier_name, entry.po_no].filter(Boolean).join(' — ')
      || 'this AP entry'
    if (!await confirm({
      title: 'Delete this AP entry?',
      message: `Delete ${entryLabel}? This action cannot be undone.`,
      confirmLabel: 'Delete'
    })) return

    setError('')
    setMessage('')
    setDeletingId(entry.ledger_id)
    const { data: deleted, error: deleteError } = await deleteEntry(sessionToken, entry.ledger_id)
    if (deleteError) {
      setError(deleteError.message)
      setDeletingId('')
      return
    }
    if (deleted !== true) {
      setError('The AP Subsidiary Ledger entry was not deleted.')
      setDeletingId('')
      return
    }

    setEntries((current) => current.filter((currentEntry) => currentEntry.ledger_id !== entry.ledger_id))
    if (editingId === entry.ledger_id) resetForm()

    const { data, error: loadError } = await listEntries(sessionToken)
    setDeletingId('')
    if (loadError) {
      setError(`Entry deleted, but the ledger could not refresh: ${loadError.message}`)
      return
    }
    setEntries(data ?? [])
    setMessage('AP Subsidiary Ledger entry deleted.')
  }

  const handleCreateSupplier = async (event) => {
    event.preventDefault()
    if (readOnly || isSavingSupplier) return

    setSupplierError('')
    setSupplierMessage('')

    const validationError = validateSupplier(supplierForm)
    if (validationError) {
      setSupplierError(validationError)
      return
    }

    setIsSavingSupplier(true)
    const savedSupplier = normalizeSupplier(supplierForm)
    const { data: supplierId, error: createError } = await createSupplier(sessionToken, savedSupplier)
    setIsSavingSupplier(false)
    if (createError) {
      setSupplierError(createError.message)
      return
    }
    if (!supplierId) {
      setSupplierError('The supplier was not added to the masterlist.')
      return
    }

    const createdSupplier = {
      ...savedSupplier,
      supplier_id: supplierId,
    }
    setSupplierRecords((current) => [...current, createdSupplier]
      .sort((first, second) => first.supplier_name.localeCompare(second.supplier_name)))
    setSupplierForm(createEmptySupplier())
    setIsSupplierFormOpen(false)
    setSupplierMessage('Supplier added to the masterlist.')
  }

  const handleEditSupplier = (supplier) => {
    if (readOnly || isSavingSupplier || deletingSupplierId) return
    const nextSupplierForm = Object.fromEntries(
      supplierFields.map(({ name }) => [
        name,
        supplier[name] == null ? '' : String(supplier[name])
      ])
    )
    setSupplierForm(nextSupplierForm)
    setEditingSupplierId(supplier.supplier_id)
    setIsSupplierFormOpen(true)
    setSupplierError('')
    setSupplierMessage('')
  }

  const handleUpdateSupplier = async (event) => {
    event.preventDefault()
    if (readOnly || isSavingSupplier || !editingSupplierId) return

    setSupplierError('')
    setSupplierMessage('')
    const validationError = validateSupplier(supplierForm)
    if (validationError) {
      setSupplierError(validationError)
      return
    }

    setIsSavingSupplier(true)
    const savedSupplier = normalizeSupplier(supplierForm)
    const { data: updated, error: updateError } = await updateSupplier(
      sessionToken,
      editingSupplierId,
      savedSupplier
    )
    setIsSavingSupplier(false)
    if (updateError) {
      setSupplierError(updateError.message)
      return
    }
    if (updated !== true) {
      setSupplierError('The supplier was not updated.')
      return
    }

    setSupplierRecords((current) => current
      .map((supplier) => supplier.supplier_id === editingSupplierId
        ? { ...supplier, ...savedSupplier, updated_at: new Date().toISOString() }
        : supplier)
      .sort((first, second) => first.supplier_name.localeCompare(second.supplier_name)))
    setSupplierForm(createEmptySupplier())
    setEditingSupplierId('')
    setIsSupplierFormOpen(false)
    setSupplierMessage('Supplier updated.')
  }

  const handleDeleteSupplier = async (supplier) => {
    if (readOnly || isSavingSupplier || deletingSupplierId) return
    if (!await confirm({
      title: 'Delete this supplier?',
      message: `Delete ${supplier.supplier_name}? This cannot be undone. Suppliers used by AP entries cannot be deleted.`,
      confirmLabel: 'Delete'
    })) return

    setSupplierError('')
    setSupplierMessage('')
    setDeletingSupplierId(supplier.supplier_id)
    const { data: deleted, error: deleteError } = await deleteSupplier(sessionToken, supplier.supplier_id)
    setDeletingSupplierId('')
    if (deleteError) {
      setSupplierError(deleteError.message)
      return
    }
    if (deleted !== true) {
      setSupplierError('The supplier was not deleted.')
      return
    }

    setSupplierRecords((current) => current.filter(
      (currentSupplier) => currentSupplier.supplier_id !== supplier.supplier_id
    ))
    setSupplierMessage('Supplier deleted.')
  }

  return (
    <section className="ap-ledger-page finance-skin">
      <header className="ap-ledger-heading">
        <div>
          <p className="employee-info-eyebrow">EXPENSE</p>
          <h2>AP Subsidiary Ledger</h2>
          <p>Track supplier invoices, payments, checks, and balances due.</p>
        </div>
        {!readOnly && activeSection === 'ap_listing' && <button
          type="button"
          className="ap-ledger-primary-button"
          disabled={Boolean(deletingId)}
          onClick={() => {
            setForm(createEmptyEntry())
            setEditingId('')
            setIsFormOpen(true)
            setError('')
          }}
        >
          + Add AP Entry
        </button>}
      </header>

      <div className="accountant-inventory-tabs" role="tablist" aria-label="AP Subsidiary Ledger sections">
        <button
          data-part="ap-ledger#ap_listing"
          type="button"
          id="ap-ledger-list-tab"
          className={`accountant-inventory-tab${activeSection === 'ap_listing' ? ' active' : ''}`}
          role="tab"
          aria-selected={activeSection === 'ap_listing'}
          aria-controls="ap-ledger-list-panel"
          onClick={() => setActiveSection('ap_listing')}
        >
          AP Listing
        </button>
        {!readOnly && <button
          data-part="ap-ledger#supplier_masterlist"
          type="button"
          id="ap-ledger-suppliers-tab"
          className={`accountant-inventory-tab${activeSection === 'supplier_masterlist' ? ' active' : ''}`}
          role="tab"
          aria-selected={activeSection === 'supplier_masterlist'}
          aria-controls="ap-ledger-suppliers-panel"
          onClick={() => setActiveSection('supplier_masterlist')}
        >
          Supplier Masterlist
        </button>}
      </div>

      {activeSection === 'ap_listing' && (
        <section id="ap-ledger-list-panel" role="tabpanel" aria-labelledby="ap-ledger-list-tab">
      {error && !isFormOpen && <p className="ap-ledger-alert" role="alert">{error}</p>}
      {message && <p className="ap-ledger-success" role="status">{message}</p>}

      {!readOnly && isFormOpen && (
        <FormModal
          title={editingId ? 'Edit AP entry' : 'New AP entry'}
          subtitle="Amounts accept up to two decimal places. Status updates automatically from Billing / Invoice, Check No., and Invoice No. / Ref No."
          icon={ReceiptText}
          size="lg"
          busy={isSaving}
          onClose={resetForm}
        >
          <form className="branch-cdj-form ap-ledger-form" onSubmit={handleSubmit}>
            {error && <p className="ap-ledger-alert" role="alert">{error}</p>}
            <div className="ap-ledger-form-grid">
            {ledgerFields.slice(0, 5).map(({ name, label, type = 'text' }) => (
              <label className="branch-cdj-field ap-ledger-field" key={name}>
                <span>{label}</span>
                <input
                  type={type}
                  value={form[name]}
                  onChange={(event) => updateFormField(name, event.target.value)}
                />
              </label>
            ))}
            <label className="branch-cdj-field ap-ledger-field">
              <span>Payee / Supplier Name</span>
              <select
                value={form.payee_supplier_name}
                onChange={(event) => {
                  if (event.target.value === '__add_supplier__') {
                    setActiveSection('supplier_masterlist')
                    if (!readOnly) {
                      setEditingSupplierId('')
                      setSupplierError('')
                      setSupplierMessage('')
                      setSupplierForm(createEmptySupplier())
                      setIsSupplierFormOpen(true)
                    }
                  } else {
                    updateFormField('payee_supplier_name', event.target.value)
                  }
                }}
              >
                <option value="">Select a supplier</option>
                {isLoadingSuppliers && <option value="" disabled>Loading suppliers…</option>}
                {suppliers.map((supplier) => (
                  <option value={supplier} key={supplier}>{supplier}</option>
                ))}
                <option value="__add_supplier__">+ Add Supplier in Masterlist</option>
              </select>
            </label>
            {ledgerFields.slice(5).map(({ name, label, type = 'text', multiline }) => (
              <label
                className={`branch-cdj-field ap-ledger-field${multiline ? ' wide' : ''}`}
                key={name}
              >
                <span>{label}</span>
                {multiline ? (
                  <textarea
                    rows="2"
                    value={form[name]}
                    onChange={(event) => updateFormField(name, event.target.value)}
                  />
                ) : (
                  <input
                    type={type}
                    min={type === 'number' ? '0' : undefined}
                    step={type === 'number' ? '0.01' : undefined}
                    value={form[name]}
                    onChange={(event) => updateFormField(name, event.target.value)}
                  />
                )}
              </label>
            ))}
            <label className="branch-cdj-field ap-ledger-field">
              <span>Status (automatic)</span>
              <input value={getStatusLabel(getAutomaticStatus(form))} readOnly />
            </label>
            </div>
            <div className="ap-ledger-form-actions">
              <button type="button" className="ap-ledger-secondary-button" onClick={resetForm} disabled={Boolean(deletingId)}>
                Cancel
              </button>
              <button type="submit" className="ap-ledger-primary-button" disabled={isSaving || Boolean(deletingId)}>
                {isSaving ? 'Saving…' : editingId ? 'Save Changes' : 'Save Entry'}
              </button>
            </div>
          </form>
        </FormModal>
      )}

      <section className="ap-ledger-list" aria-labelledby="ap-ledger-list-title">
        <div className="cash-advance-history-heading">
          <div>
            <h4 id="ap-ledger-list-title">AP Listing</h4>
            <p>
              {selectedMonth ? monthTitle(selectedMonth) : 'All months'} · {filteredEntries.length} of {entries.length} {entries.length === 1 ? 'entry' : 'entries'} shown
            </p>
          </div>
          <div className="ap-ledger-month-controls">
            <label className="cash-advance-month-control">
              <span>Delivery month</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(event) => setSelectedMonth(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="ap-ledger-secondary-button"
              onClick={() => setSelectedMonth('')}
              disabled={!selectedMonth}
            >
              All months
            </button>
          </div>
        </div>

        <div className="ap-listing-summary">
          <div className="ap-listing-stat">
            <span>Net amount</span>
            <strong>{formatPeso(listingSummary.net_amount)}</strong>
            <small>{filteredEntries.length} {filteredEntries.length === 1 ? 'entry' : 'entries'}</small>
          </div>
          <div className="ap-listing-stat paid">
            <span>Payments made</span>
            <strong>{formatPeso(listingSummary.payment_made)}</strong>
            <small>{listingSummary.counts.paid} paid</small>
          </div>
          <div className="ap-listing-stat due">
            <span>Balance due</span>
            <strong>{formatPeso(listingSummary.balance_due)}</strong>
            <small>{listingSummary.counts.preparing_check} preparing check · {listingSummary.counts.check_for_pick_up} for pick up</small>
          </div>
        </div>

        <div className="ap-listing-filters">
          <div className="ap-listing-status-filter" role="group" aria-label="Filter by status">
            {STATUS_FILTERS.map(({ value, label }) => (
              <button
                type="button"
                key={value}
                className={statusFilter === value ? 'active' : ''}
                aria-pressed={statusFilter === value}
                onClick={() => setStatusFilter(value)}
              >
                {label}
                {value !== 'all' && <span>{listingSummary.counts[value]}</span>}
              </button>
            ))}
          </div>
          <input
            type="search"
            className="ap-listing-search"
            placeholder="Search supplier, invoice, check no., PO / DV…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search AP entries"
          />
        </div>
        <div
          className="cash-advance-table-wrap ap-ledger-table-scroll"
          role="region"
          aria-label="AP ledger entries"
          tabIndex="0"
        >
          <table className="cash-advance-table branch-cdj-table ap-ledger-table">
            <thead>
              <tr>
                <th scope="col">Delivery Date</th>
                <th scope="col">PO No.</th>
                <th scope="col">DV No.</th>
                <th scope="col">Coverage Period</th>
                <th scope="col">Billing / Invoice</th>
                <th scope="col">Description</th>
                <th scope="col">Payee / Supplier Name</th>
                <th scope="col">Terms</th>
                <th scope="col">Amount</th>
                <th scope="col">Discount</th>
                <th scope="col">WTH</th>
                <th scope="col">Net Amount</th>
                <th scope="col">Payment Made</th>
                <th scope="col">Check No.</th>
                <th scope="col">Check Date</th>
                <th scope="col">Invoice No. / Ref No.</th>
                <th scope="col">Date of Payment</th>
                <th scope="col">Balance Due</th>
                <th scope="col">Status</th>
                <th scope="col">Remarks</th>
                {!readOnly && <th scope="col">Action</th>}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td className="ap-ledger-table-message" colSpan={readOnly ? 20 : 21}>Loading AP entries…</td></tr>
              ) : filteredEntries.length === 0 ? (
                <tr>
                  <td className="ap-ledger-table-message" colSpan={readOnly ? 20 : 21}>
                    {entries.length === 0
                      ? (readOnly ? 'No AP entries yet.' : 'No AP entries yet. Add an entry to get started.')
                      : monthEntries.length > 0
                        ? 'No AP entries match this search or status.'
                        : selectedMonth
                          ? `No AP entries for ${monthTitle(selectedMonth)}.`
                          : 'No AP entries with a delivery date are available.'}
                  </td>
                </tr>
              ) : monthGroups.map((group) => (
                <Fragment key={group.key}>
                <tr className="ap-listing-month-row">
                  <th scope="rowgroup" colSpan={readOnly ? 20 : 21}>
                    {group.title}
                    <span>{group.rows.length} {group.rows.length === 1 ? 'entry' : 'entries'}</span>
                  </th>
                </tr>
                {group.rows.map((entry) => (
                <tr key={entry.ledger_id}>
                  <td className="ap-listing-date">{formatListingDate(entry.delivery_date)}</td>
                  <td>{entry.po_no || '—'}</td>
                  <td>{entry.dv_no || '—'}</td>
                  <td>{entry.coverage_period || '—'}</td>
                  <td>{entry.billing_invoice || '—'}</td>
                  <td>{entry.description || '—'}</td>
                  <td className="ap-listing-payee">{entry.payee_supplier_name || '—'}</td>
                  <td>{entry.terms || '—'}</td>
                  <td className="ap-ledger-amount">{formatAmount(entry.amount)}</td>
                  <td className="ap-ledger-amount">{formatAmount(entry.discount)}</td>
                  <td className="ap-ledger-amount">{formatAmount(entry.wth)}</td>
                  <td className="ap-ledger-amount ap-listing-net">{formatAmount(entry.net_amount)}</td>
                  <td className="ap-ledger-amount">{formatAmount(entry.payment_made)}</td>
                  <td>{entry.check_no || '—'}</td>
                  <td>{entry.check_date || '—'}</td>
                  <td>{entry.invoice_no_ref_no || '—'}</td>
                  <td>{formatListingDate(entry.date_payment)}</td>
                  <td className="ap-ledger-amount">{formatAmount(entry.balance_due)}</td>
                  <td><span className={`ap-ledger-status ${entry.status}`}>{getStatusLabel(entry.status)}</span></td>
                  <td>{entry.remarks || '—'}</td>
                  {!readOnly && <td>
                    <div className="ap-ledger-row-actions">
                      <button
                        type="button"
                        className="ap-ledger-edit-button"
                        onClick={() => handleEdit(entry)}
                        aria-label={`Edit AP entry for ${entry.payee_supplier_name || 'supplier'}`}
                        disabled={Boolean(deletingId) || isSaving}
                      >
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                      {deleteEntry && (
                        <button
                          type="button"
                          className="ap-ledger-delete-button"
                          onClick={() => handleDelete(entry)}
                          aria-label={`${deletingId === entry.ledger_id ? 'Deleting' : 'Delete'} AP entry for ${entry.payee_supplier_name || 'supplier'}`}
                          disabled={Boolean(deletingId) || isSaving}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </td>}
                </tr>
                ))}
                <TotalRow label={`Total - ${group.shortTitle}`} totals={group.totals} readOnly={readOnly} />
                </Fragment>
              ))}
            </tbody>
            {monthGroups.length > 1 && (
              <tfoot>
                <TotalRow label="Grand total" totals={listingSummary} readOnly={readOnly} grand />
              </tfoot>
            )}
          </table>
        </div>
      </section>
        </section>
      )}

      {activeSection === 'supplier_masterlist' && (
        <section
          id="ap-ledger-suppliers-panel"
          className="ap-ledger-list"
          role="tabpanel"
          aria-labelledby="ap-ledger-suppliers-tab"
        >
          <div className="cash-advance-history-heading">
            <div>
              <h4 id="ap-ledger-supplier-title">Supplier Masterlist</h4>
              <p>{supplierRecords.length} {supplierRecords.length === 1 ? 'supplier' : 'suppliers'}</p>
            </div>
            {!readOnly && <button
              type="button"
              className="ap-ledger-primary-button"
              disabled={isSavingSupplier || Boolean(deletingSupplierId)}
              onClick={() => {
                setEditingSupplierId('')
                setSupplierError('')
                setSupplierMessage('')
                setSupplierForm(createEmptySupplier())
                setIsSupplierFormOpen(true)
              }}
            >
              + Add Supplier
            </button>}
          </div>
          {supplierMessage && <p className="ap-ledger-success" role="status">{supplierMessage}</p>}
          {!readOnly && isSupplierFormOpen && (
            <SupplierFormModal
              isEditing={Boolean(editingSupplierId)}
              form={supplierForm}
              setForm={setSupplierForm}
              error={supplierError}
              saving={isSavingSupplier}
              onSubmit={editingSupplierId ? handleUpdateSupplier : handleCreateSupplier}
              onClose={() => {
                setIsSupplierFormOpen(false)
                setSupplierForm(createEmptySupplier())
                setEditingSupplierId('')
                setSupplierError('')
              }}
            />
          )}
          {isLoadingSuppliers ? (
            <p className="ap-ledger-table-message" role="status">Loading suppliers…</p>
          ) : supplierRecords.length === 0 ? (
            <p className="ap-ledger-table-message">No suppliers are available yet.</p>
          ) : (
            <div className="cash-advance-table-wrap ap-ledger-supplier-scroll">
              <table className="cash-advance-table branch-cdj-table ap-ledger-supplier-table">
                <thead>
                  <tr>
                    {supplierColumns.map(({ name, label }) => (
                      <th scope="col" key={name}>{label}</th>
                    ))}
                    {!readOnly && <th scope="col">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {supplierRecords.map((supplier) => (
                    <tr key={supplier.supplier_id}>
                      {supplierColumns.map(({ name }) => (
                        <td key={name}>{name === 'credit_limit'
                          ? formatAmount(supplier[name])
                          : supplier[name] || '—'}</td>
                      ))}
                      {!readOnly && (
                        <td>
                          <div className="ap-ledger-row-actions">
                            <button
                              type="button"
                              className="ap-ledger-edit-button"
                              onClick={() => handleEditSupplier(supplier)}
                              aria-label={`Edit supplier ${supplier.supplier_name}`}
                              title="Edit supplier"
                              disabled={isSavingSupplier || Boolean(deletingSupplierId)}
                            >
                              <Pencil size={15} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="ap-ledger-delete-button"
                              onClick={() => handleDeleteSupplier(supplier)}
                              aria-label={`${deletingSupplierId === supplier.supplier_id ? 'Deleting' : 'Delete'} supplier ${supplier.supplier_name}`}
                              title="Delete supplier"
                              disabled={isSavingSupplier || Boolean(deletingSupplierId)}
                            >
                              <Trash2 size={15} aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </section>
  )
}