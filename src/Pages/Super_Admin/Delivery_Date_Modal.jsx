import { useState } from 'react'
import { Alert, Button, Field, Input, Modal } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin: correct the day a HOITF was delivered, when it was marked delivered later than it
// went out. Migration 20261228240000_super_admin_delivery_date.

const dayKey = (value) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(value)).map(({ type, value: text }) => [type, text]))
  return `${parts.year}-${parts.month}-${parts.day}`
}
const longDay = (key) => new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', dateStyle: 'long' }).format(new Date(`${key}T00:00:00Z`))

// record: from groupDeliveryRecords(). onSaved({ date, message })
export default function DeliveryDateModal({ record, onClose, onSaved }) {
  const current = dayKey(record.deliveredAt)
  const [date, setDate] = useState(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (event) => {
    event.preventDefault()
    if (busy || !date || date === current) return
    setBusy(true)
    setError('')
    try {
      const result = await controlApi.changeDeliveryDate(record.preparationId, date)
      const kept = Number(result.kept_later)
      onSaved({
        date,
        message: `HOITF ${record.hoitfNumber} is now delivered on ${longDay(date)}.${kept ? ` On TAFI's stock card, ${kept} line${kept === 1 ? '' : 's'} stay${kept === 1 ? 's' : ''} at the time that stock came in, because it was entered after the delivery.` : ''}`,
      })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Modal open title={`Delivery date of HOITF ${record.hoitfNumber ?? ''}`} description={record.branchName} onClose={busy ? undefined : onClose} width="max-w-md"
      footer={<><Button tone="subtle" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="delivery-date-form" loading={busy} disabled={!date || date === current}>Save date</Button></>}>
      <form id="delivery-date-form" onSubmit={save} className="space-y-4" noValidate>
        <p className="text-sm text-slate-600">Now recorded as delivered on <strong className="text-slate-900">{longDay(current)}</strong>.</p>
        <Field label="Delivered on" htmlFor="delivery-date-input">
          <Input id="delivery-date-input" type="date" value={date} max={dayKey(Date.now())} onChange={(event) => { setDate(event.target.value); setError('') }} />
        </Field>
        <p className="text-sm text-slate-500">The delivery calendar, delivery records and TAFI stock card use the new date. Quantities and prices stay the same. If the branch counted the items itself, its own received date stays.</p>
        <Alert>{error}</Alert>
      </form>
    </Modal>
  )
}
