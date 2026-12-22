import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Layers, PackagePlus, Pencil } from 'lucide-react'
import FormModal from './FormModal'
import {
  listTafiAdminStockBatches,
  receiveTafiAdminStock,
  setTafiAdminStockBatchCost,
  updateTafiAdminStockBatchDetails,
} from '../lib/supabase'

/*
  TAFI Admin > TAFI Stock Inventory > Batches (FIFO).

  Every stock-in is its own batch: when it was received, how many, the price per item, the DR /
  reference and how many are left. Items with the same barcode from different deliveries stay
  apart, so old and new stock can be told apart. Deliveries to branches take the oldest batch
  first ("Goes out next"), at that batch's price (migration 20261222120000_tafi_stock_batches_fifo).
*/

const peso = (value) => (value === null || value === undefined || value === ''
  ? '—'
  : `₱${Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const qty = (value) => Number(value ?? 0).toLocaleString('en-PH')
const when = (value) => (value
  ? new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value))
  : '')
const SOURCE_LABEL = { opening: 'Opening stock', adjustment: 'Count correction', receive: 'Received', scan: 'Scanned in' }

function statusOf(batch) {
  if (Number(batch.quantity_remaining) === 0) return { label: 'Used up', tone: 'bg-slate-100 text-slate-500' }
  if (batch.fifo_order === 1) return { label: 'Goes out next', tone: 'bg-emerald-100 text-emerald-800' }
  return { label: `Waiting · ${batch.fifo_order - 1} batch${batch.fifo_order - 1 === 1 ? '' : 'es'} before it`, tone: 'bg-amber-100 text-amber-800' }
}

export default function TafiStockBatches({ sessionToken, stockItems = [] }) {
  const [batches, setBatches] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [showUsedUp, setShowUsedUp] = useState(false)
  const [receiveOpen, setReceiveOpen] = useState(false)
  const [editing, setEditing] = useState(null) // batch being edited

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error: loadError } = await listTafiAdminStockBatches(sessionToken, true)
    setLoading(false)
    if (loadError) {
      setError(loadError.message)
      return
    }
    setError('')
    setBatches(data ?? [])
  }, [sessionToken])

  useEffect(() => { load() }, [load])

  const knownBarcodes = useMemo(() => {
    const map = new Map()
    batches.forEach((b) => map.set(b.barcode, b))
    return map
  }, [batches])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return batches.filter((b) => (showUsedUp || Number(b.quantity_remaining) > 0)
      && (!q || `${b.barcode} ${b.stock_no} ${b.item_description} ${b.batch_no} ${b.reference ?? ''}`.toLowerCase().includes(q)))
  }, [batches, search, showUsedUp])

  const missingPrice = batches.filter((b) => Number(b.quantity_remaining) > 0 && b.unit_cost === null).length

  return (
    <div className="space-y-4">
      <div className="accountant-inventory-list-heading">
        <div>
          <h2>Batches (first in, first out)</h2>
          <p className="text-sm text-slate-500">
            Each stock-in is its own batch with its time, price and DR / reference. Deliveries to branches take the
            batch marked <strong>Goes out next</strong> first.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="accountant-inventory-add-toggle" onClick={() => setReceiveOpen(true)}>
            <PackagePlus size={16} aria-hidden="true" /> Receive stock
          </button>
          <button type="button" className="accountant-inventory-add-toggle" onClick={load} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {missingPrice > 0 && (
        <p className="accountant-inventory-error" role="status">
          {missingPrice} batch{missingPrice === 1 ? '' : 'es'} with stock left {missingPrice === 1 ? 'has' : 'have'} no price yet.
          Set the price so deliveries and the stock card have the right cost.
        </p>
      )}
      {error && <p className="accountant-inventory-error" role="alert">{error}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search barcode, item, batch or DR"
          className="min-w-[260px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          aria-label="Search batches"
        />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showUsedUp} onChange={(event) => setShowUsedUp(event.target.checked)} />
          Show used-up batches
        </label>
      </div>

      {loading && !batches.length ? (
        <p className="accountant-inventory-empty" role="status">Loading batches…</p>
      ) : visible.length === 0 ? (
        <p className="accountant-inventory-empty">No batches to show.</p>
      ) : (
        <div className="accountant-inventory-table-wrap">
          <table className="accountant-inventory-table">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Barcode</th>
                <th scope="col">Batch</th>
                <th scope="col">Received</th>
                <th scope="col">Qty in</th>
                <th scope="col">Left</th>
                <th scope="col">Price / item</th>
                <th scope="col">Value left</th>
                <th scope="col">DR / reference</th>
                <th scope="col">Status</th>
                <th scope="col"><span className="sr-only">Edit</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((b) => {
                const status = statusOf(b)
                return (
                  <tr key={b.batch_id} className={Number(b.quantity_remaining) === 0 ? 'opacity-60' : ''}>
                    <td>
                      <span className="block font-medium">{b.item_description}</span>
                      <span className="block text-xs text-slate-500">{b.stock_no} · {b.unit_of_measure}</span>
                    </td>
                    <td className="font-mono text-xs">{b.barcode}</td>
                    <td>
                      <span className="block font-semibold">{b.batch_no}</span>
                      <span className="block text-xs text-slate-500">{SOURCE_LABEL[b.source] ?? b.source}</span>
                    </td>
                    <td>
                      <span className="block">{when(b.received_at)}</span>
                      {b.received_by && <span className="block text-xs text-slate-500">by {b.received_by}</span>}
                    </td>
                    <td>{qty(b.quantity_in)}</td>
                    <td className="font-semibold">{qty(b.quantity_remaining)}</td>
                    <td className={b.unit_cost === null ? 'font-semibold text-rose-600' : ''}>{b.unit_cost === null ? 'No price' : peso(b.unit_cost)}</td>
                    <td>{peso(b.remaining_value)}</td>
                    <td>
                      {b.reference && <span className="block">{b.reference}</span>}
                      {b.note && <span className="block text-xs text-slate-500">{b.note}</span>}
                    </td>
                    <td><span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${status.tone}`}>{status.label}</span></td>
                    <td>
                      <button type="button" className="accountant-inventory-add-toggle" onClick={() => setEditing(b)} aria-label={`Edit ${b.batch_no}`}>
                        <Pencil size={14} aria-hidden="true" /> Edit
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {receiveOpen && (
        <ReceiveStock
          sessionToken={sessionToken}
          stockItems={stockItems}
          knownBarcodes={knownBarcodes}
          onSaved={load}
          onClose={() => setReceiveOpen(false)}
        />
      )}
      {editing && (
        <EditBatch
          sessionToken={sessionToken}
          batch={editing}
          onSaved={() => { setEditing(null); load() }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

// Every word typed must appear in the stock no. or the item name, in any order.
function filterItems(items, search) {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return items
  return items.filter((item) => {
    const text = `${item.stock_no} ${item.item_description}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

// Receive one batch. Stays open after saving so the next delivery line can be scanned at once.
function ReceiveStock({ sessionToken, stockItems, knownBarcodes, onSaved, onClose }) {
  const [barcode, setBarcode] = useState('')
  const [stockInventoryId, setStockInventoryId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unitCost, setUnitCost] = useState('')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const quantityRef = useRef(null)
  const barcodeRef = useRef(null)

  const [itemSearch, setItemSearch] = useState('')
  const filteredItems = useMemo(() => filterItems(stockItems, itemSearch), [stockItems, itemSearch])
  const known = knownBarcodes.get(barcode.trim())
  const selectedItem = stockItems.find((item) => item.stock_inventory_id === stockInventoryId)

  const submit = async (event) => {
    event.preventDefault()
    if (busy) return
    const amount = Number(quantity)
    const price = Number(unitCost)
    if (!barcode.trim()) return setError('Scan or type the barcode.')
    if (!Number.isInteger(amount) || amount < 1) return setError('Quantity must be a whole number of 1 or more.')
    if (unitCost === '' || !Number.isFinite(price) || price < 0) return setError('Enter the price per item.')
    if (!known && !stockInventoryId) return setError('This barcode is new. Choose the inventory item it belongs to.')
    setBusy(true)
    setError('')
    const { data, error: saveError } = await receiveTafiAdminStock(sessionToken, {
      barcode: barcode.trim(),
      quantity: amount,
      unitCost: Math.round(price * 100) / 100,
      reference: reference.trim(),
      note: note.trim(),
      stockInventoryId: known ? null : stockInventoryId,
    })
    setBusy(false)
    if (saveError) return setError(saveError.message)
    const saved = Array.isArray(data) ? data[0] : data
    setNotice(`Saved as ${saved?.batch_no ?? 'a new batch'}: ${amount.toLocaleString('en-PH')} × ${saved?.item_description ?? ''} at ${peso(price)}, received ${when(saved?.received_at)}.`)
    // Keep the DR / reference (usually the same for the whole delivery); clear the line.
    setBarcode('')
    setStockInventoryId('')
    setItemSearch('')
    setQuantity('')
    setUnitCost('')
    setNote('')
    onSaved()
    window.requestAnimationFrame(() => barcodeRef.current?.focus())
  }

  return (
    <FormModal
      title="Receive stock"
      subtitle="Each save is a new batch, stamped with the date and time. Deliveries to branches use the oldest batch first."
      icon={Layers}
      busy={busy}
      onClose={onClose}
    >
      <form className="accountant-inventory-form" onSubmit={submit}>
        {error && <p className="accountant-inventory-error" role="alert">{error}</p>}
        {notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}
        <label>
          <span>Barcode</span>
          <input
            ref={barcodeRef}
            value={barcode}
            onChange={(event) => { setBarcode(event.target.value); setNotice('') }}
            // A scanner types the code and presses Enter: go on to the quantity instead of saving.
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                quantityRef.current?.focus()
              }
            }}
            placeholder="Scan or type the barcode"
            autoComplete="off"
            required
          />
        </label>
        {barcode.trim() && (known ? (
          <p className="text-sm text-slate-600">
            <strong>{known.item_description}</strong> · {known.stock_no} · {known.unit_of_measure}
          </p>
        ) : (
          <label>
            <span>Inventory item (new barcode)</span>
            <input
              type="search"
              value={itemSearch}
              onChange={(event) => {
                const next = event.target.value
                setItemSearch(next)
                const matches = filterItems(stockItems, next)
                // One match left: pick it. The picked item no longer in the list: clear it.
                if (matches.length === 1) setStockInventoryId(matches[0].stock_inventory_id)
                else if (!matches.some((item) => item.stock_inventory_id === stockInventoryId)) setStockInventoryId('')
              }}
              placeholder="Search stock no. or item name"
              autoComplete="off"
              aria-label="Search inventory items"
            />
            <select value={stockInventoryId} onChange={(event) => setStockInventoryId(event.target.value)} required>
              <option value="">
                {filteredItems.length
                  ? `Select the item this barcode belongs to (${filteredItems.length} found)`
                  : 'No item matches the search'}
              </option>
              {filteredItems.map((item) => (
                <option key={item.stock_inventory_id} value={item.stock_inventory_id}>
                  {item.stock_no} — {item.item_description}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label>
          <span>Quantity{selectedItem?.unit_of_measure || known?.unit_of_measure ? ` (${selectedItem?.unit_of_measure ?? known?.unit_of_measure})` : ''}</span>
          <input ref={quantityRef} type="number" min="1" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
        </label>
        <label>
          <span>Price per item (₱)</span>
          <input type="number" min="0" step="0.01" value={unitCost} onChange={(event) => setUnitCost(event.target.value)} required />
        </label>
        {quantity && unitCost && Number(quantity) > 0 && (
          <p className="text-sm text-slate-600">Batch total: <strong>{peso(Number(quantity) * Number(unitCost))}</strong></p>
        )}
        <label>
          <span>DR / reference no.</span>
          <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="e.g. DR-10234" autoComplete="off" />
        </label>
        <label>
          <span>Note (optional)</span>
          <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Supplier, expiry date…" autoComplete="off" />
        </label>
        <div className="fm-actions">
          <button type="button" onClick={onClose} disabled={busy}>Done</button>
          <button type="submit" className="accountant-inventory-submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save batch'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}

function EditBatch({ sessionToken, batch, onSaved, onClose }) {
  const [unitCost, setUnitCost] = useState(batch.unit_cost === null ? '' : String(Number(batch.unit_cost)))
  const [reference, setReference] = useState(batch.reference ?? '')
  const [note, setNote] = useState(batch.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const used = Number(batch.quantity_in) - Number(batch.quantity_remaining)

  const submit = async (event) => {
    event.preventDefault()
    const price = unitCost === '' ? null : Math.round(Number(unitCost) * 100) / 100
    if (price !== null && (!Number.isFinite(price) || price < 0)) return setError('Enter a price of zero or more.')
    setBusy(true)
    setError('')
    const original = batch.unit_cost === null ? null : Number(batch.unit_cost)
    if (price !== original) {
      const { error: costError } = await setTafiAdminStockBatchCost(sessionToken, batch.batch_id, price)
      if (costError) {
        setBusy(false)
        return setError(costError.message)
      }
    }
    if (reference !== (batch.reference ?? '') || note !== (batch.note ?? '')) {
      const { error: detailError } = await updateTafiAdminStockBatchDetails(sessionToken, batch.batch_id, reference, note)
      if (detailError) {
        setBusy(false)
        return setError(detailError.message)
      }
    }
    setBusy(false)
    onSaved()
  }

  return (
    <FormModal title={`Edit ${batch.batch_no}`} subtitle={`${batch.item_description} · received ${when(batch.received_at)}`} icon={Pencil} busy={busy} onClose={onClose}>
      <form className="accountant-inventory-form" onSubmit={submit}>
        {error && <p className="accountant-inventory-error" role="alert">{error}</p>}
        <label>
          <span>Price per item (₱)</span>
          <input type="number" min="0" step="0.01" value={unitCost} onChange={(event) => setUnitCost(event.target.value)} />
        </label>
        {used > 0 && (
          <p className="text-xs text-slate-500">
            {used.toLocaleString('en-PH')} already went out of this batch. A new price also corrects their cost on the TAFI stock card;
            what a branch was already charged stays as delivered.
          </p>
        )}
        <label>
          <span>DR / reference no.</span>
          <input value={reference} onChange={(event) => setReference(event.target.value)} autoComplete="off" />
        </label>
        <label>
          <span>Note</span>
          <input value={note} onChange={(event) => setNote(event.target.value)} autoComplete="off" />
        </label>
        <div className="fm-actions">
          <button type="button" onClick={onClose} disabled={busy}>Close</button>
          <button type="submit" className="accountant-inventory-submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </FormModal>
  )
}
