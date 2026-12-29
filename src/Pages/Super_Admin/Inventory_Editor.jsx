import { useCallback, useEffect, useMemo, useState } from 'react'
import { Barcode, Boxes, Package, Pencil, Search, Store, Trash2 } from 'lucide-react'
import { Alert, Badge, Button, Card, Field, Input, Modal, Select, cx, formatDateTime } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'
import DeleteBarcodeModal from './Delete_Barcode_Modal'

// Super Admin > Inventory editor: correct any inventory detail, including quantities, when someone
// entered it wrong. Every change goes to the audit log. Migration 20261223120000.
//  - Inventory items: catalog details, branch visibility, TAFI manual quantity and re-order level.
//  - TAFI barcodes: a barcode's count (kept on the stock card as a correction), deleting a barcode, and each batch's
//    price, reference and note.
//  - Branch inventory: available quantity, re-order level, and branch-only item details.

const TABS = [
  { id: 'items', label: 'Inventory items', icon: Package },
  { id: 'barcodes', label: 'TAFI barcodes', icon: Barcode },
  { id: 'branch', label: 'Branch inventory', icon: Store },
]

const qty = (value) => (value === null || value === undefined ? '—' : Number(value).toLocaleString('en-PH', { maximumFractionDigits: 3 }))
const peso = (value) => (value === null || value === undefined ? '—' : `₱${Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const matches = (query, values) => !query || values.some((v) => String(v ?? '').toLocaleLowerCase().includes(query))
// Empty input -> null, otherwise a number (NaN when not a number).
const toNumber = (text) => (String(text).trim() === '' ? null : Number(text))

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="relative min-w-0 flex-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <Input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-9" aria-label={placeholder} />
    </div>
  )
}

function Table({ head, children }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-100 text-sm">
        <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
          <tr>{head.map((h) => <th key={h} scope="col" className="whitespace-nowrap px-4 py-2.5">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-slate-800">{children}</tbody>
      </table>
    </div>
  )
}

const EditButton = ({ label, onClick }) => (
  <button type="button" onClick={onClick} aria-label={label} title={label}
    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
    <Pencil className="size-4" aria-hidden="true" />
  </button>
)

// ---------------------------------------------------------------------------------------------
// Inventory items
// ---------------------------------------------------------------------------------------------

function ItemModal({ item, onClose, onSaved }) {
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!item) return
    setError('')
    setForm({
      stockNo: item.stock_no ?? '', category: item.category ?? '', itemDescription: item.item_description ?? '',
      unitOfMeasure: item.unit_of_measure ?? '', supplier: item.supplier ?? '',
      isVisibleToBranches: item.is_visible_to_branches !== false, isRequestable: item.is_requestable !== false,
      manualAvailable: String(item.manual_available ?? 0), reOrderLevel: String(item.re_order_level ?? 0),
    })
  }, [item])

  if (!item || !form) return null
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const hasStock = Boolean(item.stock_inventory_id)

  const save = async () => {
    setError('')
    const manual = toNumber(form.manualAvailable)
    const reorder = toNumber(form.reOrderLevel)
    if (hasStock && (manual === null || !Number.isInteger(manual) || manual < 0)) return setError('Manual quantity must be a whole number, zero or more.')
    if (hasStock && (reorder === null || Number.isNaN(reorder) || reorder < 0)) return setError('Re-order level must be zero or more.')
    setBusy(true)
    try {
      await controlApi.updateInventoryItem({ inventoryId: item.inventory_id, ...form })
      if (hasStock && (manual !== Number(item.manual_available) || reorder !== Number(item.re_order_level))) {
        await controlApi.updateTafiStockLevels(item.stock_inventory_id, manual, reorder)
      }
      onSaved(`${form.stockNo} saved.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title="Edit inventory item" description={`${item.stock_no} · ${item.item_description}`} onClose={onClose} width="max-w-2xl"
      footer={<><Button tone="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button loading={busy} onClick={save}>Save changes</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {error && <div className="sm:col-span-2"><Alert>{error}</Alert></div>}
        <Field label="Stock no."><Input value={form.stockNo} onChange={set('stockNo')} /></Field>
        <Field label="Category"><Input value={form.category} onChange={set('category')} /></Field>
        <div className="sm:col-span-2"><Field label="Item description"><Input value={form.itemDescription} onChange={set('itemDescription')} /></Field></div>
        <Field label="Unit of measure"><Input value={form.unitOfMeasure} onChange={set('unitOfMeasure')} /></Field>
        <Field label="Supplier"><Input value={form.supplier} onChange={set('supplier')} /></Field>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="size-4 accent-slate-900" checked={form.isVisibleToBranches} onChange={set('isVisibleToBranches')} />
          Shown to branches
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="size-4 accent-slate-900" checked={form.isRequestable} onChange={set('isRequestable')} />
          Branches can request it
        </label>
        {hasStock && (
          <>
            <p className="border-t border-slate-100 pt-4 text-sm font-semibold text-slate-900 sm:col-span-2">TAFI stock</p>
            <Field label="Manual quantity (not on a barcode)" hint={`TAFI available now: ${qty(item.available)}. Barcode counts are edited on the TAFI barcodes tab.`}>
              <Input type="number" min="0" step="1" value={form.manualAvailable} onChange={set('manualAvailable')} />
            </Field>
            <Field label="Re-order level"><Input type="number" min="0" step="any" value={form.reOrderLevel} onChange={set('reOrderLevel')} /></Field>
          </>
        )}
      </div>
    </Modal>
  )
}

