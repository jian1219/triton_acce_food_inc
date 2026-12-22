import { useEffect, useMemo, useState } from 'react'

/*
  TAFI stock card of one stock number, built from the FIFO batches: every batch received and every
  batch that went out (delivery, stock out, count correction), in time order, with the exact cost
  of each batch and a running balance (quantity and value). Shared by TAFI Admin and the Accountant;
  the page passes the loaders for its own session.
*/

const peso = (value) => (value === null || value === undefined
  ? ''
  : `₱${Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const qty = (value) => (value === null || value === undefined ? '' : Number(value).toLocaleString('en-PH'))
const when = (value) => new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
}).format(new Date(value))

export default function TafiStockCard({ loadItems, loadCard }) {
  const [items, setItems] = useState([])
  const [itemsError, setItemsError] = useState('')
  const [stockNo, setStockNo] = useState('')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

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
  const totals = useMemo(() => rows.reduce((sum, r) => ({
    inQty: sum.inQty + Number(r.in_qty ?? 0),
    inTotal: sum.inTotal + Number(r.in_total ?? 0),
    outQty: sum.outQty + Number(r.out_qty ?? 0),
    outTotal: sum.outTotal + Number(r.out_total ?? 0),
    missing: sum.missing || (r.in_qty != null && r.in_unit_cost == null) || (r.out_qty != null && r.out_unit_cost == null),
  }), { inQty: 0, inTotal: 0, outQty: 0, outTotal: 0, missing: false }), [rows])
  const last = rows[rows.length - 1]

  return (
    <div className="space-y-4">
      <div className="accountant-inventory-list-heading">
        <div>
          <h2>Stock card</h2>
          <p className="text-sm text-slate-500">
            Every batch in and out, at the batch&apos;s own price, oldest first. The balance is what is left on hand and its value.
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
      </div>

      {item && (
        <dl className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-500">Item</dt>
            <dd className="font-semibold">{item.item_description}</dd>
            <dd className="text-xs text-slate-500">{item.stock_no} · {item.unit_of_measure}</dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-500">Total in</dt>
            <dd className="font-semibold">{qty(totals.inQty)}</dd>
            <dd className="text-xs text-slate-500">{peso(totals.inTotal)}</dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-500">Total out</dt>
            <dd className="font-semibold">{qty(totals.outQty)}</dd>
            <dd className="text-xs text-slate-500">{peso(totals.outTotal)}</dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-500">Balance on hand</dt>
            <dd className="font-semibold">{qty(last?.balance_qty ?? 0)}</dd>
            <dd className="text-xs text-slate-500">{last?.value_complete === false ? 'Value incomplete' : peso(last?.balance_value ?? 0)}</dd>
          </div>
        </dl>
      )}

      {totals.missing && (
        <p className="accountant-inventory-error" role="status">
          Some batches have no price yet, so the values are incomplete. Set the price in TAFI Stock Inventory &gt; Batches.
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
                <th scope="col" rowSpan={2}>Batch</th>
                <th scope="col" rowSpan={2}>Particulars</th>
                <th scope="colgroup" colSpan={3}>In</th>
                <th scope="colgroup" colSpan={3}>Out</th>
                <th scope="colgroup" colSpan={2}>Balance</th>
              </tr>
              <tr>
                <th scope="col">Qty</th><th scope="col">Unit cost</th><th scope="col">Total</th>
                <th scope="col">Qty</th><th scope="col">Unit cost</th><th scope="col">Total</th>
                <th scope="col">Qty</th><th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, index) => (
                <tr key={`${r.entry_type}-${r.batch_no}-${r.entry_at}-${index}`}>
                  <td className="whitespace-nowrap">{when(r.entry_at)}</td>
                  <td>{r.reference}</td>
                  <td className="whitespace-nowrap font-semibold">{r.batch_no}</td>
                  <td>{r.description}</td>
                  <td>{qty(r.in_qty)}</td>
                  <td className={r.in_qty != null && r.in_unit_cost == null ? 'text-rose-600' : ''}>{r.in_qty != null && r.in_unit_cost == null ? 'No price' : peso(r.in_unit_cost)}</td>
                  <td>{peso(r.in_total)}</td>
                  <td>{qty(r.out_qty)}</td>
                  <td className={r.out_qty != null && r.out_unit_cost == null ? 'text-rose-600' : ''}>{r.out_qty != null && r.out_unit_cost == null ? 'No price' : peso(r.out_unit_cost)}</td>
                  <td>{peso(r.out_total)}</td>
                  <td className="font-semibold">{qty(r.balance_qty)}</td>
                  <td>{r.value_complete ? peso(r.balance_value) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
