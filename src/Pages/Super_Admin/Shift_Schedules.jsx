import { useCallback, useEffect, useMemo, useState } from 'react'
import { Clock3, Copy, Pencil, Plus, ScanFace, Trash2 } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Modal, Select, formatDateTime } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'
import ShiftLockCard from './Shift_Lock'
import { DEFAULT_SCAN_RULES, clockLabel as clock, scanWindows } from '../../lib/attendanceScanRules'

// Super Admin > Shift schedules: the shifts each branch uses for attendance (face scans on the
// tablet and phone, and the shift picked by hand). A shift has one part (two scans: in and out)
// or two parts with a break between them (four scans). Migration 20261221110000.
// Scan time rules: when the face scans are allowed, for every branch. Migration 20261228090000.

const hhmm = (value) => (value ?? '').slice(0, 5)

// The scan windows of a shift, as short lines.
function WindowList({ shift, rules }) {
  return (
    <ul className="space-y-0.5">
      {scanWindows(shift, rules).map((w) => (
        <li key={w.label}>
          <span className="font-medium text-slate-700">{w.label}:</span> {clock(w.from)} – {clock(w.until)}
          {w.lateAfter && <span className="text-slate-500"> (late after {clock(w.lateAfter)})</span>}
        </li>
      ))}
    </ul>
  )
}

const minutesOk = (value, max) => value !== '' && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= max

const rulesForm = (r) => ({
  inOpens: String(r.in_opens_minutes),
  inClosesMode: r.in_closes_minutes == null ? 'end' : 'minutes',
  inCloses: String(r.in_closes_minutes ?? 60),
  outOpens: String(r.out_opens_minutes),
  breakOutCloses: String(r.break_out_closes_minutes),
  lastOutUntil: hhmm(r.last_out_until),
})