function ItemsTab({ onNotice }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState(null)

  const load = useCallback(() => {
    controlApi.inventoryItems().then(setRows).catch((err) => setError(err.message))
  }, [])
  useEffect(load, [load])

  const query = search.trim().toLocaleLowerCase()
  const filtered = useMemo(() => (rows ?? []).filter((r) => matches(query, [r.stock_no, r.category, r.item_description, r.unit_of_measure, r.supplier])), [rows, query])

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
        <SearchBox value={search} onChange={setSearch} placeholder="Search stock no., description, category, unit or supplier" />
        {rows && <span className="text-sm text-slate-500">{filtered.length} of {rows.length} items</span>}
      </div>
      {error && <div className="p-4"><Alert>{error}</Alert></div>}
      {!rows ? <p className="p-6 text-sm text-slate-500">Loading…</p> : (
        <Table head={['Stock no.', 'Category', 'Item description', 'Unit', 'Supplier', 'TAFI available', 'Manual qty', 'Re-order', '']}>
          {filtered.map((r) => (
            <tr key={r.inventory_id}>
              <td className="whitespace-nowrap px-4 py-2.5 font-medium">{r.stock_no}</td>
              <td className="px-4 py-2.5">{r.category}</td>
              <td className="px-4 py-2.5">
                {r.item_description}
                {r.is_visible_to_branches === false && <Badge tone="slate" className="ml-2">Hidden from branches</Badge>}
              </td>
              <td className="px-4 py-2.5">{r.unit_of_measure}</td>
              <td className="px-4 py-2.5">{r.supplier}</td>
              <td className="px-4 py-2.5 tabular-nums">{qty(r.available)}</td>
              <td className="px-4 py-2.5 tabular-nums">{qty(r.manual_available)}</td>
              <td className="px-4 py-2.5 tabular-nums">{qty(r.re_order_level)}</td>
              <td className="px-4 py-2.5 text-right"><EditButton label={`Edit ${r.item_description}`} onClick={() => setEditing(r)} /></td>
            </tr>
          ))}
        </Table>
      )}
      {rows && !filtered.length && <p className="p-6 text-sm text-slate-500">No inventory items match this search.</p>}
      <ItemModal item={editing} onClose={() => setEditing(null)} onSaved={(msg) => { setEditing(null); onNotice(msg); load() }} />
    </Card>
  )
}

// ---------------------------------------------------------------------------------------------
// TAFI barcodes and batches
// ---------------------------------------------------------------------------------------------

