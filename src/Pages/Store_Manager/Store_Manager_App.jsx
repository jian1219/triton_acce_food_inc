import { useMemo, useState } from 'react'
import { ChevronRight, CircleDollarSign, ClipboardCheck, FileText, Home, IdCard, LogOut, Monitor, Phone, Search, Settings, Smartphone, Store, Users } from 'lucide-react'
import PhoneNotifications from '../../components/PhoneNotifications'
import { MySignature } from '../../components/SignaturePad'
import { Badge, BrandMark, Button, cx, inputClass } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { getWorkspaceProfile } from '../../lib/session'
import useSessionStorageState from '../../lib/useSessionStorageState'
import { employeeApi, formatDate, leaveTypeLabel, peso, workflowApi } from '../../lib/workflowApi'
import { Panel, Row, Stat, useLoad } from '../Employee_Account/employeeUi'
import BranchAppRequests from '../Branch_Admin_App/Branch_App_Requests'
import BranchAppMe from '../Branch_Admin_App/Branch_App_Me'
import { ChangePassword } from '../Branch_Admin_App/Branch_Admin_App'
import { loadBranchRequests } from '../Branch_Admin_App/branchAppData'
import { getBranchEmployees } from '../Branch_admin/branchEmployees'
import { listBranchFacialAttendanceProgress } from '../../lib/supabase'
import { isSingleShift } from '../../lib/attendanceShifts'
import AnnouncementsPanel from '../../components/PhoneAnnouncements'
import { LIVE } from '../../lib/liveUpdates'
import PhoneMenu from '../../components/PhoneMenu'
import CameraButton from '../../components/WatermarkCamera'
import { TabletUnlockCard } from '../../components/TabletUnlock'
import PhoneFaceAttendance from '../../components/PhoneFaceAttendance'
import ManagerFaceEnroll from '../../components/ManagerFaceEnroll'

const TABS = [
  { id: 'home', label: 'Home', icon: Home, title: 'Home' },
  { id: 'requests', label: 'Requests', icon: ClipboardCheck, title: 'Requests' },
  { id: 'team', label: 'Team', icon: Users, title: 'Team today' },
  { id: 'me', label: 'Me', icon: IdCard, title: 'My Info' },
  { id: 'profile', label: 'Account', icon: Settings, title: 'Account' },
]

// Store Manager approves cash advances the Branch Admin prepared, the Branch Admin's own cash
// advance (no prepare step), and leave the TAFI Admin certified. Their own cash advance goes to
// the Branch Admin, and their own leave to the Owner.
const waitsForManager = ({ kind, request }) => {
  if (kind === 'leave') return request.status === 'pending' && request.approval_stage === 'certified'
  if (request.requester_role === 'store_manager') return false
  if (request.requester_role === 'branch_admin') return ['pending', 'prepared'].includes(request.status)
  return request.status === 'prepared'
}

function managerStep(myEmployeeId) {
  return {
    needsMe: (item) => waitsForManager(item) && item.request.employee_id !== myEmployeeId,
    action: 'approve',
    label: 'Approve',
    todoLabel: 'To approve',
    done: (isLeave) => (isLeave ? 'Leave approved. It now goes to the Owner.' : 'Cash advance approved.'),
  }
}

const manilaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())
const scanTime = (value) => (value
  ? new Date(value).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })
  : '')

// Someone's day so far, from today's face scans, or the attendance entered by hand. A person who has
// timed in counts as present right away; the attendance record itself waits for the time out.
function dayOf(person, scans) {
  const first = [scans?.shift_1_in_at, scans?.shift_1_out_at]
  const second = [scans?.shift_2_in_at, scans?.shift_2_out_at]
  const scanned = [...first, ...second].some(Boolean)
  const late = Number(scans?.late_minutes ?? 0)
  const status = scanned && person.todayStatus === 'Not marked' ? (late > 0 ? 'Present (Late)' : 'Present') : person.todayStatus
  return {
    ...person,
    todayStatus: status,
    marked: status !== 'Not marked',
    scanned,
    late,
    shift: scans?.shift ?? '',
    missedOut: Boolean(scans?.is_invalid),
    // The second part of a split shift shows once it has begun, or the first part was skipped.
    parts: [
      ...(first.some(Boolean) || !second.some(Boolean) ? [first] : []),
      ...(!isSingleShift(scans?.shift) && (second.some(Boolean) || first[1]) ? [second] : []),
    ],
  }
}

