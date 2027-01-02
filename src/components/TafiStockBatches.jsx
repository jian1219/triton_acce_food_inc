import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ImageIcon, Layers, PackagePlus, Pencil } from 'lucide-react'
import FormModal from './FormModal'
import { rankBatchesByItem } from '../lib/stockFifo'
import { ReceiptDialog, ReceiptPicker, uploadReceiptPhotos } from './ReceiptPhotos'
import {
  linkReceiptPhotos,
  listAccountantStockBatches,
  listReceiptPhotos,
  listTafiAdminStockBatches,
  receiveTafiAdminStock,
  setAccountantStockBatchCost,
  setTafiAdminStockBatchCost,
  updateTafiAdminStockBatchDetails,
} from '../lib/supabase'
import { useViewOnly } from '../lib/viewOnly'

/*
  TAFI Admin > TAFI Stock Inventory > Batches (FIFO).

  Every stock-in is its own batch: when it was received, how many, the price per item, the DR /
  reference and how many are left. Items with the same barcode from different deliveries stay
  apart, so old and new stock can be told apart. The oldest batch of an item, across all its
  barcodes, is marked "Goes out next" (lib/stockFifo.js). A delivery takes the oldest batch of the
  scanned barcode, at that batch's price (migration 20261222120000_tafi_stock_batches_fifo).

  The TAFI Admin and the Accountant can both set the price of a batch right in the table
  (migration 20270102160000_tafi_admin_sets_batch_prices); the row shows who set it last.
  - role "tafi": also receives stock (quantity + DR, price optional) and edits DR / note.
  - The Owner only views: prices are read-only.
*/