function BatchRow({ batch, onSaved }) {
  const [form, setForm] = useState({ unitCost: batch.unit_cost ?? '', reference: batch.reference ?? '', note: batch.note ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dirty = String(form.unitCost) !== String(batch.unit_cost ?? '') || form.reference !== (batch.reference ?? '') || form.note !== (batch.note ?? '')
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const save = async () => {
    setError('')
    const cost = toNumber(form.unitCost)
    if (cost !== null && (Number.isNaN(cost) || cost < 0)) return setError('Price must be zero or more.')
    setBusy(true)
    try {
      await controlApi.updateTafiStockBatch(batch.batch_id, cost === null ? null : Math.round(cost * 100) / 100, form.reference, form.note)
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <tr>
      <td className="whitespace-nowrap px-3 py-2 font-medium">{batch.batch_no}</td>
      <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{formatDateTime(batch.received_at)}<br />{batch.source}</td>
      <td className="px-3 py-2 tabular-nums">{qty(batch.quantity_remaining)} / {qty(batch.quantity_in)}</td>
      <td className="px-3 py-2"><Input type="number" min="0" step="0.01" value={form.unitCost} onChange={set('unitCost')} className="w-28" aria-label="Price per item" /></td>
      <td className="px-3 py-2"><Input value={form.reference} onChange={set('reference')} className="w-32" aria-label="Reference" /></td>
      <td className="px-3 py-2"><Input value={form.note} onChange={set('note')} className="w-40" aria-label="Note" /></td>
      <td className="px-3 py-2">
        <Button tone="subtle" loading={busy} disabled={!dirty} onClick={save}>Save</Button>
        {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
      </td>
    </tr>
  )
}

function BarcodeModal({ barcode, onClose, onSaved }) {
  const [count, setCount] = useState('')
  const [batches, setBatches] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const loadBatches = useCallback(() => {
    if (!barcode) return
    controlApi.tafiStockBatches(barcode.barcode).then(setBatches).catch((err) => setError(err.message))
  }, [barcode])

  useEffect(() => {
    if (!barcode) return
    setCount(String(barcode.scan_count ?? 0))
    setError('')
    setBatches(null)
    loadBatches()
  }, [barcode, loadBatches])

  if (!barcode) return null

  const saveCount = async () => {
    setError('')
    const value = toNumber(count)
    if (value === null || !Number.isInteger(value) || value < 0) return setError('The count must be a whole number, zero or more.')
    setBusy(true)
    try {
      await controlApi.setTafiBarcodeCount(barcode.barcode, value)
      onSaved(`${barcode.barcode} count set to ${qty(value)}.`, true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title="Edit TAFI barcode" description={`${barcode.barcode} · ${barcode.stock_no} · ${barcode.item_description}`} onClose={onClose} width="max-w-4xl"
      footer={<Button tone="ghost" onClick={onClose}>Close</Button>}>
      <div className="space-y-5">
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48"><Field label="Count on hand"><Input type="number" min="0" step="1" value={count} onChange={(e) => setCount(e.target.value)} /></Field></div>
          <Button loading={busy} disabled={String(barcode.scan_count) === count.trim()} onClick={saveCount}>Save count</Button>
        </div>
        <p className="text-xs text-slate-500">
          Changing the count is kept on the stock card as a correction: a higher count adds a batch at the latest price, and a lower
          count takes the difference out of the oldest batches first.
        </p>
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><Boxes className="size-4" /> Batches (oldest first)</p>
          {!batches ? <p className="text-sm text-slate-500">Loading…</p> : batches.length ? (
            <Table head={['Batch', 'Received', 'Left / in', 'Price per item', 'Reference', 'Note', '']}>
              {batches.map((b) => (
                <BatchRow key={`${b.batch_id}-${b.unit_cost}-${b.reference}-${b.note}`} batch={b} onSaved={() => { loadBatches(); onSaved('Batch saved.', false) }} />
              ))}
            </Table>
          ) : <p className="text-sm text-slate-500">This barcode has no batches yet.</p>}
        </div>
      </div>
    </Modal>
  )
}

function BarcodesTab({ onNotice }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)

  const load = useCallback(() => {
    controlApi.tafiBarcodes().then(setRows).catch((err) => setError(err.message))
  }, [])
  useEffect(load, [load])

  const query = search.trim().toLocaleLowerCase()
  const filtered = useMemo(() => (rows ?? []).filter((r) => matches(query, [r.barcode, r.stock_no, r.item_description, r.unit_of_measure])), [rows, query])

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
        <SearchBox value={search} onChange={setSearch} placeholder="Search barcode, stock no., description or unit" />
        {rows && <span className="text-sm text-slate-500">{filtered.length} of {rows.length} barcodes</span>}
      </div>
      {error && <div className="p-4"><Alert>{error}</Alert></div>}
      {!rows ? <p className="p-6 text-sm text-slate-500">Loading…</p> : (
        <Table head={['Barcode', 'Stock no.', 'Item description', 'Unit', 'Count', 'Next price', '']}>
          {filtered.map((r) => (
            <tr key={r.barcode}>
              <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">{r.barcode}</td>
              <td className="whitespace-nowrap px-4 py-2.5 font-medium">{r.stock_no}</td>
              <td className="px-4 py-2.5">{r.item_description}</td>
              <td className="px-4 py-2.5">{r.unit_of_measure}</td>
              <td className="px-4 py-2.5 tabular-nums">{qty(r.scan_count)}</td>
              <td className="px-4 py-2.5 tabular-nums">{peso(r.price)}</td>
              <td className="whitespace-nowrap px-4 py-2.5 text-right">
                <EditButton label={`Edit ${r.barcode}`} onClick={() => setEditing(r)} />
                <button type="button" onClick={() => setDeleting(r)} aria-label={`Delete barcode ${r.barcode}`} title="Delete barcode"
                  className="ml-1 rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700">
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {rows && !filtered.length && <p className="p-6 text-sm text-slate-500">No barcodes match this search.</p>}
      {deleting && (
        <DeleteBarcodeModal item={deleting} onClose={() => setDeleting(null)}
          onDeleted={(msg) => { setDeleting(null); onNotice(msg); load() }} />
      )}
      <BarcodeModal
        barcode={editing}
        onClose={() => setEditing(null)}
        onSaved={(msg, close) => { if (close) setEditing(null); onNotice(msg); load() }}
      />
    </Card>
  )
}

// ---------------------------------------------------------------------------------------------
// Branch inventory
// ---------------------------------------------------------------------------------------------

function BranchItemModal({ item, onClose, onSaved }) {
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!item) return
    setError('')
    setForm({
      available: String(item.available ?? 0), reOrderLevel: String(item.branch_re_order_level ?? 0),
      stockNo: item.stock_no ?? '', category: item.category ?? '', itemDescription: item.item_description ?? '', unitOfMeasure: item.unit_of_measure ?? '',
    })
  }, [item])

  if (!item || !form) return null
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const save = async () => {
    setError('')
    const available = toNumber(form.available)
    const reorder = toNumber(form.reOrderLevel)
    if (available === null || Number.isNaN(available) || available < 0) return setError('Available must be zero or more.')
    if (reorder === null || Number.isNaN(reorder) || reorder < 0) return setError('Re-order level must be zero or more.')
    setBusy(true)
    try {
      await controlApi.updateBranchInventory({
        branchInventoryId: item.branch_inventory_id, available, reOrderLevel: reorder,
        ...(item.is_local ? { stockNo: form.stockNo, category: form.category, itemDescription: form.itemDescription, unitOfMeasure: form.unitOfMeasure } : {}),
      })
      onSaved(`${item.branch_name}: ${form.itemDescription} saved.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title="Edit branch inventory" description={`${item.branch_name} · ${item.stock_no} · ${item.item_description}`} onClose={onClose} width="max-w-2xl"
      footer={<><Button tone="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button loading={busy} onClick={save}>Save changes</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {error && <div className="sm:col-span-2"><Alert>{error}</Alert></div>}
        <Field label="Available"><Input type="number" min="0" step="any" value={form.available} onChange={set('available')} /></Field>
        <Field label="Re-order level"><Input type="number" min="0" step="any" value={form.reOrderLevel} onChange={set('reOrderLevel')} /></Field>
        {item.is_local ? (
          <>
            <p className="border-t border-slate-100 pt-4 text-sm font-semibold text-slate-900 sm:col-span-2">Branch-only item details</p>
            <Field label="Stock no."><Input value={form.stockNo} onChange={set('stockNo')} /></Field>
            <Field label="Category"><Input value={form.category} onChange={set('category')} /></Field>
            <div className="sm:col-span-2"><Field label="Item description"><Input value={form.itemDescription} onChange={set('itemDescription')} /></Field></div>
            <Field label="Unit of measure"><Input value={form.unitOfMeasure} onChange={set('unitOfMeasure')} /></Field>
          </>
        ) : (
          <p className="text-xs text-slate-500 sm:col-span-2">
            This item comes from TAFI, so its stock no., description, category and unit are edited on the Inventory items tab.
          </p>
        )}
      </div>
    </Modal>
  )
}

function BranchTab({ onNotice }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [branch, setBranch] = useState('')
  const [editing, setEditing] = useState(null)

  const load = useCallback(() => {
    controlApi.branchInventory().then(setRows).catch((err) => setError(err.message))
  }, [])
  useEffect(load, [load])

  const branches = useMemo(() => [...new Set((rows ?? []).map((r) => r.branch_name))].sort((a, b) => a.localeCompare(b)), [rows])
  const query = search.trim().toLocaleLowerCase()
  const filtered = useMemo(() => (rows ?? []).filter((r) => (!branch || r.branch_name === branch)
    && matches(query, [r.stock_no, r.category, r.item_description, r.unit_of_measure, r.branch_name])), [rows, query, branch])

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
        <Select value={branch} onChange={(e) => setBranch(e.target.value)} className="w-56" aria-label="Branch">
          <option value="">All branches</option>
          {branches.map((b) => <option key={b} value={b}>{b}</option>)}
        </Select>
        <SearchBox value={search} onChange={setSearch} placeholder="Search stock no., description, category or unit" />
        {rows && <span className="text-sm text-slate-500">{filtered.length} of {rows.length} items</span>}
      </div>
      {error && <div className="p-4"><Alert>{error}</Alert></div>}
      {!rows ? <p className="p-6 text-sm text-slate-500">Loading…</p> : (
        <Table head={['Branch', 'Stock no.', 'Category', 'Item description', 'Unit', 'Available', 'Re-order', '']}>
          {filtered.map((r) => (
            <tr key={r.branch_inventory_id}>
              <td className="whitespace-nowrap px-4 py-2.5">{r.branch_name}</td>
              <td className="whitespace-nowrap px-4 py-2.5 font-medium">{r.stock_no}</td>
              <td className="px-4 py-2.5">{r.category}</td>
              <td className="px-4 py-2.5">
                {r.item_description}
                {r.is_local && <Badge tone="amber" className="ml-2">Branch-only</Badge>}
              </td>
              <td className="px-4 py-2.5">{r.unit_of_measure}</td>
              <td className="px-4 py-2.5 tabular-nums">{qty(r.available)}</td>
              <td className="px-4 py-2.5 tabular-nums">{qty(r.branch_re_order_level)}</td>
              <td className="px-4 py-2.5 text-right"><EditButton label={`Edit ${r.item_description} at ${r.branch_name}`} onClick={() => setEditing(r)} /></td>
            </tr>
          ))}
        </Table>
      )}
      {rows && !filtered.length && <p className="p-6 text-sm text-slate-500">No branch inventory items match these filters.</p>}
      <BranchItemModal item={editing} onClose={() => setEditing(null)} onSaved={(msg) => { setEditing(null); onNotice(msg); load() }} />
    </Card>
  )
}

export default function InventoryEditor() {
  const [tab, setTab] = useState('items')
  const [notice, setNotice] = useState('')

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <p className="flex items-center gap-2 font-semibold text-slate-900"><Package className="size-5 text-amber-500" /> Inventory editor</p>
        <p className="mt-1 text-sm text-slate-500">
          Correct any inventory detail that was entered wrong, including quantities: catalog items, TAFI stock and barcodes, and
          every branch&apos;s inventory. Each change is saved in the audit log with the old and new values.
        </p>
        <div className="mt-4 inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Inventory">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setNotice('') }}
              className={cx('flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium',
                tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>
              <Icon className="size-4" aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
        {notice && <div className="mt-3"><Alert tone="green">{notice}</Alert></div>}
      </Card>
      {tab === 'items' && <ItemsTab onNotice={setNotice} />}
      {tab === 'barcodes' && <BarcodesTab onNotice={setNotice} />}
      {tab === 'branch' && <BranchTab onNotice={setNotice} />}
    </div>
  )
}
