/* eslint-disable react-refresh/only-export-components */
// Shared helpers for the branch stock request flow:
// pending → approved / rejected → preparing → delivered → received (+ missing-item reports).

export const STOCK_FLOW_STEPS = [
  { key: 'pending', label: 'Requested' },
  { key: 'approved', label: 'Approved' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'received', label: 'Received' }
]

const quantityFormatter = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 })
const pesoFormatter = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })

export const formatQuantity = (value) => (
  value === null || value === undefined || value === '' ? '—' : quantityFormatter.format(Number(value))
)
export const formatPeso = (value) => (
  value === null || value === undefined || value === '' ? '—' : pesoFormatter.format(Number(value))
)

export const missingQuantity = (row) => (
  row.quantity_received === null || row.quantity_received === undefined
    ? 0
    : Math.max(0, Number(row.quantity_delivered ?? 0) - Number(row.quantity_received))
)

// A delivery not counted by 9:00 PM of its delivery day is received automatically, as complete
// (private.auto_receive_deliveries in the database, which writes this note on each line).
const AUTO_RECEIVED_NOTE = 'Not counted. Received automatically at 9:00 PM.'

// When that happens: 9:00 PM Manila, or 9:00 PM the next day if it was delivered at 9:00 PM or later.
export function autoReceiveAt(deliveredAt) {
  const manila = 8 * 3600000
  const day = 24 * 3600000
  const dayStart = Math.floor((new Date(deliveredAt).getTime() + manila + 3 * 3600000) / day) * day
  return new Date(dayStart + 21 * 3600000 - manila)
}

// { label, tone } for one request line. tone: neutral | info | success | warning | danger
export function stockRequestStatus(row) {
  switch (row.status) {
    case 'pending':
      return { label: 'Waiting for TAFI review', tone: 'neutral' }
    case 'approved':
      return row.redelivery_of_request_id
        ? { label: 'Re-delivery approved', tone: 'info' }
        : { label: 'Approved', tone: 'info' }
    case 'rejected':
      return { label: 'Rejected', tone: 'danger' }
    case 'preparing':
      return { label: 'Preparing', tone: 'info' }
    case 'delivered':
      return { label: 'Delivered — count it', tone: 'warning' }
    case 'received':
      if (row.discrepancy_status === 'reported') return { label: `${formatQuantity(missingQuantity(row))} missing — reported`, tone: 'danger' }
      if (row.discrepancy_status === 'redelivered') return { label: `${formatQuantity(missingQuantity(row))} missing — re-delivering`, tone: 'warning' }
      if (row.discrepancy_status === 'written_off') return { label: `${formatQuantity(missingQuantity(row))} missing — written off`, tone: 'neutral' }
      return { label: row.receipt_note === AUTO_RECEIVED_NOTE ? 'Received automatically' : 'Received complete', tone: 'success' }
    default:
      return { label: row.status ?? '—', tone: 'neutral' }
  }
}

export function StatusBadge({ row, status }) {
  const { label, tone } = status ?? stockRequestStatus(row)
  return <span className={`stock-flow-badge stock-flow-badge-${tone}`}>{label}</span>
}

// Progress dots for a group of request lines (uses the least advanced active line).
export function StockFlowProgress({ rows }) {
  const active = rows.filter((row) => row.status !== 'rejected')
  if (!active.length) return <span className="stock-flow-badge stock-flow-badge-danger">Rejected</span>
  const order = STOCK_FLOW_STEPS.map((step) => step.key)
  const reached = Math.min(...active.map((row) => order.indexOf(row.status)).filter((index) => index >= 0))
  return (
    <ol className="stock-flow-steps" aria-label="Request progress">
      {STOCK_FLOW_STEPS.map((step, index) => (
        <li
          key={step.key}
          className={index < reached ? 'done' : index === reached ? 'current' : undefined}
          aria-current={index === reached ? 'step' : undefined}
        >
          {step.label}
        </li>
      ))}
    </ol>
  )
}

// Groups delivery record rows (from *_list_stock_deliveries) into one entry per HOITF.
export function groupDeliveryRecords(rows) {
  const byPreparation = new Map()
  rows.forEach((row) => {
    let record = byPreparation.get(row.preparation_id)
    if (!record) {
      record = {
        preparationId: row.preparation_id,
        hoitfNumber: row.hoitf_number,
        branchId: row.branch_id,
        branchName: row.branch_name,
        requestDate: row.request_date,
        deliveredAt: row.delivered_at,
        receivedAt: null,
        items: []
      }
      byPreparation.set(row.preparation_id, record)
    }
    record.items.push(row)
    if (row.received_at && (!record.receivedAt || row.received_at > record.receivedAt)) record.receivedAt = row.received_at
  })
  return [...byPreparation.values()].map((record) => {
    const sum = (key) => record.items.every((item) => item[key] !== null && item[key] !== undefined)
      ? record.items.reduce((total, item) => total + Number(item[key]), 0)
      : null
    const received = record.items.every((item) => item.quantity_received !== null && item.quantity_received !== undefined)
    const missingLines = record.items.filter((item) => missingQuantity(item) > 0)
    return {
      ...record,
      isReceived: received,
      isAutoReceived: record.items.some((item) => item.receipt_note === AUTO_RECEIVED_NOTE),
      amountDelivered: sum('amount_delivered'),
      amountReceived: received ? sum('amount_received') : null,
      missingLines,
      openReports: missingLines.filter((item) => item.discrepancy_status === 'reported').length
    }
  }).sort((first, second) => String(second.deliveredAt).localeCompare(String(first.deliveredAt)))
}

export function deliveryRecordStatus(record) {
  if (!record.isReceived) return { label: 'Waiting for branch count', tone: 'warning' }
  if (record.isAutoReceived) return { label: 'Received automatically, not counted', tone: 'neutral' }
  if (!record.missingLines.length) return { label: 'Received complete', tone: 'success' }
  if (record.openReports) return { label: `${record.missingLines.length} item${record.missingLines.length === 1 ? '' : 's'} short — waiting for TAFI`, tone: 'danger' }
  return { label: `${record.missingLines.length} item${record.missingLines.length === 1 ? '' : 's'} short — resolved`, tone: 'neutral' }
}

// Downloads the HOITF PDF for a delivery record. Once the branch has counted it, the
// quantities and total are what the branch actually received. receivedBy is the Branch
// Admin's name for the "Received by" signatory, if known.
export async function downloadDeliveryRecordHoitf(record, receivedBy = '') {
  const { downloadTafiHoitfPdf } = await import('../Pages/TAFI_Admin/tafiHoitfPdf')
  const items = record.items
    .map((item) => ({
      stock_no: item.stock_no,
      item_description: item.item_description,
      unit_of_measure: item.unit_of_measure,
      quantity: Number(record.isReceived ? item.quantity_received : item.quantity_delivered),
      unit_price: item.unit_price
    }))
    .filter((item) => item.quantity > 0)
  if (!items.length) throw new Error('Nothing was received on this HOITF, so there is nothing to put on the form.')
  return downloadTafiHoitfPdf(items, record.branchName, record.hoitfNumber, record.receivedAt ?? record.deliveredAt, receivedBy)
}
