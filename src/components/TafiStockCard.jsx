import { useEffect, useMemo, useState } from 'react'
import { Pencil } from 'lucide-react'
import FormModal from './FormModal'

/*
  TAFI stock card of one stock number, built from the FIFO batches: every batch received and every
  batch that went out (delivery, stock out, count correction), in time order, with the exact cost
  of each batch and a running balance (quantity and value). Shared by TAFI Admin and the Accountant;
  the page passes the loaders for its own session.

  Laid out like the Excel inventory stock card: per month a Beginning Inventory row (the balance
  carried from the month before), the lines, and a TOTAL row for the month. With onSaveEntry (the
  Accountant) each line's Reference and Description can be changed
  (migration 20261223150000_stock_card_excel_layout_and_accountant_reference).
*/

const peso = (value) => (value === null || value === undefined
  ? ''
  : `₱${Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const qty = (value) => (value === null || value === undefined ? '' : Number(value).toLocaleString('en-PH'))
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH_NAMES = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER']
// entry_date is YYYY-MM-DD (Manila): shown as 4-Dec-26, like the Excel card.
const shortDate = (date) => {
  const [year, month, day] = String(date).slice(0, 10).split('-')
  return `${Number(day)}-${MONTHS[Number(month) - 1]}-${year.slice(2)}`
}
const monthLabel = (key) => {
  const [year, month] = key.split('-')
  return `${MONTH_NAMES[Number(month) - 1]} ${year}`
}
const unitCostOf = (quantity, value, complete) => (complete && Number(quantity) > 0 ? Number(value) / Number(quantity) : null)

export default function TafiStockCard({ loadItems, loadCard, onSaveEntry }) {
  const [items, setItems] = useState([])
  const [itemsError, setItemsError] = useState('')
  const [stockNo, setStockNo] = useState('')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [month, setMonth] = useState('')
  const [editing, setEditing] = useState(null) // stock card line being edited

  useEffect(() => {
    let alive = true
    loadItems().then(({ data, error: loadError }) => {
      if (!alive) return
      if (loadError) return setItemsError(loadError.message)
      setItemsError('')
      setItems(data ?? [])
      setStockNo((current) => current || data?.[0]?.stock_no || '')
    })
    return () => { alive = false }
  }, [loadItems, reload])

  useEffect(() => {
    if (!stockNo) return undefined
    let alive = true
    setLoading(true)
    loadCard(stockNo).then(({ data, error: loadError }) => {
      if (!alive) return
      setLoading(false)
      if (loadError) return setError(loadError.message)
      setError('')
      setRows(data ?? [])
    })
    return () => { alive = false }
  }, [loadCard, stockNo, reload])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? items.filter((i) => `${i.stock_no} ${i.item_description}`.toLowerCase().includes(q)) : items
  }, [items, search])

  const item = items.find((i) => i.stock_no === stockNo)

  // Months in time order, each with its Beginning Inventory, lines and TOTAL.
  const months = useMemo(() => {
    const blocks = []
    let previous = { qty: 0, value: 0, complete: true }
    rows.forEach((row) => {
      const key = String(row.entry_date).slice(0, 7)
      let block = blocks[blocks.length - 1]
      if (!block || block.key !== key) {
        block = { key, opening: previous, rows: [], inQty: 0, inTotal: 0, outQty: 0, outTotal: 0, missing: false }
        blocks.push(block)
      }
      block.rows.push(row)
      block.inQty += Number(row.in_qty ?? 0)
      block.inTotal += Number(row.in_total ?? 0)
      block.outQty += Number(row.out_qty ?? 0)
      block.outTotal += Number(row.out_total ?? 0)
      block.missing = block.missing || (row.in_qty != null && row.in_unit_cost == null) || (row.out_qty != null && row.out_unit_cost == null)
      previous = { qty: Number(row.balance_qty), value: Number(row.balance_value), complete: row.value_complete !== false }
      block.closing = previous
    })
    return blocks
  }, [rows])
  // A month the chosen item has no lines in shows all months.
  const activeMonth = months.some((block) => block.key === month) ? month : ''
  const shownMonths = activeMonth ? months.filter((block) => block.key === activeMonth) : months
  const summary = useMemo(() => shownMonths.reduce((sum, block) => ({
    inQty: sum.inQty + block.inQty,
    inTotal: sum.inTotal + block.inTotal,
    outQty: sum.outQty + block.outQty,
    outTotal: sum.outTotal + block.outTotal,
    missing: sum.missing || block.missing,
    closing: block.closing,
  }), { inQty: 0, inTotal: 0, outQty: 0, outTotal: 0, missing: false, closing: null }), [shownMonths])
  const canEdit = Boolean(onSaveEntry)
  const columns = canEdit ? 13 : 12

  const balanceCells = (quantity, value, complete) => {
    const unitCost = unitCostOf(quantity, value, complete)
    return (
      <>
        <td className="text-right font-semibold">{qty(quantity)}</td>
        <td className="text-right">{unitCost === null ? (Number(quantity) > 0 ? '—' : '') : peso(unitCost).replace('₱', '')}</td>
        <td className="text-right">{complete ? peso(value) : '—'}</td>
      </>
    )
  }

  return (
    <div className="space-y-4">
      <div className="accountant-inventory-list-heading">
        <div>
          <h2>Inventory stock card</h2>
          <p className="text-sm text-slate-500">
            Every batch in and out, at the batch&apos;s own price, oldest first (FIFO). Each month starts with its Beginning Inventory and ends with its total.
            {canEdit ? ' Use the pencil to change a line’s Reference or Description.' : ''}
          </p>
        </div>
        <button type="button" className="accountant-inventory-add-toggle" onClick={() => setReload((n) => n + 1)} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {itemsError && <p className="accountant-inventory-error" role="alert">{itemsError}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search stock no. or item"
          className="min-w-[220px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          aria-label="Search items"
        />
        <select
          value={stockNo}
          onChange={(event) => setStockNo(event.target.value)}
          className="min-w-[280px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          aria-label="Item"
        >
          {!filteredItems.some((i) => i.stock_no === stockNo) && item && (
            <option value={item.stock_no}>{item.stock_no} — {item.item_description}</option>
          )}
          {filteredItems.map((i) => (
            <option key={i.stock_no} value={i.stock_no}>
              {i.stock_no} — {i.item_description} ({qty(i.on_hand)} on hand)
            </option>
          ))}
        </select>
        <select
          value={activeMonth}
          onChange={(event) => setMonth(event.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
          aria-label="Month"
        >
          <option value="">All months</option>
          {months.map((block) => (
            <option key={block.key} value={block.key}>{monthLabel(block.key)}</option>
          ))}
        </select>
      </div>

      {item && (
        <dl className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-500">Item</dt>
            <dd className="font-semibold">{item.item_description}</dd>
            <dd className="text-xs text-slate-500">{item.stock_no} · {item.unit_of_measure}</dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-500">Total in{activeMonth ? ` (${monthLabel(activeMonth)})` : ''}</dt>
            <dd className="font-semibold">{qty(summary.inQty)}</dd>
            <dd className="text-xs text-slate-500">{peso(summary.inTotal)}</dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-500">Total out{activeMonth ? ` (${monthLabel(activeMonth)})` : ''}</dt>
            <dd className="font-semibold">{qty(summary.outQty)}</dd>
            <dd className="text-xs text-slate-500">{peso(summary.outTotal)}</dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-500">Balance on hand{activeMonth ? ` (end of ${monthLabel(activeMonth)})` : ''}</dt>
            <dd className="font-semibold">{qty(summary.closing?.qty ?? 0)}</dd>
            <dd className="text-xs text-slate-500">{summary.closing?.complete === false ? 'Value incomplete' : peso(summary.closing?.value ?? 0)}</dd>
          </div>
        </dl>
      )}

      {summary.missing && (
        <p className="accountant-inventory-error" role="status">
          Some batches have no price yet, so the values are incomplete. The Accountant sets prices under Batches (FIFO).
        </p>
      )}
      {error && <p className="accountant-inventory-error" role="alert">{error}</p>}

      {!stockNo ? (
        <p className="accountant-inventory-empty">No items with stock yet.</p>
      ) : loading && !rows.length ? (
        <p className="accountant-inventory-empty" role="status">Loading stock card…</p>
      ) : rows.length === 0 ? (
        <p className="accountant-inventory-empty">No entries for this item.</p>
      ) : (
        <div className="accountant-inventory-table-wrap">
          <table className="accountant-inventory-table">
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>Date</th>
                <th scope="col" rowSpan={2}>Reference</th>
                <th scope="col" rowSpan={2}>Description</th>
                <th scope="colgroup" colSpan={3} className="bg-emerald-100! text-emerald-900!">IN (Purchases)</th>
                <th scope="colgroup" colSpan={3} className="bg-orange-100! text-orange-900!">OUT (Interbranch Transfers)</th>
                <th scope="col" rowSpan={2}>Balance Qty</th>
                <th scope="col" rowSpan={2}>Balance Unit Cost</th>
                <th scope="col" rowSpan={2}>Running Balance</th>
                {canEdit && <th scope="col" rowSpan={2}><span className="sr-only">Edit</span></th>}
              </tr>
              <tr>
                <th scope="col" className="bg-emerald-50!">Qty</th><th scope="col" className="bg-emerald-50!">Unit Cost</th><th scope="col" className="bg-emerald-50!">Total</th>
                <th scope="col" className="bg-orange-50!">Qty</th><th scope="col" className="bg-orange-50!">Unit Cost</th><th scope="col" className="bg-orange-50!">Total</th>
              </tr>
            </thead>
            <tbody>
              {shownMonths.map((block) => (
                <MonthBlock
                  key={block.key}
                  block={block}
                  canEdit={canEdit}
                  columns={columns}
                  balanceCells={balanceCells}
                  onEdit={setEditing}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <EditEntryModal
          entry={editing}
          onClose={() => setEditing(null)}
          onSave={async (reference, description) => {
            const errorMessage = await onSaveEntry(editing, reference, description)
            if (errorMessage) return errorMessage
            setEditing(null)
            setReload((n) => n + 1)
            return null
          }}
        />
      )}
    </div>
  )
}

function MonthBlock({ block, canEdit, columns, balanceCells, onEdit }) {
  return (
    <>
      <tr className="bg-slate-50">
        <td colSpan={3} className="italic">Beginning Inventory</td>
        <td colSpan={6} />
        {balanceCells(block.opening.qty, block.opening.value, block.opening.complete)}
        {canEdit && <td />}
      </tr>
      {block.rows.map((r) => (
        <tr key={`${r.entry_type}-${r.entry_id}`}>
          <td className="whitespace-nowrap">{shortDate(r.entry_date)}</td>
          <td>{r.reference}</td>
          <td>
            {r.description}
            <span className="block text-[11px] text-slate-400">
              Batch {r.batch_no}{r.edited ? ' · edited' : ''}
            </span>
          </td>
          <td className="text-right">{qty(r.in_qty)}</td>
          <td className={`text-right${r.in_qty != null && r.in_unit_cost == null ? ' text-rose-600' : ''}`}>
            {r.in_qty != null && r.in_unit_cost == null ? 'No price' : peso(r.in_unit_cost).replace('₱', '')}
          </td>
          <td className="text-right">{peso(r.in_total)}</td>
          <td className="text-right">{qty(r.out_qty)}</td>
          <td className={`text-right${r.out_qty != null && r.out_unit_cost == null ? ' text-rose-600' : ''}`}>
            {r.out_qty != null && r.out_unit_cost == null ? 'No price' : peso(r.out_unit_cost).replace('₱', '')}
          </td>
          <td className="text-right">{peso(r.out_total)}</td>
          {balanceCells(r.balance_qty, r.balance_value, r.value_complete)}
          {canEdit && (
            <td>
              <button
                type="button"
                className="text-slate-500 hover:text-slate-900"
                title="Edit reference and description"
                aria-label={`Edit the reference of the ${shortDate(r.entry_date)} line`}
                onClick={() => onEdit(r)}
              >
                <Pencil size={14} aria-hidden="true" />
              </button>
            </td>
          )}
        </tr>
      ))}
      <tr className="bg-sky-100 font-bold">
        <td>TOTAL</td>
        <td>{monthLabel(block.key).split(' ')[0]}</td>
        <td />
        <td className="text-right">{qty(block.inQty)}</td>
        <td />
        <td className="text-right">{peso(block.inTotal)}</td>
        <td className="text-right">{qty(block.outQty)}</td>
        <td />
        <td className="text-right">{peso(block.outTotal)}</td>
        {balanceCells(block.closing.qty, block.closing.value, block.closing.complete)}
        {canEdit && <td />}
      </tr>
      <tr aria-hidden="true"><td colSpan={columns} className="h-2 p-0!" /></tr>
    </>
  )
}

function EditEntryModal({ entry, onClose, onSave }) {
  const [reference, setReference] = useState(entry.reference ?? '')
  const [description, setDescription] = useState(entry.description ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    // The automatic text is not stored: saving it (or nothing) keeps the line automatic.
    const ref = reference.trim()
    const desc = description.trim()
    const message = await onSave(
      ref === (entry.default_reference ?? '') ? '' : ref,
      desc === (entry.default_description ?? '') ? '' : desc
    )
    setSaving(false)
    if (message) setError(message)
  }

  return (
    <FormModal
      title="Edit stock card line"
      subtitle={`${shortDate(entry.entry_date)} · ${entry.entry_type === 'in' ? `In ${qty(entry.in_qty)}` : `Out ${qty(entry.out_qty)}`} · Batch ${entry.batch_no}`}
      icon={Pencil}
      size="sm"
      busy={saving}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        {error && <p className="accountant-inventory-error" role="alert">{error}</p>}
        <label>
          <span>Reference</span>
          <input
            type="text"
            value={reference}
            maxLength={200}
            placeholder={entry.default_reference || 'e.g. Sales Invoice'}
            onChange={(event) => setReference(event.target.value)}
          />
        </label>
        <label>
          <span>Description</span>
          <input
            type="text"
            value={description}
            maxLength={300}
            placeholder={entry.default_description || 'e.g. SI No. 6119635816'}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <p className="text-xs text-slate-500">
          Leave a field empty to use the automatic text{entry.default_reference ? ` (“${entry.default_reference}”${entry.default_description ? ` / “${entry.default_description}”` : ''})` : ''}.
          This changes the stock card only, not the batch or the HOITF.
        </p>
        <div className="fm-actions">
          <button type="button" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="accountant-inventory-submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </FormModal>
  )
}
