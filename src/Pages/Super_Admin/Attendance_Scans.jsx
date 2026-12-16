import { useEffect, useMemo, useState } from 'react'
import { Camera, ChevronLeft, ChevronRight, ImageOff, LogIn, LogOut, Search } from 'lucide-react'
import { Alert, Badge, Card, EmptyState, Input, Modal, Select, cx } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

function manilaToday() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

function shiftDay(date, days) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const timeOf = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date(value))
const longDate = (date) => new Intl.DateTimeFormat('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
const punchLabel = (scan) => `${scan.punch_type === 'in' ? 'Time in' : 'Time out'}${scan.shift_block === 2 ? ' · 2nd shift' : ''}`

function ScanCard({ scan, onOpen }) {
  const isIn = scan.punch_type === 'in'
  return (
    <button type="button" onClick={() => scan.photo && onOpen(scan)} disabled={!scan.photo}
      className="group w-28 shrink-0 overflow-hidden rounded-2xl bg-slate-50 text-left ring-1 ring-slate-200 transition enabled:hover:ring-amber-400">
      <div className="relative aspect-[3/4] bg-slate-200">
        {scan.photo
          ? <img src={scan.photo} alt={`${scan.employee_name}, ${punchLabel(scan)}`} className="size-full object-cover" loading="lazy" />
          : <span className="grid size-full place-items-center text-slate-400"><ImageOff className="size-6" /></span>}
        <span className={cx('absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white',
          isIn ? 'bg-emerald-600' : 'bg-sky-600')}>
          {isIn ? <LogIn className="size-3" /> : <LogOut className="size-3" />} {isIn ? 'IN' : 'OUT'}
        </span>
      </div>
      <div className="px-2 py-1.5">
        <p className="text-xs font-semibold tabular-nums text-slate-900">{timeOf(scan.recorded_at)}</p>
        <p className="truncate text-[10px] text-slate-500">{punchLabel(scan)}</p>
      </div>
    </button>
  )
}

export default function AttendanceScans({ branches }) {
  const [date, setDate] = useState(manilaToday)
  const [branchId, setBranchId] = useState('')
  const [query, setQuery] = useState('')
  const [state, setState] = useState({ loading: true, error: '', rows: [] })
  const [open, setOpen] = useState(null)

  useEffect(() => {
    let active = true
    controlApi.attendanceScans(date, branchId)
      .then((rows) => active && setState({ loading: false, error: '', rows: rows ?? [] }))
      .catch((error) => active && setState({ loading: false, error: error.message, rows: [] }))
    return () => { active = false }
  }, [date, branchId])

  const changeDate = (next) => {
    setState((s) => ({ ...s, loading: true }))
    setDate(next)
  }

  // Branch -> employee -> scans
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const byEmployee = new Map()
    state.rows
      .filter((r) => !q || `${r.employee_name} ${r.employee_code}`.toLowerCase().includes(q))
      .forEach((r) => {
        const key = `${r.branch_id}:${r.employee_code}`
        if (!byEmployee.has(key)) byEmployee.set(key, { key, branch: r.branch_name, name: r.employee_name, code: r.employee_code, position: r.employee_position, scans: [] })
        byEmployee.get(key).scans.push(r)
      })
    const byBranch = new Map()
    byEmployee.forEach((employee) => {
      if (!byBranch.has(employee.branch)) byBranch.set(employee.branch, [])
      byBranch.get(employee.branch).push(employee)
    })
    return [...byBranch.entries()]
  }, [state.rows, query])

  const total = state.rows.length
  const withPhoto = state.rows.filter((r) => r.photo).length
  const today = manilaToday()

  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => changeDate(shiftDay(date, -1))} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Previous day"><ChevronLeft className="size-4" /></button>
          <Input type="date" value={date} max={today} onChange={(e) => e.target.value && changeDate(e.target.value)} className="w-40" aria-label="Date" />
          <button type="button" onClick={() => changeDate(shiftDay(date, 1))} disabled={date >= today} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label="Next day"><ChevronRight className="size-4" /></button>
        </div>
        <Select value={branchId} onChange={(e) => { setState((s) => ({ ...s, loading: true })); setBranchId(e.target.value) }} className="lg:w-60" aria-label="Branch">
          <option value="">All branches</option>
          {branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
        </Select>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search employee" className="pl-10" />
        </div>
        <div className="flex gap-2 text-xs">
          <Badge tone="blue">{total} scan{total === 1 ? '' : 's'}</Badge>
          <Badge tone="green">{withPhoto} with photo</Badge>
        </div>
      </Card>

      <p className="text-sm text-slate-500">
        {longDate(date)} · Every face scan from the attendance tablets, with the photo taken at that moment. Photos are kept for 60 days.
      </p>

      <Alert>{state.error}</Alert>

      {state.loading ? (
        <Card className="p-8 text-center text-sm text-slate-500">Loading scans…</Card>
      ) : groups.length === 0 ? (
        <Card><EmptyState icon={Camera} title="No face scans on this day">{query ? 'No employee matches the search.' : 'Scans from the attendance tablets show up here.'}</EmptyState></Card>
      ) : groups.map(([branch, employees]) => (
        <Card key={branch}>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <h3 className="font-semibold text-slate-900">{branch}</h3>
            <span className="text-xs text-slate-500">{employees.length} employee{employees.length === 1 ? '' : 's'}</span>
          </div>
          <ul className="divide-y divide-slate-100">
            {employees.map((employee) => (
              <li key={employee.key} className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-center">
                <div className="md:w-56 md:shrink-0">
                  <p className="font-medium text-slate-900">{employee.name}</p>
                  <p className="text-xs text-slate-500">{employee.position || 'Employee'} · {employee.code}</p>
                </div>
                <div className="flex gap-3 overflow-x-auto pb-1">
                  {employee.scans.map((scan) => <ScanCard key={scan.punch_id} scan={scan} onOpen={setOpen} />)}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ))}

      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.employee_name ?? ''}
        description={open ? `${punchLabel(open)} · ${timeOf(open.recorded_at)} · ${open.branch_name}` : ''} width="max-w-md">
        {open && (
          <div className="space-y-3">
            <img src={open.photo} alt={`${open.employee_name}, ${punchLabel(open)}`} className="mx-auto w-full max-w-xs rounded-2xl object-cover" />
            <p className="text-center text-xs text-slate-500">
              {open.similarity ? `Face match ${(Number(open.similarity) * 100).toFixed(0)}% · ` : ''}{longDate(date)}
            </p>
          </div>
        )}
      </Modal>
    </div>
  )
}
