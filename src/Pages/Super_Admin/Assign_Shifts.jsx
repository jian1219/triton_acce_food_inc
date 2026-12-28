import { useCallback, useEffect, useMemo, useState } from 'react'
import { Search, UserCheck, Users } from 'lucide-react'
import { Alert, Button, Card, EmptyState, Input, Select, cx } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin > Assign shift: each employee's assigned shift, for every branch (the Branch Admin does
// this for their own branch in Attendance). Migration 20261228270000_super_admin_assign_shift.

const BRANCH_KEY = 'triton-control-shift-branch'
const NOT_SET = 'Not set'
const COLUMNS = 'md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-6'
const people = (n) => `${n} employee${n === 1 ? '' : 's'}`

export default function AssignShifts() {
  const [rows, setRows] = useState(null)
  const [shifts, setShifts] = useState([])
  const [branchId, setBranchId] = useState(() => window.localStorage.getItem(BRANCH_KEY) ?? '')
  const [query, setQuery] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [bulkShift, setBulkShift] = useState('')
  const [saving, setSaving] = useState('') // employee id, or 'bulk'
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(() => Promise.all([controlApi.employeeShifts(), controlApi.branchShifts()])
    .then(([employees, branchShifts]) => { setRows(employees ?? []); setShifts(branchShifts ?? []) })
    .catch((err) => setError(err.message)), [])
  useEffect(() => { load() }, [load])

  const branches = useMemo(() => {
    const map = new Map()
    for (const row of shifts) {
      if (!map.has(row.branch_id)) map.set(row.branch_id, { id: row.branch_id, name: row.branch_name, codes: [] })
      if (row.code) map.get(row.branch_id).codes.push(row.code)
    }
    return [...map.values()]
  }, [shifts])
  const branch = branches.find((item) => item.id === branchId) ?? branches[0]
  const team = useMemo(() => (rows ?? []).filter((row) => row.branch_id === branch?.id), [rows, branch])
  const missing = team.filter((row) => !row.assigned_shift).length
  const words = query.trim().toLowerCase()
  const visible = team.filter((row) => (!onlyMissing || !row.assigned_shift)
    && (!words || `${row.employee_name} ${row.employee_code} ${row.employee_position ?? ''}`.toLowerCase().includes(words)))
  // Only the ticked people that are on the screen, so nobody hidden by a filter is changed.
  const chosen = visible.filter((row) => selected.has(row.employee_id))
  const allChosen = visible.length > 0 && chosen.length === visible.length

  const chooseBranch = (id) => {
    setBranchId(id)
    window.localStorage.setItem(BRANCH_KEY, id)
    setSelected(new Set())
    setBulkShift('')
    setError('')
    setNotice('')
  }
  const toggle = (id) => setSelected((current) => {
    const next = new Set(current)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const save = async (list, shift, key) => {
    setSaving(key)
    setError('')
    setNotice('')
    try {
      await controlApi.setEmployeeShift(list.map((row) => row.employee_id), shift)
      const ids = new Set(list.map((row) => row.employee_id))
      setRows((current) => current.map((row) => (ids.has(row.employee_id) ? { ...row, assigned_shift: shift || null } : row)))
      const who = list.length === 1 ? list[0].employee_name : people(list.length)
      setNotice(shift
        ? `${who} ${list.length === 1 ? 'is' : 'are'} assigned to ${shift}.`
        : `${who} ${list.length === 1 ? 'has' : 'have'} no assigned shift. The shift is guessed from the first scan.`)
      if (key === 'bulk') { setSelected(new Set()); setBulkShift('') }
    } catch (err) {
      setError(err.message)
      load()
    } finally {
      setSaving('')
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <p className="flex items-center gap-2 font-semibold text-slate-900"><UserCheck className="size-5 text-amber-500" aria-hidden="true" /> Assign shift</p>
        <p className="mt-1 text-sm text-slate-500">
          The usual shift of each employee. Late minutes count from its start. If not set, it is guessed from the first scan. A change counts from the next first time in; to change
          a day that already started, use Change shift in Attendance scans.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Select aria-label="Branch" value={branch?.id ?? ''} disabled={Boolean(saving)} onChange={(event) => chooseBranch(event.target.value)}>
            {branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search employee" aria-label="Search employee" className="pl-10" />
          </div>
        </div>
        {missing > 0 && (
          <label className="mt-3 flex w-fit items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="size-4 accent-slate-900" checked={onlyMissing} onChange={(event) => setOnlyMissing(event.target.checked)} />
            Show only employees without a shift ({missing})
          </label>
        )}
        <div className="mt-3 space-y-2 empty:hidden">
          <Alert>{error}</Alert>
          <Alert tone="green">{notice}</Alert>
        </div>
      </Card>

      <Card>
        {rows === null ? <p className="p-6 text-sm text-slate-500">{error ? 'Not loaded.' : 'Loading…'}</p>
          : visible.length === 0 ? <EmptyState icon={Users} title="No employees here" /> : (
            <>
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-3">
                <label className="flex flex-1 items-center gap-3 whitespace-nowrap text-sm font-medium text-slate-700">
                  <input type="checkbox" className="size-4 accent-slate-900" checked={allChosen}
                    onChange={() => setSelected(allChosen ? new Set() : new Set(visible.map((row) => row.employee_id)))} />
                  {chosen.length ? `${chosen.length} chosen` : `Choose all (${visible.length})`}
                </label>
                {chosen.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-60 max-w-full">
                      <Select aria-label="Shift for the chosen employees" value={bulkShift} disabled={Boolean(saving)} onChange={(event) => setBulkShift(event.target.value)}>
                        <option value="" disabled>Choose a shift</option>
                        {branch.codes.map((code) => <option key={code} value={code}>{code}</option>)}
                        <option value="none">{NOT_SET}</option>
                      </Select>
                    </div>
                    <Button loading={saving === 'bulk'} disabled={!bulkShift || Boolean(saving)}
                      onClick={() => save(chosen, bulkShift === 'none' ? '' : bulkShift, 'bulk')}>Assign to {chosen.length}</Button>
                  </div>
                )}
              </div>
              {/* The same columns as Branch Admin > Attendance; on a phone each employee is a block. */}
              <div className={cx(COLUMNS, 'hidden border-b border-slate-200 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid')} aria-hidden="true">
                <span className="pl-7">Employee</span><span>Assigned shift</span><span>Today’s shift</span>
              </div>
              <ul className="divide-y divide-slate-100">
                {visible.map((row) => (
                  <li key={row.employee_id} className={cx(COLUMNS, 'grid grid-cols-1 items-center gap-3 px-4 py-3')}>
                    <label className="flex min-w-0 cursor-pointer items-center gap-3">
                      <input type="checkbox" className="size-4 shrink-0 accent-slate-900" checked={selected.has(row.employee_id)} onChange={() => toggle(row.employee_id)} />
                      <span className="min-w-0">
                        <span className="block break-words text-sm font-semibold text-slate-900">{row.employee_name}</span>
                        <span className="block text-xs text-slate-500">{row.employee_code}</span>
                      </span>
                    </label>
                    <div className="max-w-xs">
                      <Select aria-label={`Assigned shift of ${row.employee_name}`} value={row.assigned_shift ?? ''} disabled={Boolean(saving)}
                        onChange={(event) => save([row], event.target.value, row.employee_id)}>
                        <option value="">{NOT_SET}</option>
                        {row.assigned_shift && !branch.codes.includes(row.assigned_shift) && <option value={row.assigned_shift} disabled>{row.assigned_shift}</option>}
                        {branch.codes.map((code) => <option key={code} value={code}>{code}</option>)}
                      </Select>
                    </div>
                    <p className="text-sm text-slate-700"><span className="text-slate-500 md:hidden">Today’s shift: </span>{row.today_shift ?? '—'}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
      </Card>
    </div>
  )
}
