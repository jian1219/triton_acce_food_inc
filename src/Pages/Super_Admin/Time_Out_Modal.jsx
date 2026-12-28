import { useState } from 'react'
import { LogOut } from 'lucide-react'
import { Alert, Button, Field, Input, Modal } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin > Attendance scans: time out an employee who cannot scan their face, for example
// someone sent out to buy something. Migration 20261228200000_super_admin_time_out.

const manilaClock = (value) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(value).map(({ type, value: text }) => [type, text]))
  return `${parts.hour}:${parts.minute}`
}
const label = (hhmm) => new Date(`2000-01-01T${hhmm}:00`).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })

// scan: the open time in (a row of sa_list_attendance_scans).
export default function TimeOutModal({ scan, date, dateLabel, isToday, onClose, onSaved }) {
  const partEnds = (scan.part_ends ?? '').slice(0, 5)
  const now = manilaClock(new Date())
  // Now, or the end of the shift when that has already passed.
  const [time, setTime] = useState(() => (partEnds && (!isToday || partEnds < now) ? partEnds : isToday ? now : ''))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const early = Boolean(time && partEnds && time < partEnds)

  const save = async (event) => {
    event.preventDefault()
    if (busy) return
    if (!time) return setError('Choose the time out.')
    if (!reason.trim()) return setError('Write the reason.')
    setBusy(true)
    setError('')
    try {
      const status = await controlApi.timeOutEmployee({ branchId: scan.branch_id, date, employeeCode: scan.employee_code, time, reason: reason.trim() })
      onSaved({ status, time: label(time) })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Modal open title={`Time out ${scan.employee_name}`} description={`${dateLabel} · ${scan.branch_name}`} onClose={busy ? undefined : onClose} width="max-w-md"
      footer={<><Button tone="subtle" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="time-out-form" icon={LogOut} loading={busy}>Time out</Button></>}>
      <form id="time-out-form" onSubmit={save} className="space-y-4" noValidate>
        <p className="text-sm text-slate-600">
          Timed in at <strong className="text-slate-900">{label(manilaClock(new Date(scan.recorded_at)))}</strong>
          {partEnds && <>. This part of the shift ends at <strong className="text-slate-900">{label(partEnds)}</strong></>}. No face scan is needed.
        </p>
        <Field label="Time out" htmlFor="time-out-time">
          <Input id="time-out-time" type="time" value={time} onChange={(event) => { setTime(event.target.value); setError('') }} />
        </Field>
        <Field label="Reason" htmlFor="time-out-reason">
          <Input id="time-out-reason" value={reason} maxLength={300} placeholder="e.g. Sent out to buy supplies" onChange={(event) => { setReason(event.target.value); setError('') }} />
        </Field>
        {early && (
          <Alert tone="amber">This is before the shift ends. The day still counts as worked in full; undertime is not deducted by itself. If it should be, enter it in payroll.</Alert>
        )}
        <Alert>{error}</Alert>
      </form>
    </Modal>
  )
}
