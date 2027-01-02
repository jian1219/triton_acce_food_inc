/*
  First in, first out per item (stock number), across all its barcodes.

  The database ranks batches per barcode (fifo_order), because a delivery takes stock from the
  barcode that was scanned. One item can have stock under several barcodes, so the screens rank its
  batches together, and scanning a newer barcode for a delivery warns about the older one.
*/

const oldestFirst = (a, b) => new Date(a.received_at) - new Date(b.received_at) || Number(a.batch_id) - Number(b.batch_id)
const manilaDay = (value) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(value))

// The batches sorted by item, oldest first, with fifo_order counted per item (1 = goes out next).
export function rankBatchesByItem(batches) {
  const counts = new Map()
  return [...batches]
    .sort((a, b) => a.stock_no.localeCompare(b.stock_no) || oldestFirst(a, b))
    .map((batch) => {
      if (Number(batch.quantity_remaining) <= 0) return { ...batch, fifo_order: null }
      const order = (counts.get(batch.stock_no) ?? 0) + 1
      counts.set(batch.stock_no, order)
      return { ...batch, fifo_order: order }
    })
}

// barcode -> its batches with stock left, oldest first: the order a delivery takes them.
export function openBatchesByBarcode(batches) {
  const open = new Map()
  batches.filter((batch) => Number(batch.quantity_remaining) > 0).sort(oldestFirst).forEach((batch) => {
    open.set(batch.barcode, [...(open.get(batch.barcode) ?? []), batch])
  })
  return open
}

// The prices of the batches a delivery of this quantity would take; null is a batch without a price.
// batches: of one barcode, oldest first. No quantity yet: the batch that goes out next.
export function pricesTaken(batches, quantity) {
  let left = Math.max(Number(quantity) || 0, 1)
  const taken = batches.filter((batch) => {
    const isTaken = left > 0
    left -= Number(batch.quantity_remaining)
    return isTaken
  })
  return [...new Set(taken.map((batch) => (batch.unit_cost === null ? null : Number(batch.unit_cost))))]
}

// Barcode options ({ barcode, stock_no, ... }) sorted by item, oldest stock first, each with
// its batches with stock (oldest first), next_received_at (the oldest of them) and stock_age: 'old' or
// 'new' when the item has stock under several barcodes from different days, otherwise null (nothing to choose between).
export function withStockAge(options, batches) {
  const open = openBatchesByBarcode(batches)
  const next = new Map([...open].map(([barcode, list]) => [barcode, list[0]])) // barcode -> its oldest batch with stock
  const days = new Map() // stock number -> the received days of its barcodes, oldest first
  next.forEach((batch) => days.set(batch.stock_no, [...(days.get(batch.stock_no) ?? []), manilaDay(batch.received_at)]))
  const byAge = (a, b) => {
    const [first, second] = [next.get(a.barcode), next.get(b.barcode)]
    return first && second ? oldestFirst(first, second) : Number(!first) - Number(!second)
  }
  return [...options].sort((a, b) => a.stock_no.localeCompare(b.stock_no) || byAge(a, b)).map((option) => {
    const batch = next.get(option.barcode)
    const itemDays = days.get(option.stock_no) ?? []
    const mixed = batch && itemDays.at(-1) !== itemDays[0]
    return {
      ...option,
      batches: open.get(option.barcode) ?? [],
      next_received_at: batch?.received_at ?? null,
      stock_age: mixed ? (manilaDay(batch.received_at) === itemDays[0] ? 'old' : 'new') : null,
    }
  })
}

// Stock of the same item under another barcode that came in on an earlier day than the scanned
// barcode's next batch, or null. Stock received the same day counts as the same age.
// preparedItems: the lines already on this delivery ({ barcode, quantity }), which are used up first.
export function olderStockThan(barcode, batches, preparedItems = []) {
  const prepared = new Map()
  preparedItems.forEach((item) => {
    if (item.barcode !== barcode) prepared.set(item.barcode, (prepared.get(item.barcode) ?? 0) + Number(item.quantity))
  })
  const open = [...batches].sort(oldestFirst).map((batch) => {
    const taken = Math.min(Number(batch.quantity_remaining), prepared.get(batch.barcode) ?? 0)
    if (taken) prepared.set(batch.barcode, prepared.get(batch.barcode) - taken)
    return { ...batch, left: Number(batch.quantity_remaining) - taken }
  }).filter((batch) => batch.left > 0)

  const scanned = open.find((batch) => batch.barcode === barcode)
  if (!scanned) return null
  const older = open.filter((batch) => batch.stock_no === scanned.stock_no
    && batch.barcode !== barcode
    && manilaDay(batch.received_at) < manilaDay(scanned.received_at))
  if (!older.length) return null
  return {
    barcode: older[0].barcode,
    receivedAt: older[0].received_at,
    left: older.filter((batch) => batch.barcode === older[0].barcode).reduce((sum, batch) => sum + batch.left, 0),
  }
}