const statusTone = (label) => {
  const value = String(label).toLowerCase()
  if (value === 'present' || value.includes('half')) return 'green'
  if (value.includes('late')) return 'amber'
  if (value === 'absent') return 'red'
  if (value === 'not marked') return 'slate'
  return 'violet'
}

function teamCounts(list) {
  const counts = { present: 0, late: 0, absent: 0, notMarked: 0, leave: 0 }
  list.forEach(({ todayStatus }) => {
    const tone = statusTone(todayStatus)
    if (tone === 'green') counts.present += 1
    else if (tone === 'amber') counts.late += 1
    else if (tone === 'red') counts.absent += 1
    else if (tone === 'slate') counts.notMarked += 1
    else counts.leave += 1
  })
  return counts
}

function StoreHome({ requests, team, employee, step, onNavigate }) {
  const todo = (requests.data ?? []).filter(step.needsMe)
  const list = team.data ?? []
  const counts = teamCounts(list)
  const inToday = counts.present + counts.late

  return (
    <div className="space-y-4">
      <AnnouncementsPanel />
      <PhoneFaceAttendance />
      <div className="grid grid-cols-2 gap-3">
        <Stat tone="amber" label="Requests to approve" value={requests.loading ? '…' : todo.length} hint={todo.length ? 'tap to review' : 'all caught up'} onClick={() => onNavigate('requests')} />
        <Stat tone="dark" label="At work today" value={team.loading ? '…' : `${inToday}/${list.length}`} hint={counts.notMarked ? `${counts.notMarked} no time in yet` : 'tap to see your team'} onClick={() => onNavigate('team')} />
      </div>

      <Panel title="Waiting for you" action={todo.length > 0 && (
        <button type="button" onClick={() => onNavigate('requests')} className="text-xs font-semibold text-gold-700">See all</button>
      )}>
        {requests.loading ? <p className="text-sm text-slate-500">Loading…</p>
          : requests.error ? <p className="text-sm text-rose-600">{requests.error}</p>
            : todo.length === 0 ? <p className="text-sm text-slate-500">No cash advance or leave is waiting for your approval.</p>
              : (
                <ul className="divide-y divide-slate-100">
                  {todo.slice(0, 4).map(({ kind, request, at }) => (
                    <li key={`${kind}-${request.id}`}>
                      <button type="button" onClick={() => onNavigate('requests')} className="flex w-full items-center gap-3 py-3 text-left">
                        <span className={cx('grid size-10 shrink-0 place-items-center rounded-2xl', kind === 'leave' ? 'bg-violet-50 text-violet-600' : 'bg-gold-50 text-gold-600')}>
                          {kind === 'leave' ? <FileText className="size-5" /> : <CircleDollarSign className="size-5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-900">{request.employee_name}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {kind === 'leave' ? leaveTypeLabel(request.leave_type) : `Cash advance · ${peso(request.amount)}`} · {formatDate(at)}
                          </span>
                        </span>
                        <ChevronRight className="size-4 text-slate-300" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
      </Panel>

      <button type="button" onClick={() => onNavigate('team')}
        className="flex w-full items-center gap-4 rounded-2xl bg-brand-800 p-4 text-left text-white active:scale-[0.99]">
        <span className="grid size-12 place-items-center rounded-2xl bg-gold-400 text-brand-950"><Users className="size-6" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Today’s attendance</span>
          <span className="block text-sm text-brand-100">
            {team.loading ? 'Loading…' : `${counts.present} present · ${counts.late} late · ${counts.absent} absent${counts.leave ? ` · ${counts.leave} on leave or off` : ''}`}
          </span>
        </span>
        <ChevronRight className="size-5 text-brand-100" />
      </button>

      <TabletUnlockCard />
      <ManagerFaceEnroll />

      {employee.data && (
        <button type="button" onClick={() => onNavigate('me')}
          className="flex w-full items-center gap-4 rounded-3xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200/70 active:scale-[0.99]">
          <span className="grid size-12 place-items-center rounded-2xl bg-violet-50 text-violet-600"><IdCard className="size-6" /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-slate-900">My Info</span>
            <span className="block text-xs text-slate-500">Your payslip, attendance, cash advance and leave</span>
          </span>
          <ChevronRight className="size-5 text-slate-300" />
        </button>
      )}
    </div>
  )
}

const TEAM_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'green', label: 'Present' },
  { id: 'amber', label: 'Late' },
  { id: 'red', label: 'Absent' },
  { id: 'violet', label: 'Leave / off' },
]

function ScanTimes({ person }) {
  if (!person.scanned) {
    // Absent, on leave or day off: the badge already says it.
    const text = !person.marked ? 'No time in yet' : ['green', 'amber'].includes(statusTone(person.todayStatus)) ? 'Entered by hand, no scan times' : ''
    return text ? <p className="pb-3 pl-13 text-sm text-slate-500">{text}</p> : <div className="pb-1" />
  }
  return (
    <div className="space-y-1.5 pb-3 pl-13">
      {person.parts.map(([timeIn, timeOut], index) => (
        <dl key={index} className="grid grid-cols-2 gap-2 text-sm">
          {[['In', timeIn], ['Out', timeOut]].map(([label, at]) => (
            <div key={label} className={cx('flex items-baseline gap-2 rounded-xl px-3 py-1.5', at ? 'bg-brand-50' : 'bg-slate-50')}>
              <dt className="text-slate-500">{label}</dt>
              <dd className={cx('whitespace-nowrap font-semibold tabular-nums', at ? 'text-brand-800' : 'text-slate-400')}>{scanTime(at) || '–'}</dd>
            </div>
          ))}
        </dl>
      ))}
      {(person.late > 0 || person.missedOut) && (
        <p className="text-xs font-medium">
          {person.late > 0 && <span className="text-amber-700">{person.late} min late</span>}
          {person.late > 0 && person.missedOut && ' · '}
          {person.missedOut && <span className="text-rose-700">Missed the time out</span>}
        </p>
      )}
    </div>
  )
}

function StoreTeam({ team }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [openId, setOpenId] = useState('')
  const list = useMemo(() => team.data ?? [], [team.data])
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase()
    return list.filter((person) => (filter === 'all' || statusTone(person.todayStatus) === filter)
      && (!words || `${person.name} ${person.id} ${person.position}`.toLowerCase().includes(words)))
  }, [filter, list, query])

  if (team.loading) return <p className="text-center text-sm text-slate-500">Loading your team…</p>
  if (team.error) return <Panel><p className="text-sm text-rose-600">{team.error}</p></Panel>

  return (
    <div className="space-y-4">
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, ID or position"
          aria-label="Search employees" className={cx(inputClass, 'rounded-2xl bg-white pl-10')} />
      </label>
      <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
        <div className="flex w-max gap-2">
          {TEAM_FILTERS.map(({ id, label }) => {
            const count = id === 'all' ? list.length : list.filter((person) => statusTone(person.todayStatus) === id).length
            return (
              <button key={id} type="button" onClick={() => setFilter(id)} aria-pressed={filter === id}
                className={cx('rounded-full px-3.5 py-2 text-xs font-semibold ring-1 transition',
                  filter === id ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200')}>
                {label} {count}
              </button>
            )
          })}
        </div>
      </div>

      <Panel>
        {shown.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">No employees match.</p> : (
          <ul className="-my-1 divide-y divide-slate-100">
            {shown.map((person) => {
              const open = openId === person.id
              return (
                <li key={person.id}>
                  <button type="button" onClick={() => setOpenId(open ? '' : person.id)} aria-expanded={open}
                    className="flex w-full items-center gap-3 pb-2 pt-3 text-left">
                    <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-slate-100 text-xs font-bold text-slate-600">
                      {person.name.split(/[\s,]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{person.name}</span>
                      <span className="block truncate text-xs text-slate-500">{person.position || 'No position'} · {person.id}</span>
                    </span>
                    {person.marked && <Badge tone={statusTone(person.todayStatus)} className="shrink-0">{person.todayStatus}</Badge>}
                  </button>
                  <ScanTimes person={person} />
                  {open && (
                    <dl className="mb-3 divide-y divide-slate-100 rounded-2xl bg-slate-50 px-3">
                      {person.shift && <Row label="Shift today" value={person.shift} />}
                      <Row label="Status" value={person.employmentClassification} />
                      <Row label="Hired" value={person.hireDate ? formatDate(person.hireDate) : ''} />
                      <Row label="Phone" value={person.phone && (
                        <a href={`tel:${person.phone}`} className="inline-flex items-center gap-1 text-gold-700"><Phone className="size-3.5" /> {person.phone}</a>
                      )} />
                      <Row label="Emergency contact" value={person.emergencyContactName
                        && `${person.emergencyContactName}${person.emergencyContactNumber ? ` · ${person.emergencyContactNumber}` : ''}`} />
                    </dl>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
    </div>
  )
}

function StoreProfile({ profile, onSignOut }) {
  return (
    <div className="space-y-4">
      <Panel title="Account">
        <dl className="divide-y divide-slate-100">
          <Row label="Name" value={profile?.admin_name} />
          <Row label="Email" value={profile?.admin_email} />
          <Row label="Branch" value={profile?.branch_name} />
          <Row label="Location" value={profile?.branch_location} />
        </dl>
      </Panel>
      <Panel title="On a computer">
        <p className="flex gap-3 text-sm text-slate-600">
          <Monitor className="mt-0.5 size-5 shrink-0 text-gold-600" />
          <span>Full employee records, attendance history and weekly tuna consumption are on the Store Manager dashboard. Open <strong>{window.location.origin}/login</strong> on a laptop.</span>
        </p>
      </Panel>
      <Panel title="Install the app">
        <p className="flex gap-3 text-sm text-slate-600">
          <Smartphone className="mt-0.5 size-5 shrink-0 text-gold-600" />
          <span>
            Android (Chrome): menu ⋮ → <strong>Install app</strong> or <strong>Add to Home screen</strong>.<br />
            iPhone (Safari): Share → <strong>Add to Home Screen</strong>.
          </span>
        </p>
      </Panel>
      <Panel title="Phone notifications"><PhoneNotifications /></Panel>
      <Panel title="My signature"><MySignature /></Panel>
      <Panel title="Password"><ChangePassword /></Panel>
      <Button tone="subtle" icon={LogOut} className="w-full py-3" onClick={onSignOut}>Sign out</Button>
    </div>
  )
}

// The Store Manager app on a phone screen: same layout as the Branch Admin phone app.
export default function StoreManagerPhoneApp() {
  const { signOut } = useAuth()
  const [profile] = useState(() => getWorkspaceProfile())
  const token = profile?.session_token
  const [tab, setTab] = useSessionStorageState('tafi-store-manager-app-tab', 'home', TABS.map((item) => item.id))
  const requests = useLoad(() => loadBranchRequests(), [], { live: [LIVE.cashAdvances, LIVE.leaves] })
  // Which employee is the signed-in Store Manager, so their own requests are not theirs to approve.
  const managers = useLoad(() => workflowApi.storeManagerEmployees(), [])
  const team = useLoad(async () => {
    const [{ employees, error }, scans] = await Promise.all([
      getBranchEmployees(token),
      listBranchFacialAttendanceProgress(token, manilaToday()),
    ])
    if (error || scans.error) throw new Error((error || scans.error).message)
    const byCode = new Map((scans.data ?? []).map((row) => [row.employee_code, row]))
    return employees.map((person) => dayOf(person, byCode.get(person.id)))
  }, [token], { live: [LIVE.attendance, LIVE.faceScans] })
  // The manager's own employee record ("Me" tab); an error means the account is not linked yet.
  const employee = useLoad(() => employeeApi.profile(), [])
  const photo = useLoad(async () => (employee.data ? employeeApi.photo() : null), [employee.data])
  const myEmployeeId = (managers.data ?? []).find((row) => row.is_me)?.employee_id ?? null
  const step = useMemo(() => managerStep(myEmployeeId), [myEmployeeId])
  const current = TABS.find((item) => item.id === tab) ?? TABS[0]
  const todoCount = (requests.data ?? []).filter(step.needsMe).length

  const navigate = (id) => {
    setTab(id)
    window.scrollTo({ top: 0 })
  }
  const initials = (profile?.admin_name || 'S').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()

  const page = {
    home: <StoreHome requests={requests} team={team} employee={employee} step={step} onNavigate={navigate} />,
    requests: <BranchAppRequests requests={requests} onChanged={requests.reload} step={step} />,
    team: <StoreTeam team={team} />,
    me: <BranchAppMe employee={employee} />,
    profile: <StoreProfile profile={profile} onSignOut={signOut} />,
  }[current.id]

  return (
    <div className="min-h-screen bg-slate-100 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      <header className="bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-5 pb-8 pt-[max(1.25rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <BrandMark size="sm" />
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] text-brand-50/90">
              <Store className="size-3" /> {profile?.branch_name}
            </span>
            <CameraButton canSeeOthers />
            <PhoneMenu />
          </div>
        </div>
        <div className="mx-auto mt-6 flex max-w-xl items-center gap-4">
          <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-3xl bg-gold-400 text-xl font-bold text-brand-950 ring-4 ring-white/10">
            {photo.data ? <img src={photo.data} alt="" className="size-full object-cover" /> : initials}
          </span>
          <div className="min-w-0">
            <p className="text-xs text-brand-100/75">{current.id === 'home' ? 'Welcome back,' : current.title}</p>
            <p className="truncate text-xl font-semibold">{profile?.admin_name || 'Store Manager'}</p>
            <p className="truncate text-xs text-brand-100/75">
              {current.id === 'me' && employee.data ? `${employee.data.position} · ${employee.data.employee_code}` : `Store Manager · ${profile?.branch_name ?? ''}`}
            </p>
          </div>
        </div>
      </header>

      {/* Bottom tab bar, within thumb reach; it clears the phone's home indicator. */}
      <nav className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]" aria-label="Store Manager app">
        <div className="mx-auto grid max-w-xl grid-cols-5 gap-1 rounded-3xl bg-white/95 p-1.5 shadow-[0_-4px_24px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/70 backdrop-blur">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => navigate(id)} aria-current={tab === id ? 'page' : undefined}
              className={cx('relative flex flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-medium transition',
                tab === id ? 'bg-gold-100 text-gold-700' : 'text-slate-500 hover:bg-slate-50')}>
              <Icon className="size-5" aria-hidden="true" />
              {label}
              {id === 'requests' && todoCount > 0 && (
                <span className="absolute right-1.5 top-1 grid min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{todoCount}</span>
              )}
            </button>
          ))}
        </div>
      </nav>

      <main className="mx-auto -mt-4 max-w-xl px-4">{page}</main>
    </div>
  )
}