const peso = (value) => (value === null || value === undefined || value === ''
  ? '—'
  : `₱${Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const qty = (value) => Number(value ?? 0).toLocaleString('en-PH')
const when = (value) => (value
  ? new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value))
  : '')
const PRICE_PATTERN = /^\d+(\.\d{1,2})?$/
const SOURCE_LABEL = { opening: 'Opening stock', adjustment: 'Count correction', receive: 'Received', scan: 'Scanned in' }

function statusOf(batch) {
  if (Number(batch.quantity_remaining) === 0) return { label: 'Used up', tone: 'bg-slate-100 text-slate-500' }
  if (batch.fifo_order === 1) return { label: 'Goes out next', tone: 'bg-emerald-100 text-emerald-800' }
  return { label: `Waiting · ${batch.fifo_order - 1} batch${batch.fifo_order - 1 === 1 ? '' : 'es'} before it`, tone: 'bg-amber-100 text-amber-800' }
}

export default function TafiStockBatches({ sessionToken, stockItems = [], role = 'tafi' }) {
  const viewOnly = useViewOnly()
  const isAccountant = role === 'accountant'
  const [batches, setBatches] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [showUsedUp, setShowUsedUp] = useState(false)
  const [onlyNoPrice, setOnlyNoPrice] = useState(false)
  const [receiveOpen, setReceiveOpen] = useState(false)
  const [editing, setEditing] = useState(null) // batch being edited
  const [receipts, setReceipts] = useState(new Map()) // batch id -> its receipt photos
  const [receiptBatch, setReceiptBatch] = useState(null) // batch whose receipt is open
  const [onlyNoReceipt, setOnlyNoReceipt] = useState(false)

  const loadReceipts = useCallback(async () => {
    const { data, error: loadError } = await listReceiptPhotos(sessionToken)
    if (loadError) return setError(loadError.message)
    const map = new Map()
    for (const photo of data ?? []) map.set(String(photo.batch_id), [...(map.get(String(photo.batch_id)) ?? []), photo])
    setReceipts(map)
  }, [sessionToken])
  const receiptsOf = (batch) => receipts.get(String(batch.batch_id)) ?? []

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error: loadError } = await (isAccountant ? listAccountantStockBatches : listTafiAdminStockBatches)(sessionToken, true)
    setLoading(false)
    if (loadError) {
      setError(loadError.message)
      return
    }
    setError('')
    setBatches(rankBatchesByItem(data ?? []))
    await loadReceipts()
  }, [sessionToken, isAccountant, loadReceipts])

  // A price saved in the table updates that row at once.
  const priceSaved = (batchId, unitCost) => setBatches((current) => current.map((b) => (
    b.batch_id === batchId
      ? { ...b, unit_cost: unitCost, remaining_value: Math.round(Number(b.quantity_remaining) * unitCost * 100) / 100, priced_at: new Date().toISOString(), priced_by: 'you' }
      : b
  )))

  useEffect(() => { load() }, [load])

  const knownBarcodes = useMemo(() => {
    const map = new Map()
    batches.forEach((b) => map.set(b.barcode, b))
    return map
  }, [batches])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    const words = q.split(/\s+/).filter(Boolean)
    return batches.filter((b) => (showUsedUp || Number(b.quantity_remaining) > 0)
      && (!onlyNoPrice || b.unit_cost === null)
      && (!onlyNoReceipt || (b.source === 'receive' && !receipts.has(String(b.batch_id))))
      && words.every((w) => `${b.barcode} ${b.stock_no} ${b.item_description} ${b.batch_no} ${b.reference ?? ''}`.toLowerCase().includes(w)))
  }, [batches, search, showUsedUp, onlyNoPrice, onlyNoReceipt, receipts])

  const missingPrice = batches.filter((b) => Number(b.quantity_remaining) > 0 && b.unit_cost === null).length

  return (
    <div className="space-y-4">
      <div className="accountant-inventory-list-heading">
        <div>
          <h2>Batches (first in, first out)</h2>
          <p className="text-sm text-slate-500">
            {isAccountant
              ? <>Each stock-in is its own batch with its time and DR / reference. The oldest batch of each item, across all its barcodes, is marked <strong>Goes out next</strong>: send that one first. Set the final price per item of each batch from its DR: deliveries and the stock card use these prices, and deliveries already sent without a price get it when you save.</>
              : <>Each stock-in is its own batch with its time and DR / reference. The oldest batch of each item, across all its barcodes, is marked <strong>Goes out next</strong>: send that one first.{!viewOnly && <> Type the price per item in the <strong>Price / item</strong> column: you or the Accountant can set it, and deliveries already sent without a price get it when you save.</>}</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isAccountant && (
            <button data-write type="button" className="accountant-inventory-add-toggle" onClick={() => setReceiveOpen(true)}>
              <PackagePlus size={16} aria-hidden="true" /> Receive stock
            </button>
          )}
          <button type="button" className="accountant-inventory-add-toggle" onClick={load} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {missingPrice > 0 && (
        <p className="accountant-inventory-error" role="status">
          {missingPrice} batch{missingPrice === 1 ? '' : 'es'} with stock left {missingPrice === 1 ? 'has' : 'have'} no price yet.
          {!viewOnly && ' Set the price so deliveries and the stock card have the right cost.'}
        </p>
      )}
      {error && <p className="accountant-inventory-error" role="alert">{error}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search barcode, item, batch or DR"
          className="min-w-65 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          aria-label="Search batches"
        />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showUsedUp} onChange={(event) => setShowUsedUp(event.target.checked)} />
          Show used-up batches
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={onlyNoPrice} onChange={(event) => setOnlyNoPrice(event.target.checked)} />
          Only batches without a price
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={onlyNoReceipt} onChange={(event) => setOnlyNoReceipt(event.target.checked)} />
          Only received without a receipt photo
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
                {!isAccountant && <th data-write scope="col"><span className="sr-only">Edit</span></th>}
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
                    <td>
                      {!viewOnly ? (
                        <PriceCell sessionToken={sessionToken} batch={b} savePrice={isAccountant ? setAccountantStockBatchCost : setTafiAdminStockBatchCost} onSaved={priceSaved} />
                      ) : b.unit_cost === null ? (
                        <span className="font-semibold text-rose-600">No price yet</span>
                      ) : (
                        <span className="whitespace-nowrap">{peso(b.unit_cost)}</span>
                      )}
                      {b.priced_by && b.unit_cost !== null && (
                        <span className="block text-xs text-slate-500">by {b.priced_by}{b.priced_at ? ` · ${when(b.priced_at)}` : ''}</span>
                      )}
                    </td>
                    <td>{peso(b.remaining_value)}</td>
                    <td>
                      {b.reference && <span className="block">{b.reference}</span>}
                      {b.note && <span className="block text-xs text-slate-500">{b.note}</span>}
                      {receiptsOf(b).length > 0 ? (
                        <button type="button" onClick={() => setReceiptBatch(b)} aria-label={`Receipt photos of ${b.batch_no}`}
                          className="mt-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-800 ring-1 ring-brand-200 hover:bg-brand-100">
                          <ImageIcon size={14} aria-hidden="true" /> Receipt{receiptsOf(b).length > 1 ? ` (${receiptsOf(b).length})` : ''}
                        </button>
                      ) : b.source === 'receive' && (isAccountant ? (
                        <span className="mt-1 block text-xs text-slate-500">No receipt photo</span>
                      ) : (
                        <button data-write type="button" onClick={() => setReceiptBatch(b)} aria-label={`Add a receipt photo to ${b.batch_no}`}
                          className="mt-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-300 hover:bg-amber-50">
                          <ImageIcon size={14} aria-hidden="true" /> Add receipt
                        </button>
                      ))}
                    </td>
                    <td><span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${status.tone}`}>{status.label}</span></td>
                    {!isAccountant && (
                      <td data-write>
                        <button type="button" className="accountant-inventory-add-toggle" onClick={() => setEditing(b)} aria-label={`Edit ${b.batch_no}`}>
                          <Pencil size={14} aria-hidden="true" /> Edit
                        </button>
                      </td>
                    )}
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
      {receiptBatch && (
        <ReceiptDialog sessionToken={sessionToken} batch={receiptBatch} photos={receiptsOf(receiptBatch)} canAdd={!isAccountant && !viewOnly}
          onChanged={loadReceipts} onClose={() => setReceiptBatch(null)} />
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
  const [price, setPrice] = useState('')
  const [reference, setReference] = useState('')
  const [receiptPhotos, setReceiptPhotos] = useState([])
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
    if (!barcode.trim()) return setError('Scan or type the barcode.')
    if (!Number.isInteger(amount) || amount < 1) return setError('Quantity must be a whole number of 1 or more.')
    if (price.trim() && !PRICE_PATTERN.test(price.trim())) return setError('Price per item must be zero or more, with up to 2 decimals.')
    if (!known && !stockInventoryId) return setError('This barcode is new. Choose the inventory item it belongs to.')
    setBusy(true)
    setError('')
    // The photos first: if they cannot be sent, nothing is received yet.
    try {
      await uploadReceiptPhotos(sessionToken, receiptPhotos)
    } catch (err) {
      setBusy(false)
      return setError(err.message)
    }
    const { data, error: saveError } = await receiveTafiAdminStock(sessionToken, {
      barcode: barcode.trim(),
      quantity: amount,
      unitCost: price.trim() ? Number(price) : null, // no price: it can be set later in the list
      reference: reference.trim(),
      note: note.trim(),
      stockInventoryId: known ? null : stockInventoryId,
    })
    if (saveError) {
      setBusy(false)
      return setError(saveError.message)
    }
    const saved = Array.isArray(data) ? data[0] : data
    let linkError = null
    if (receiptPhotos.length) ({ error: linkError } = await linkReceiptPhotos(sessionToken, saved?.batch_id, receiptPhotos.map((photo) => photo.id)))
    setBusy(false)
    setNotice(`Saved as ${saved?.batch_no ?? 'a new batch'}: ${amount.toLocaleString('en-PH')} × ${saved?.item_description ?? ''}, received ${when(saved?.received_at)}${receiptPhotos.length && !linkError ? ', with the receipt photo' : ''}.`)
    if (linkError) setError(`The stock was saved, but the receipt photo was not added: ${linkError.message} Use Add receipt in the list.`)
    // Keep the DR / reference and its photo (usually the same for the whole delivery); clear the line.
    setBarcode('')
    setStockInventoryId('')
    setItemSearch('')
    setQuantity('')
    setPrice('')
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
          <span>Price per item (optional)</span>
          <input type="number" min="0" step="0.01" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="Or set it later" />
        </label>
        <label>
          <span>DR / reference no.</span>
          <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="e.g. DR-10234" autoComplete="off" />
        </label>
        <div role="group" aria-label="Receipt photo">
          <p className="mb-1.5 text-sm font-semibold text-slate-900">Photo of the receipt</p>
          <ReceiptPicker photos={receiptPhotos} onChange={setReceiptPhotos} disabled={busy} />
          <p className="mt-1.5 text-xs text-slate-500">It stays here for the next items of the same delivery. For another delivery, remove it and add the new receipt.</p>
        </div>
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
  const [reference, setReference] = useState(batch.reference ?? '')
  const [note, setNote] = useState(batch.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    const { error: detailError } = await updateTafiAdminStockBatchDetails(sessionToken, batch.batch_id, reference, note)
    setBusy(false)
    if (detailError) return setError(detailError.message)
    onSaved()
  }

  return (
    <FormModal title={`Edit ${batch.batch_no}`} subtitle={`${batch.item_description} · received ${when(batch.received_at)}`} icon={Pencil} busy={busy} onClose={onClose}>
      <form className="accountant-inventory-form" onSubmit={submit}>
        {error && <p className="accountant-inventory-error" role="alert">{error}</p>}
        <p className="text-sm text-slate-600">
          Price per item: <strong>{batch.unit_cost === null ? 'no price yet' : peso(batch.unit_cost)}</strong>. Change it in the Price / item column of the list.
        </p>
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

// Price per item of one batch, typed right in the table (Enter or the check saves).
function PriceCell({ sessionToken, batch, savePrice, onSaved }) {
  const original = batch.unit_cost === null ? '' : String(Number(batch.unit_cost))
  const [draft, setDraft] = useState(original)
  const [shown, setShown] = useState(original)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [savedFlash, setSavedFlash] = useState(false)
  // Another person set the price and the list was refreshed: show the new price.
  if (shown !== original) {
    setShown(original)
    setDraft(original)
  }
  const changed = draft.trim() === '' || original === '' ? draft.trim() !== original : Number(draft) !== Number(original)

  const save = async (event) => {
    event.preventDefault()
    if (!changed || busy) return
    const price = Number(draft)
    if (!PRICE_PATTERN.test(draft.trim()) || !Number.isFinite(price)) {
      return setError('Zero or more, up to 2 decimals.')
    }
    setBusy(true)
    setError('')
    const { error: saveError } = await savePrice(sessionToken, batch.batch_id, price)
    setBusy(false)
    if (saveError) return setError(saveError.message)
    setSavedFlash(true)
    window.setTimeout(() => setSavedFlash(false), 1500)
    onSaved(batch.batch_id, price)
  }

  return (
    <form onSubmit={save} className="min-w-36">
      <div className="flex items-center gap-1">
        <span className="text-slate-500">₱</span>
        <input
          type="number"
          min="0"
          step="0.01"
          value={draft}
          onChange={(event) => { setDraft(event.target.value); setError('') }}
          placeholder="Set price"
          aria-label={`Price per item of ${batch.batch_no}`}
          disabled={busy}
          className={`w-24 rounded-lg border px-2 py-1 text-sm ${batch.unit_cost === null ? 'border-rose-300 bg-rose-50' : 'border-slate-200 bg-white'}`}
        />
        {changed && (
          <button type="submit" disabled={busy} className="tafi-barcode-price-action" aria-label={`Save price of ${batch.batch_no}`} title="Save price">
            <Check size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      {busy && <span className="block text-xs text-slate-500">Saving…</span>}
      {savedFlash && <span className="block text-xs font-semibold text-emerald-700">Saved</span>}
      {error && <span className="block text-xs text-rose-600" role="alert">{error}</span>}
    </form>
  )
}