function ScanRulesCard({ rules, onSaved, latestEnd, shifts }) {
  const [form, setForm] = useState(() => rulesForm(rules))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => { setForm(rulesForm(rules)) }, [rules])
  const set = (key) => (e) => { setForm({ ...form, [key]: e.target.value }); setNotice('') }

  const draft = {
    in_opens_minutes: Number(form.inOpens) || 0,
    in_closes_minutes: form.inClosesMode === 'end' ? null : Number(form.inCloses) || 0,
    out_opens_minutes: Number(form.outOpens) || 0,
    break_out_closes_minutes: Number(form.breakOutCloses) || 0,
    last_out_until: form.lastOutUntil,
  }
  const changed = draft.in_opens_minutes !== rules.in_opens_minutes
    || draft.in_closes_minutes !== (rules.in_closes_minutes ?? null)
    || draft.out_opens_minutes !== rules.out_opens_minutes
    || draft.break_out_closes_minutes !== rules.break_out_closes_minutes
    || draft.last_out_until !== hhmm(rules.last_out_until)

  const problem = (() => {
    if (!minutesOk(form.inOpens, 240)) return 'Time in opens: give 0 to 240 minutes.'
    if (form.inClosesMode === 'minutes' && !minutesOk(form.inCloses, 720)) return 'Time in closes: give 0 to 720 minutes.'
    if (!minutesOk(form.outOpens, 240)) return 'Time out opens: give 0 to 240 minutes.'
    if (!minutesOk(form.breakOutCloses, 240)) return 'Break time out closes: give 0 to 240 minutes.'
    if (!form.lastOutUntil) return 'Give the last time out.'
    if (latestEnd && form.lastOutUntil <= latestEnd) return `The last time out must be later than ${clock(latestEnd)}, the latest end of a branch shift.`
    if (form.lastOutUntil < '12:00') return 'The last time out must be noon or later.'
    return ''
  })()

  const save = async () => {
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    try {
      await controlApi.saveScanRules({
        inOpens: draft.in_opens_minutes,
        inCloses: draft.in_closes_minutes,
        outOpens: draft.out_opens_minutes,
        breakOutCloses: draft.break_out_closes_minutes,
        lastOutUntil: draft.last_out_until,
      })
      setNotice('Scan time rules saved. They apply to the next face scan at every branch.')
      onSaved()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const reset = () => { setForm(rulesForm({ ...DEFAULT_SCAN_RULES })); setNotice('') }

  return (
    <Card className="p-5">
      <p className="flex items-center gap-2 font-semibold text-slate-900"><ScanFace className="size-5 text-amber-500" /> Scan time rules</p>
      <p className="mt-1 text-sm text-slate-500">
        When employees may scan their face on the tablet and the phone, at every branch. Late minutes always count from the shift&apos;s
        start time. Changes apply from the next scan; scans already recorded stay as they are.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Time in opens" hint="Minutes before each part of a shift starts.">
          <Input type="number" min="0" max="240" step="1" value={form.inOpens} onChange={set('inOpens')} />
        </Field>
        <Field label="Time in closes" hint={form.inClosesMode === 'end' ? 'Late time in is allowed until the part ends.' : 'Minutes after the part starts (never after it ends).'}>
          <div className="flex gap-2">
            <Select value={form.inClosesMode} onChange={set('inClosesMode')}>
              <option value="end">When the part ends</option>
              <option value="minutes">Minutes after start</option>
            </Select>
            {form.inClosesMode === 'minutes' && (
              <Input type="number" min="0" max="720" step="1" className="w-24" value={form.inCloses} onChange={set('inCloses')} />
            )}
          </div>
        </Field>
        <Field label="Time out opens" hint="Minutes before each part of a shift ends.">
          <Input type="number" min="0" max="240" step="1" value={form.outOpens} onChange={set('outOpens')} />
        </Field>
        <Field label="Break time out closes" hint="Split shifts: minutes after the first part ends.">
          <Input type="number" min="0" max="240" step="1" value={form.breakOutCloses} onChange={set('breakOutCloses')} />
        </Field>
        <Field label="Last time out until" hint="The last time out of the day.">
          <Input type="time" value={form.lastOutUntil} onChange={set('lastOutUntil')} />
        </Field>
      </div>
      {!problem && (
        <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600">
          <p className="mb-2 font-semibold text-slate-800">Face scans allowed for every shift{changed ? ' (with your changes, not saved yet)' : ''}</p>
          {shifts.length === 0 ? <p>No branch has a shift yet.</p> : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {shifts.map((shift) => (
                <div key={shift.code} className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-100">
                  <p className="font-semibold text-slate-800">{shift.code}</p>
                  <p className="mb-1 text-[11px] text-slate-400">{shift.branches.join(', ')}</p>
                  <WindowList rules={draft} shift={{
                    firstStart: hhmm(shift.first_start), firstEnd: hhmm(shift.first_end),
                    secondStart: hhmm(shift.second_start) || null, secondEnd: hhmm(shift.second_end) || null,
                  }} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      {notice && <div className="mt-3"><Alert tone="green">{notice}</Alert></div>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button onClick={save} loading={busy} disabled={!changed}>Save scan time rules</Button>
        <Button tone="subtle" onClick={reset} disabled={busy}>Use the original rules</Button>
        {rules.updated_at && <span className="text-xs text-slate-400">Last changed {formatDateTime(rules.updated_at)}</span>}
      </div>
    </Card>
  )
}

function ShiftModal({ branch, shift, rules, onClose, onSaved }) {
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
    if ((form.twoParts ? form.secondEnd : form.firstEnd) >= hhmm(rules.last_out_until)) {
      return `A shift must end before the last time out (${clock(rules.last_out_until)}, in Scan time rules).`
    }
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
          <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <p className="mb-1 font-semibold text-slate-800">Face scans allowed ({form.twoParts ? 4 : 2} scans)</p>
            <WindowList rules={rules} shift={{
              firstStart: form.firstStart, firstEnd: form.firstEnd,
              secondStart: form.twoParts ? form.secondStart : null, secondEnd: form.twoParts ? form.secondEnd : null,
            }} />
          </div>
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
  const [rules, setRules] = useState(null)

  const load = useCallback(() => {
    controlApi.branchShifts().then((data) => setRows(data ?? [])).catch((err) => setError(err.message))
  }, [])
  useEffect(load, [load])
  const loadRules = useCallback(() => {
    controlApi.scanRules().then((data) => setRules(data?.[0] ?? DEFAULT_SCAN_RULES)).catch((err) => setError(err.message))
  }, [])
  useEffect(loadRules, [loadRules])
  // Every shift a branch uses, once, with the branches that use it; earliest start first.
  const allShifts = useMemo(() => {
    const map = new Map()
    for (const row of rows ?? []) {
      if (!row.code) continue
      if (!map.has(row.code)) map.set(row.code, { ...row, branches: [] })
      map.get(row.code).branches.push(row.branch_name)
    }
    return [...map.values()].sort((a, b) => hhmm(a.first_start).localeCompare(hhmm(b.first_start)) || a.code.localeCompare(b.code))
  }, [rows])
  const latestEnd = useMemo(() => (rows ?? []).reduce((latest, row) => {
    const end = hhmm(row.second_end || row.first_end)
    return end > latest ? end : latest
  }, ''), [rows])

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
          shift chosen when attendance is entered by hand. When the face scans are allowed is set in Scan time rules below, and late
          minutes count from the shift&apos;s start. A split shift has a break and needs 4 scans. Changing a shift does not change
          attendance already recorded.
        </p>
        {error && <div className="mt-3"><Alert>{error}</Alert></div>}
        {notice && <div className="mt-3"><Alert tone="green">{notice}</Alert></div>}
      </Card>
      <ShiftLockCard />
      {rules && <ScanRulesCard rules={rules} latestEnd={latestEnd} shifts={allShifts} onSaved={loadRules} />}
      {rows === null ? <Card><p className="p-6 text-sm text-slate-500">Loading…</p></Card>
        : branches.length === 0 ? <Card><EmptyState icon={Clock3} title="No branches yet" /></Card>
          : branches.map((branch) => (
            <BranchCard key={branch.branch_id} branch={branch} busy={busy}
              onAdd={(b) => setEditing({ branch: b, shift: null })}
              onEdit={(b, shift) => setEditing({ branch: b, shift })}
              onRemove={remove} onCopy={copy} />
          ))}
      {editing && (
        <ShiftModal branch={editing.branch} shift={editing.shift} rules={rules ?? DEFAULT_SCAN_RULES} onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setNotice(text); setError(''); load() }} />
      )}
    </div>
  )
}
