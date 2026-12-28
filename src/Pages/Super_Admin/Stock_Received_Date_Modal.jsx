import { useState } from 'react'
import { Alert, Button, Field, Input, Modal } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin: correct the day stock came into TAFI, when it was entered later than it arrived.
// Migration 20261228260000_super_admin_stock_received_date.

const dayKey = (value) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(value)).map(({ type, value: text }) => [type, text]))
  return `${parts.year}-${parts.month}-${parts.day}`
}
const longDay = (key) => new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', dateStyle: 'long' }).format(new Date(`${key}T00:00:00Z`))

// batch: the one clicked; sameDay: every batch of that day that can be changed. onSaved({ date, message })
export default function StockReceivedDateModal({ batch, sameDay, onClose, onSaved }) {
  const current = dayKey(batch.received_at)
  const [date, setDate] = useState(current)
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (event) => {
    event.preventDefault()
    if (busy || !date || date === current) return
    setBusy(true)
    setError('')
    try {
      const count = Number(await controlApi.changeStockReceivedDate((all ? sameDay : [batch]).map((row) => row.batch_id), date))
      onSaved({ date, message: `${count > 1 ? `${count} batches are` : `${batch.item_description} (${batch.batch_no}) is`} now dated ${longDay(date)}.` })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Modal open title="Change the date stock came in" description={`${batch.item_description} · ${batch.batch_no}`} onClose={busy ? undefined : onClose} width="max-w-md"
      footer={<><Button tone="subtle" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="stock-date-form" loading={busy} disabled={!date || date === current}>Save date</Button></>}>
      <form id="stock-date-form" onSubmit={save} className="space-y-4" noValidate>
        <p className="text-sm text-slate-600">Now recorded on <strong className="text-slate-900">{longDay(current)}</strong>.</p>
        <Field label="Came in on" htmlFor="stock-date-input">
          <Input id="stock-date-input" type="date" value={date} max={dayKey(Date.now())} onChange={(event) => { setDate(event.target.value); setError('') }} />
        </Field>
        {sameDay.length > 1 && (
          <label className="flex items-start gap-2.5 text-sm text-slate-700">
            <input type="checkbox" checked={all} onChange={(event) => { setAll(event.target.checked); setError('') }} className="mt-0.5 size-4 shrink-0" />
            <span>Change all {sameDay.length} batches of this day</span>
          </label>
        )}
        <p className="text-sm text-slate-500">The receiving calendar, stock card and first-in-first-out order use the new date. Quantities and prices stay the same.</p>
        <Alert>{error}</Alert>
      </form>
    </Modal>
  )
}
