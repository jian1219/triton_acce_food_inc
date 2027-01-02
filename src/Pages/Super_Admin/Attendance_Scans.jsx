import { useEffect, useMemo, useState } from 'react'
import { Camera, ChevronLeft, ChevronRight, ImageOff, LoaderCircle, LogIn, LogOut, Pencil, Search, Trash2, UserCog } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Input, Modal, Select, cx } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'
import { useConfirm } from '../../lib/ConfirmationContext'
import { LIVE, useLiveRefresh } from '../../lib/liveUpdates'
import { overtimeHoursText } from '../../lib/faceOvertime'
import TimeOutModal from './Time_Out_Modal'
import ChangeShiftModal from './Change_Shift_Modal'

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
const shiftScans = (employee) => employee.scans.filter((scan) => !scan.overtime_id) // without the overtime
const longDate = (date) => new Intl.DateTimeFormat('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
const punchLabel = (scan) => scan.overtime_id ? `Overtime time ${scan.punch_type}` : `${scan.punch_type === 'in' ? 'Time in' : 'Time out'}${scan.shift_block === 2 ? ' · 2nd shift' : ''}`

function ScanCard({ scan, onOpen, onDelete, deleting }) {
  const isIn = scan.punch_type === 'in'
  const bySuperAdmin = scan.source === 'super_admin' || scan.source === 'time_request' // typed, not scanned
  return (
    <div className="relative w-28 shrink-0">
    <button type="button" onClick={() => scan.photo && onOpen(scan)} disabled={!scan.photo}
      className="group w-full overflow-hidden rounded-2xl bg-slate-50 text-left ring-1 ring-slate-200 transition enabled:hover:ring-amber-400">
      <div className="relative aspect-[3/4] bg-slate-200">
        {scan.photo
          ? <img src={scan.photo} alt={`${scan.employee_name}, ${punchLabel(scan)}`} className="size-full object-cover" loading="lazy" />
          : bySuperAdmin ? (
            <span className="flex size-full flex-col items-center justify-center gap-1.5 bg-brand-50 px-2 pt-6 text-center text-brand-800" title={scan.note ?? ''}>
              <UserCog className="size-6 shrink-0" aria-hidden="true" />
              <span className="line-clamp-4 break-words text-[11px] leading-snug">{scan.note}</span>
            </span>
          ) : <span className="grid size-full place-items-center text-slate-400"><ImageOff className="size-6" /></span>}
        <span className={cx('absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white',
          scan.overtime_id ? 'bg-amber-600' : isIn ? 'bg-emerald-600' : 'bg-sky-600')}>
          {isIn ? <LogIn className="size-3" /> : <LogOut className="size-3" />} {scan.overtime_id ? 'OT ' : ''}{isIn ? 'IN' : 'OUT'}
        </span>
      </div>
      <div className="px-2 py-1.5">
        <p className="text-xs font-semibold tabular-nums text-slate-900">{timeOf(scan.recorded_at)}</p>
        <p className="truncate text-[10px] text-slate-500">{punchLabel(scan)}{scan.source === 'phone' ? ' · Phone' : ''}</p>
        {scan.source === 'time_request' && <p className="text-[10px] font-semibold text-brand-700" title={scan.note ?? ''}>Time request accepted</p>}
        {scan.overtime_id && !isIn && <p className="text-[10px] font-semibold text-amber-700">{overtimeHoursText(scan.hours)}</p>}
        {scan.source === 'super_admin' && <p className="text-[10px] font-semibold text-brand-700">By Super Admin</p>}
      </div>
    </button>
    <button type="button" onClick={() => onDelete(scan)} disabled={deleting}
      className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-white/90 text-rose-600 shadow ring-1 ring-rose-200 transition hover:bg-rose-600 hover:text-white disabled:opacity-60"
      aria-label={scan.overtime_id ? `Delete the overtime of ${scan.employee_name}` : `Delete ${punchLabel(scan)} and later scans for ${scan.employee_name}`}
      title={scan.overtime_id ? 'Delete this overtime and its hours' : scan.punch_number === 1 ? 'Delete this and later scans (restart the day)' : 'Delete this and later scans'}>
      {deleting ? <LoaderCircle className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
    </button>
    </div>
  )
}

export default function AttendanceScans({ branches }) {
  const [date, setDate] = useState(manilaToday)
  const [branchId, setBranchId] = useState('')
  const [query, setQuery] = useState('')
  const [state, setState] = useState({ loading: true, error: '', rows: [] })
  const [open, setOpen] = useState(null)
  const [reload, setReload] = useState(0)
  const [deletingId, setDeletingId] = useState(null)
  const [notice, setNotice] = useState('')
  const [timingOut, setTimingOut] = useState(null) // the open time in
  const [changingShift, setChangingShift] = useState(null) // { branchId, code, name }
  const confirm = useConfirm()
  useLiveRefresh([LIVE.faceScans, LIVE.overtime], () => setReload((n) => n + 1))

  useEffect(() => {
    let active = true
    Promise.all([controlApi.attendanceScans(date, branchId), controlApi.overtimeScans(date, branchId)])
      .then(([scans, overtime]) => active && setState({
        loading: false, error: '',
        rows: [...(scans ?? []), ...(overtime ?? []).map((o) => ({ ...o, punch_id: `overtime-${o.overtime_id}-${o.punch_type}` }))],
      }))
      .catch((error) => active && setState({ loading: false, error: error.message, rows: [] }))
    return () => { active = false }
  }, [date, branchId, reload])

  const deleteOvertime = async (scan) => {
    if (!await confirm({
      title: 'Delete this overtime?',
      message: `Delete ${scan.employee_name}'s overtime on ${longDate(date)}, both the time in and the time out? Its hours are taken off their overtime. This cannot be undone.`,
      confirmLabel: 'Delete overtime',
    })) return
    setDeletingId(scan.punch_id)
    setNotice('')
    setState((s) => ({ ...s, error: '' }))
    try {
      await controlApi.deleteOvertime(scan.overtime_id)
      setNotice(`${scan.employee_name}'s overtime was deleted.`)
      setReload((n) => n + 1)
    } catch (error) {
      setState((s) => ({ ...s, error: error.message }))
    } finally {
      setDeletingId(null)
    }
  }

  // Deletes this punch and every later punch of the employee that day, so scanning starts again from it.
  const deleteScan = async (scan) => {
    if (scan.overtime_id) return deleteOvertime(scan)
    const restart = scan.punch_number === 1
    const accepted = await confirm({
      title: restart ? 'Restart this employee’s day?' : 'Delete this scan and later scans?',
      message: restart
        ? `Delete all of ${scan.employee_name}'s scans on ${longDate(date)}. Attendance saved from them is removed, and the next scan on the tablet counts as a fresh time in. This cannot be undone.`
        : `Delete ${scan.employee_name}'s ${punchLabel(scan).toLowerCase()} and any later scans on ${longDate(date)}. Attendance is recalculated, and the next scan on the tablet records this punch again. This cannot be undone.`,
      confirmLabel: restart ? 'Delete and restart' : 'Delete scans',
    })
    if (!accepted) return
    setDeletingId(scan.punch_id)
    setNotice('')
    setState((s) => ({ ...s, error: '' }))
    try {
      await controlApi.deleteFacialPunch(scan.branch_id, date, scan.employee_code, scan.punch_number)
      setNotice(restart
        ? `${scan.employee_name}'s day was cleared. They can time in again on the tablet.`
        : `${scan.employee_name}'s ${punchLabel(scan).toLowerCase()} and later scans were deleted.`)
      setReload((n) => n + 1)
    } catch (error) {
      setState((s) => ({ ...s, error: error.message }))
    } finally {
      setDeletingId(null)
    }
  }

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
        {longDate(date)} · Every face scan from the attendance tablets and the phone apps (marked Phone), with the photo taken at that moment. Photos are kept for 60 days.
        Use the trash button on a scan to delete it and every later scan of that employee that day. Deleting the first time in restarts their day.
        Use <strong>Time out</strong> for someone who timed in but cannot scan out, for example because you sent them out of the store.
      </p>

      <Alert>{state.error}</Alert>
      <Alert tone="green">{notice}</Alert>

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
                  {employee.scans.map((scan) => <ScanCard key={scan.punch_id} scan={scan} onOpen={setOpen} onDelete={deleteScan} deleting={deletingId === scan.punch_id} />)}
                </div>
                <div className="flex shrink-0 gap-2 self-start md:ml-auto md:flex-col md:self-center">
                <Button tone="subtle" icon={Pencil} aria-label={`Change shift of ${employee.name}`}
                  onClick={() => { setNotice(''); setChangingShift({ branchId: employee.scans[0].branch_id, code: employee.code, name: employee.name }) }}>Change shift</Button>
                {shiftScans(employee).at(-1)?.punch_type === 'in' && (
                  <Button tone="subtle" icon={LogOut} onClick={() => { setNotice(''); setTimingOut(shiftScans(employee).at(-1)) }}
                    aria-label={`Time out ${employee.name}`}>Time out</Button>
                )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ))}

      {changingShift && (
        <ChangeShiftModal employee={changingShift} date={date} dateLabel={longDate(date)} onClose={() => setChangingShift(null)}
          onSaved={(message) => { setNotice(message); setChangingShift(null); setReload((n) => n + 1) }} />
      )}
      {timingOut && (
        <TimeOutModal scan={timingOut} date={date} dateLabel={longDate(date)} isToday={date === today} onClose={() => setTimingOut(null)}
          onSaved={({ status, time }) => {
            setNotice(`${timingOut.employee_name} was timed out at ${time}.${status === 'half_day' ? ' They can still time in for the second part of the shift.' : ''}`)
            setTimingOut(null)
            setReload((n) => n + 1)
          }} />
      )}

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
