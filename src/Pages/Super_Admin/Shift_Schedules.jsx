import { useCallback, useEffect, useMemo, useState } from 'react'
import { Clock3, Copy, Pencil, Plus, Trash2 } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Modal } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin > Shift schedules: the shifts each branch uses for attendance (face scans on the
// tablet and phone, and the shift picked by hand). A shift has one part (two scans: in and out)
// or two parts with a break between them (four scans). Migration 20261221110000.

const hhmm = (value) => (value ?? '').slice(0, 5)
const clock = (value) => {
  const [h, m] = hhmm(value).split(':').map(Number)
  if (!Number.isFinite(h)) return ''
  return new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, h, m))
}
const sub15 = (value) => {
  const [h, m] = hhmm(value).split(':').map(Number)
  const total = h * 60 + m - 15
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

function ShiftModal({ branch, shift, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    firstStart: hhmm(shift?.first_start) || '09:00',
    firstEnd: hhmm(shift?.first_end) || '17:00',
    twoParts: shift ? Boolean(shift.second_start) : false,
    secondStart: hhmm(shift?.second_start) || '18:00',
    secondEnd: hhmm(shift?.second_end) || '21:00',
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })

  const problem = (() => {
    if (!form.firstStart || !form.firstEnd) return 'Give the start and end time.'
    if (form.firstStart >= form.firstEnd) return 'The shift must start before it ends.'
    if (form.twoParts) {
      if (!form.secondStart || !form.secondEnd) return 'Give the start and end of the second part.'
      if (form.secondStart <= form.firstEnd) return 'The second part must start after the first part ends.'
      if (form.secondStart >= form.secondEnd) return 'The second part must start before it ends.'
    }
    if ((form.twoParts ? form.secondEnd : form.firstEnd) > '23:00') return 'A shift must end by 11:00 PM.'
    return ''
  })()

  const save = async () => {
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    try {
      const code = await controlApi.saveBranchShift({
        branchId: branch.branch_id,
        oldCode: shift?.code,
        firstStart: form.firstStart,
        firstEnd: form.firstEnd,
        secondStart: form.twoParts ? form.secondStart : null,
        secondEnd: form.twoParts ? form.secondEnd : null,
      })
      onSaved(shift
        ? `${branch.branch_name}: ${shift.code} is now ${code}.${shift.assigned_employees ? ` ${shift.assigned_employees} assigned employee${shift.assigned_employees === 1 ? '' : 's'} moved with it.` : ''}`
        : `${branch.branch_name}: shift ${code} added.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title={shift ? `Change shift ${shift.code}` : 'Add a shift'} description={branch.branch_name} onClose={onClose}
      footer={<><Button tone="subtle" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save shift</Button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts"><Input type="time" value={form.firstStart} onChange={set('firstStart')} /></Field>
          <Field label="Ends"><Input type="time" value={form.firstEnd} onChange={set('firstEnd')} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" className="size-4 accent-slate-900" checked={form.twoParts}
            onChange={(e) => setForm({ ...form, twoParts: e.target.checked })} />
          Split shift (a break, then a second part)
        </label>
        {form.twoParts && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Second part starts"><Input type="time" value={form.secondStart} onChange={set('secondStart')} /></Field>
            <Field label="Second part ends"><Input type="time" value={form.secondEnd} onChange={set('secondEnd')} /></Field>
          </div>
        )}
        {!problem && (
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Time in from {clock(sub15(form.firstStart))}; late after {clock(form.firstStart)}.
            {form.twoParts
              ? ` Time out around ${clock(form.firstEnd)}, time in again from ${clock(sub15(form.secondStart))} (late after ${clock(form.secondStart)}), time out by 11:30 PM. 4 scans.`
              : ' Time out from 15 minutes before the end, until 11:30 PM. 2 scans.'}
          </p>
        )}
        {shift && (
          <p className="text-xs text-slate-500">
            Attendance already recorded keeps the old times. Employees assigned to this shift at {branch.branch_name} move to the new times.
          </p>
        )}
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  )
}

function BranchCard({ branch, onEdit, onAdd, onRemove, onCopy, busy }) {
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <p className="flex-1 font-semibold text-slate-900">{branch.branch_name}</p>
        <Button tone="ghost" icon={Copy} onClick={() => onCopy(branch)} disabled={busy || !branch.shifts.length}
          title="Use these shifts for every branch">Use for all branches</Button>
        <Button tone="subtle" icon={Plus} onClick={() => onAdd(branch)} disabled={busy}>Add shift</Button>
      </div>
      {branch.shifts.length === 0 ? <p className="px-4 py-4 text-sm text-slate-500">No shifts yet.</p> : (
        <ul className="divide-y divide-slate-100">
          {branch.shifts.map((shift) => (
            <li key={shift.code} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900">{shift.code}</p>
                <p className="text-xs text-slate-500">
                  {clock(shift.first_start)} – {clock(shift.first_end)}
                  {shift.second_start && <> · break · {clock(shift.second_start)} – {clock(shift.second_end)}</>}
                </p>
              </div>
              <Badge tone={shift.second_start ? 'blue' : 'slate'}>{shift.second_start ? 'Split · 4 scans' : '2 scans'}</Badge>
              {shift.assigned_employees > 0 && <Badge tone="green">{shift.assigned_employees} assigned</Badge>}
              <div className="flex gap-1">
                <Button tone="ghost" icon={Pencil} aria-label={`Change ${shift.code}`} title="Change times" onClick={() => onEdit(branch, shift)} disabled={busy} />
                <Button tone="ghost" icon={Trash2} aria-label={`Remove ${shift.code}`} title="Remove" onClick={() => onRemove(branch, shift)}
                  disabled={busy || branch.shifts.length <= 1} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export default function ShiftSchedules() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null) // { branch, shift }
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    controlApi.branchShifts().then((data) => setRows(data ?? [])).catch((err) => setError(err.message))
  }, [])
  useEffect(load, [load])

  const branches = useMemo(() => {
    const map = new Map()
    for (const row of rows ?? []) {
      if (!map.has(row.branch_id)) map.set(row.branch_id, { branch_id: row.branch_id, branch_name: row.branch_name, shifts: [] })
      if (row.code) map.get(row.branch_id).shifts.push(row)
    }
    return [...map.values()]
  }, [rows])

  const run = async (fn, message) => {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const result = await fn()
      setNotice(typeof message === 'function' ? message(result) : message)
      load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const remove = (branch, shift) => {
    const assigned = shift.assigned_employees
      ? `\n\n${shift.assigned_employees} employee${shift.assigned_employees === 1 ? ' is' : 's are'} assigned to it; they will have no assigned shift.`
      : ''
    if (!window.confirm(`Remove ${shift.code} from ${branch.branch_name}?${assigned}`)) return
    run(() => controlApi.removeBranchShift(branch.branch_id, shift.code), `${branch.branch_name}: ${shift.code} removed.`)
  }

  const copy = (branch) => {
    if (!window.confirm(`Give every other branch the same shifts as ${branch.branch_name}?\n\n${branch.shifts.map((s) => s.code).join('\n')}\n\nEmployees assigned to a shift that goes away will have no assigned shift.`)) return
    run(() => controlApi.copyBranchShifts(branch.branch_id), (count) => `${count} branch${count === 1 ? '' : 'es'} now use the shifts of ${branch.branch_name}.`)
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <p className="flex items-center gap-2 font-semibold text-slate-900"><Clock3 className="size-5 text-amber-500" /> Shift schedules</p>
        <p className="mt-1 text-sm text-slate-500">
          The shifts each branch uses for attendance: face scans on the tablet and phone, the Branch Admin&apos;s assigned shifts and the
          shift chosen when attendance is entered by hand. Time in opens 15 minutes before a shift starts and late minutes count from
          its start. A split shift has a break and needs 4 scans. Changing a shift does not change attendance already recorded.
        </p>
        {error && <div className="mt-3"><Alert>{error}</Alert></div>}
        {notice && <div className="mt-3"><Alert tone="green">{notice}</Alert></div>}
      </Card>
      {rows === null ? <Card><p className="p-6 text-sm text-slate-500">Loading…</p></Card>
        : branches.length === 0 ? <Card><EmptyState icon={Clock3} title="No branches yet" /></Card>
          : branches.map((branch) => (
            <BranchCard key={branch.branch_id} branch={branch} busy={busy}
              onAdd={(b) => setEditing({ branch: b, shift: null })}
              onEdit={(b, shift) => setEditing({ branch: b, shift })}
              onRemove={remove} onCopy={copy} />
          ))}
      {editing && (
        <ShiftModal branch={editing.branch} shift={editing.shift} onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setNotice(text); setError(''); load() }} />
      )}
    </div>
  )
}
