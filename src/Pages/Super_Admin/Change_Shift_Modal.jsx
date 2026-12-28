import { useEffect, useState } from 'react'
import { Alert, Button, Field, Modal, Select } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin: change the shift an employee is counted with on a day, even after a scan, and/or
// their usual shift. Migration 20261228220000_super_admin_change_day_shift.

const timeOf = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).format(new Date(value))

// employee: { branchId, code, name }. date: '2026-12-28'. onSaved(message)
export default function ChangeShiftModal({ employee, date, dateLabel, onClose, onSaved }) {
  const [info, setInfo] = useState(null)
  const [shift, setShift] = useState('')
  const [makeUsual, setMakeUsual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    controlApi.dayShift(employee.branchId, date, employee.code)
      .then((data) => active && setInfo(data))
      .catch((err) => active && setError(err.message))
    return () => { active = false }
  }, [employee.branchId, employee.code, date])

  const scanned = Boolean(info?.today)
  const save = async (event) => {
    event.preventDefault()
    if (busy) return
    if (!shift) return setError('Choose the shift.')
    setBusy(true)
    setError('')
    try {
      const result = await controlApi.changeDayShift({ branchId: employee.branchId, date, employeeCode: employee.code, shift, makeUsual: makeUsual || !scanned })
      const parts = [result.day_changed ? `${employee.name} is now counted with ${shift}, ${result.late_minutes} min late.` : `${employee.name}'s usual shift is now ${shift}.`]
      if (result.day_changed && makeUsual) parts.push('It is also the usual shift from now on.')
      if (result.day_changed && result.is_invalid) parts.push('The day is still invalid because a time out was missed. Use Time out in Attendance scans to complete it.')
      onSaved(parts.join(' '))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Modal open title={`Change shift of ${employee.name}`} description={dateLabel} onClose={busy ? undefined : onClose} width="max-w-md"
      footer={<><Button tone="subtle" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" form="change-shift-form" loading={busy} disabled={!info || !shift}>Save shift</Button></>}>
      <form id="change-shift-form" onSubmit={save} className="space-y-4" noValidate>
        {!info && !error && <p className="text-sm text-slate-500" role="status">Loading…</p>}
        {info && (
          <>
            <dl className="space-y-1.5 rounded-xl bg-slate-50 px-4 py-3 text-sm">
              {[
                ['Counted with', info.today ?? 'No scan on this day yet'],
                ['Usual shift', info.usual ?? 'Not set'],
                ...(info.scans.length ? [['Scans', info.scans.map((scan) => `${scan.type === 'in' ? 'In' : 'Out'} ${timeOf(scan.at)}`).join(', ')]] : []),
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="text-right font-medium text-slate-900">{value}</dd>
                </div>
              ))}
            </dl>
            <Field label="Correct shift" htmlFor="change-shift-select">
              <Select id="change-shift-select" value={shift} onChange={(event) => { setShift(event.target.value); setError('') }}>
                <option value="">Choose the shift</option>
                {info.shifts.map((code) => <option key={code} value={code}>{code}</option>)}
              </Select>
            </Field>
            {scanned ? (
              <>
                <label className="flex items-start gap-3 text-sm text-slate-700">
                  <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-700" checked={makeUsual} onChange={(event) => setMakeUsual(event.target.checked)} />
                  <span>Also make it the usual shift, so the next days use it too.</span>
                </label>
                <p className="text-sm text-slate-500">The scan times stay the same. Late minutes and attendance are worked out again.</p>
                {info.locked && <Alert tone="amber">This day is locked. TAFI Admin must unlock it before its shift can change.</Alert>}
              </>
            ) : <p className="text-sm text-slate-500">This becomes the usual shift and is used from the next scan.</p>}
          </>
        )}
        <Alert>{error}</Alert>
      </form>
    </Modal>
  )
}
