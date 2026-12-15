import { useEffect, useMemo, useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { useConfirm } from '../../lib/ConfirmationContext'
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
  { value: 'paid', label: 'paid' },
  { value: 'check_for_pick_up', label: 'check for pick up' }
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
  { name: 'payment_terms', label: 'Payment Terms' },
  { name: 'tin', label: 'TIN' },
  { name: 'bank_details', label: 'Bank Details', multiline: true },
  { name: 'credit_limit', label: 'Credit Limit', type: 'number' },
  { name: 'delivery_lead_time', label: 'Delivery Lead Time' },
  { name: 'terms', label: 'Terms' },
  { name: 'notes', label: 'Notes', multiline: true }
]

const supplierColumns = [
  { name: 'supplier_id', label: 'Supplier ID' },
  ...supplierFields
]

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
const formatAmount = (value) => value === null || value === ''
  ? '—'
  : Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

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
  const [activeSection, setActiveSection] = useState('ap_listing')
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })

  const suppliers = useMemo(() => [...new Set([
    ...supplierRecords.map(({ supplier_name: name }) => name),
    ...entries.map(({ payee_supplier_name: name }) => name).filter(Boolean)
  ])].filter(Boolean).sort((a, b) => a.localeCompare(b)), [entries, supplierRecords])
  const filteredEntries = useMemo(
    () => selectedMonth
      ? entries.filter((entry) => entry.delivery_date?.startsWith(selectedMonth))
      : entries,
    [entries, selectedMonth]
  )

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
            if (isFormOpen && !editingId) {
              resetForm()
            } else {
              setForm(createEmptyEntry())
              setEditingId('')
              setIsFormOpen(true)
              setError('')
            }
          }}
        >
          {isFormOpen && !editingId ? 'Close form' : 'Add AP Entry'}
        </button>}
      </header>

      <div className="accountant-inventory-tabs" role="tablist" aria-label="AP Subsidiary Ledger sections">
        <button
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
      {error && (!isFormOpen || !editingId) && <p className="ap-ledger-alert" role="alert">{error}</p>}
      {message && <p className="ap-ledger-success" role="status">{message}</p>}

      {!readOnly && isFormOpen && (
        <div className={editingId ? 'ap-ledger-modal-backdrop' : 'ap-ledger-form-container'}>
          <form
            className="branch-cdj-form ap-ledger-form"
            onSubmit={handleSubmit}
            role={editingId ? 'dialog' : undefined}
            aria-modal={editingId ? 'true' : undefined}
            aria-labelledby="ap-ledger-form-title"
          >
            {editingId && error && <p className="ap-ledger-alert" role="alert">{error}</p>}
            <div className="ap-ledger-form-heading">
              <h3 id="ap-ledger-form-title">{editingId ? 'Edit AP entry' : 'New AP entry'}</h3>
              <span>Amounts accept up to two decimal places. Status updates automatically from Billing / Invoice, Check No., and Invoice No. / Ref No.</span>
            </div>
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
        </div>
      )}

      <section className="ap-ledger-list" aria-labelledby="ap-ledger-list-title">
        <div className="cash-advance-history-heading">
          <div>
            <h4 id="ap-ledger-list-title">AP Listing</h4>
            <p>
              {filteredEntries.length} of {entries.length} {entries.length === 1 ? 'entry' : 'entries'} shown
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
            <p>Scroll vertically and horizontally to view all ledger columns.</p>
          </div>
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
                      : selectedMonth
                        ? `No AP entries for ${selectedMonth}.`
                        : 'No AP entries with a delivery date are available.'}
                  </td>
                </tr>
              ) : filteredEntries.map((entry) => (
                <tr key={entry.ledger_id}>
                  <td>{entry.delivery_date || '—'}</td>
                  <td>{entry.po_no || '—'}</td>
                  <td>{entry.dv_no || '—'}</td>
                  <td>{entry.coverage_period || '—'}</td>
                  <td>{entry.billing_invoice || '—'}</td>
                  <td>{entry.description || '—'}</td>
                  <td>{entry.payee_supplier_name || '—'}</td>
                  <td>{entry.terms || '—'}</td>
                  <td className="ap-ledger-amount">{formatAmount(entry.amount)}</td>
                  <td className="ap-ledger-amount">{formatAmount(entry.discount)}</td>
                  <td className="ap-ledger-amount">{formatAmount(entry.wth)}</td>
                  <td className="ap-ledger-amount">{formatAmount(entry.net_amount)}</td>
                  <td className="ap-ledger-amount">{formatAmount(entry.payment_made)}</td>
                  <td>{entry.check_no || '—'}</td>
                  <td>{entry.check_date || '—'}</td>
                  <td>{entry.invoice_no_ref_no || '—'}</td>
                  <td>{entry.date_payment || '—'}</td>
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
            </tbody>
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
                if (isSupplierFormOpen && !editingSupplierId) {
                  setIsSupplierFormOpen(false)
                  setSupplierForm(createEmptySupplier())
                } else {
                  setEditingSupplierId('')
                  setSupplierError('')
                  setSupplierMessage('')
                  setSupplierForm(createEmptySupplier())
                  setIsSupplierFormOpen(true)
                }
              }}
            >
              {isSupplierFormOpen && !editingSupplierId ? 'Close form' : 'Add Supplier'}
            </button>}
          </div>
          {supplierError && !editingSupplierId && <p className="ap-ledger-alert" role="alert">{supplierError}</p>}
          {supplierMessage && <p className="ap-ledger-success" role="status">{supplierMessage}</p>}
          {!readOnly && isSupplierFormOpen && (
            <div className={editingSupplierId ? 'ap-ledger-modal-backdrop' : undefined}>
              <form
                className={`ap-ledger-supplier-form${editingSupplierId ? ' ap-ledger-form' : ''}`}
                onSubmit={editingSupplierId ? handleUpdateSupplier : handleCreateSupplier}
              >
                {editingSupplierId && (
                  <>
                    <div className="ap-ledger-form-heading">
                      <h3>Edit Supplier</h3>
                    </div>
                    {supplierError && <p className="ap-ledger-alert" role="alert">{supplierError}</p>}
                  </>
                )}
                <div className="ap-ledger-supplier-form-grid">
                  {supplierFields.map(({ name, label, type = 'text', multiline, required }) => (
                    <label className="branch-cdj-field ap-ledger-field" key={name}>
                      <span>{label}</span>
                      {multiline ? (
                        <textarea
                          rows="2"
                          required={required}
                          value={supplierForm[name]}
                          onChange={(event) => setSupplierForm((current) => ({
                            ...current,
                            [name]: event.target.value
                          }))}
                        />
                      ) : (
                        <input
                          type={type}
                          min={type === 'number' ? '0' : undefined}
                          step={type === 'number' ? '0.01' : undefined}
                          required={required}
                          value={supplierForm[name]}
                          onChange={(event) => setSupplierForm((current) => ({
                            ...current,
                            [name]: event.target.value
                          }))}
                        />
                      )}
                    </label>
                  ))}
                </div>
                <div className="ap-ledger-form-actions">
                  <button
                    type="button"
                    className="ap-ledger-secondary-button"
                    disabled={isSavingSupplier}
                    onClick={() => {
                      setIsSupplierFormOpen(false)
                      setSupplierForm(createEmptySupplier())
                      setEditingSupplierId('')
                      setSupplierError('')
                    }}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="ap-ledger-primary-button" disabled={isSavingSupplier}>
                    {isSavingSupplier ? 'Saving…' : editingSupplierId ? 'Update Supplier' : 'Save Supplier'}
                  </button>
                </div>
              </form>
            </div>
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