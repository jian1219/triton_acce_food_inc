import { useCallback, useEffect, useState } from 'react'
import { Building2, CheckCircle2, ChevronRight, ClipboardCheck, FileText, Home, IdCard, Images, Landmark, Loader2, LogOut, Monitor, ScanFace, ScanQrCode, Settings, Smartphone, TriangleAlert, X } from 'lucide-react'
import DeviceGate from '../../components/DeviceGate'
import PhoneNotifications from '../../components/PhoneNotifications'
import { MySignature } from '../../components/SignaturePad'
import { BrandMark, Button, cx } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { getWorkspaceProfile } from '../../lib/session'
import useSessionStorageState from '../../lib/useSessionStorageState'
import { employeeApi, formatDate, isHeadOfficeRequest, leaveTypeLabel, peso } from '../../lib/workflowApi'
import { manilaToday, monthLabel } from '../../lib/branchFinance'
import { Panel, Row, Stat, useLoad } from '../Employee_Account/employeeUi'
import BranchAppRequests from '../Branch_Admin_App/Branch_App_Requests'
import BranchAppMe from '../Branch_Admin_App/Branch_App_Me'
import { ChangePassword } from '../Branch_Admin_App/Branch_Admin_App'
import { loadBranchRequests } from '../Branch_Admin_App/branchAppData'
import { LIVE } from '../../lib/liveUpdates'
import TafiAppRoyalty from './TAFI_App_Royalty'
import TafiAppFaces from './TAFI_App_Faces'
import { useRoyaltyMonths } from './royaltyData'
import PhoneMenu from '../../components/PhoneMenu'
import CameraButton from '../../components/WatermarkCamera'
import { QrScanner } from '../../components/QrSignIn'
import { supabase } from '../../lib/client'

// Tablet QR unlock (migration 20261218450000_tablet_qr_unlock): the attendance tablet's Manager
// screen shows a QR with /tafi-app?unlock=<code>. Scanning it here (or with the phone camera, which
// opens this app with the link) approves it, and the tablet unlocks by itself.
const UNLOCK_CODE = /^[A-Za-z0-9_-]{20,100}$/
function unlockCodeFrom(text) {
  const value = (text ?? '').trim()
  try {
    const url = new URL(value, window.location.origin)
    const code = url.searchParams.get('unlock')
    if (url.pathname.startsWith('/tafi-app') && code && UNLOCK_CODE.test(code)) return code
  } catch {
    // not a link
  }
  return null
}

function useTabletUnlock() {
  const [state, setState] = useState(null) // { status: busy | ok | error, text }
  const approve = useCallback(async (code) => {
    setState({ status: 'busy', text: 'Unlocking the tablet…' })
    const { data, error } = await supabase.rpc('tablet_qr_unlock_approve', { p_code: code })
    if (error) setState({ status: 'error', text: error.message })
    else {
      navigator.vibrate?.(60)
      setState({ status: 'ok', text: `${data} tablet unlocked for 10 minutes. You can enroll faces on it now.` })
    }
  }, [])
  // Opened from the tablet QR with the phone camera.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const code = params.get('unlock')
    if (!code) return
    window.history.replaceState(null, '', window.location.pathname)
    if (UNLOCK_CODE.test(code)) approve(code)
  }, [approve])
  return { state, approve, clear: () => setState(null) }
}

function UnlockNotice({ state, onClose }) {
  if (!state) return null
  const Icon = state.status === 'busy' ? Loader2 : state.status === 'ok' ? CheckCircle2 : TriangleAlert
  return (
    <div className={cx('mb-4 flex items-start gap-3 rounded-3xl p-4 text-sm shadow-sm ring-1',
      state.status === 'ok' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
        : state.status === 'error' ? 'bg-rose-50 text-rose-800 ring-rose-200' : 'bg-white text-slate-700 ring-slate-200')}>
      <Icon className={cx('mt-0.5 size-5 shrink-0', state.status === 'busy' && 'animate-spin')} />
      <p className="min-w-0 flex-1">{state.text}</p>
      {state.status !== 'busy' && <button type="button" onClick={onClose} aria-label="Close"><X className="size-4" /></button>}
    </div>
  )
}

const TABS = [
  { id: 'home', label: 'Home', icon: Home, title: 'Home' },
  { id: 'requests', label: 'Requests', icon: ClipboardCheck, title: 'Requests & forms' },
  { id: 'royalty', label: 'Royalty', icon: Landmark, title: 'Royalty fee receipts' },
  { id: 'faces', label: 'Faces', icon: ScanFace, title: 'Enroll faces' },
  { id: 'me', label: 'Me', icon: IdCard, title: 'My Info' },
  { id: 'profile', label: 'Account', icon: Settings, title: 'Account' },
]

// TAFI Admin certifies leave that the Branch Admin prepared, and approves TAFI - HO cash advances
// (the head office has no Branch Admin or Store Manager). Other cash advances are view only here.
const needsTafi = ({ kind, request }) => (kind === 'leave'
  ? request.status === 'pending' && request.approval_stage === 'prepared'
  : isHeadOfficeRequest(request) && ['pending', 'prepared'].includes(request.status))
// Any other branch cash advance still waiting can also be approved here in one step (for example
// when the Branch Admin or Store Manager is absent); it is not counted as a to-do.
const TAFI_STEP = {
  needsMe: needsTafi,
  canAct: ({ kind, request }) => kind === 'cash_advance' && ['pending', 'prepared'].includes(request.status),
  action: (item) => (item.kind === 'leave' ? 'certify' : 'approve'),
  label: (item) => (item.kind === 'leave' ? 'Certify' : 'Approve'),
  todoLabel: 'To do',
  done: (isLeave) => (isLeave ? 'Leave certified. It now goes to the Store Manager.' : 'Cash advance approved. It is added to the employee’s balance for payroll deduction.'),
}

function TafiHome({ requests, royalty, employee, onNavigate, onScanTablet }) {
  const todo = (requests.data ?? []).filter(needsTafi)
  // Billed months before this one that still have no receipt image.
  const thisMonth = manilaToday().slice(0, 7)
  const missing = royalty.rows.filter((row) => row.billing_id && row.monthKey < thisMonth && !royalty.counts[row.billing_id])

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Stat tone="amber" label="Waiting for you" value={requests.loading ? '…' : todo.length} hint={todo.length ? 'tap to review' : 'all caught up'} onClick={() => onNavigate('requests')} />
        <Stat tone="dark" label="Months without receipts" value={royalty.loading ? '…' : missing.length} hint={missing.length ? 'tap to add images' : 'all have images'} onClick={() => onNavigate('royalty')} />
      </div>

      <Panel title="Waiting for you" action={todo.length > 0 && (
        <button type="button" onClick={() => onNavigate('requests')} className="text-xs font-semibold text-gold-700">See all</button>
      )}>
        {requests.loading ? <p className="text-sm text-slate-500">Loading…</p>
          : requests.error ? <p className="text-sm text-rose-600">{requests.error}</p>
            : todo.length === 0 ? <p className="text-sm text-slate-500">Nothing is waiting for you.</p>
              : (
                <ul className="divide-y divide-slate-100">
                  {todo.slice(0, 4).map(({ kind, request, at }) => (
                    <li key={request.id}>
                      <button type="button" onClick={() => onNavigate('requests')} className="flex w-full items-center gap-3 py-3 text-left">
                        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-violet-50 text-violet-600"><FileText className="size-5" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-900">{request.employee_name}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {kind === 'leave' ? leaveTypeLabel(request.leave_type) : `Cash advance ${peso(request.amount)}`}{request.branch_name ? ` · ${request.branch_name}` : ''} · {formatDate(at)}
                          </span>
                        </span>
                        <ChevronRight className="size-4 text-slate-300" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
      </Panel>

      <button type="button" onClick={() => onNavigate('royalty')}
        className="flex w-full items-center gap-4 rounded-3xl bg-brand-800 p-4 text-left text-white shadow-sm active:scale-[0.99]">
        <span className="grid size-12 place-items-center rounded-2xl bg-gold-400 text-brand-950"><Images className="size-6" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Royalty fee receipts</span>
          <span className="block truncate text-xs text-slate-400">
            {missing.length
              ? `${missing[0].branch_name} · ${monthLabel(missing[0].monthKey)}${missing.length > 1 ? ` and ${missing.length - 1} more` : ''} need images`
              : 'Add check and deposit photos by month'}
          </span>
        </span>
        <ChevronRight className="size-5 text-slate-500" />
      </button>

      <button type="button" onClick={onScanTablet}
        className="flex w-full items-center gap-4 rounded-3xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200/70 active:scale-[0.99]">
        <span className="grid size-12 place-items-center rounded-2xl bg-gold-100 text-gold-700"><ScanQrCode className="size-6" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-900">Unlock a tablet</span>
          <span className="block text-xs text-slate-500">Scan the QR on the attendance tablet&apos;s Manager screen</span>
        </span>
        <ChevronRight className="size-5 text-slate-300" />
      </button>

      <button type="button" onClick={() => onNavigate('faces')}
        className="flex w-full items-center gap-4 rounded-3xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200/70 active:scale-[0.99]">
        <span className="grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-600"><ScanFace className="size-6" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-900">Enroll faces</span>
          <span className="block text-xs text-slate-500">Use this phone's camera; the branch tablet gets the face at once</span>
        </span>
        <ChevronRight className="size-5 text-slate-300" />
      </button>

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

function TafiProfile({ profile, onSignOut }) {
  return (
    <div className="space-y-4">
      <Panel title="Account">
        <dl className="divide-y divide-slate-100">
          <Row label="Name" value={profile?.admin_name} />
          <Row label="Email" value={profile?.admin_email} />
          <Row label="Role" value="TAFI Admin (head office)" />
        </dl>
      </Panel>
      <Panel title="On a computer">
        <p className="flex gap-3 text-sm text-slate-600">
          <Monitor className="mt-0.5 size-5 shrink-0 text-gold-600" />
          <span>Payroll, billing, tuna, branch records and everything else are on the full TAFI Admin dashboard. Open <strong>{window.location.origin}/login</strong> on a laptop.</span>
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

// Also shown by the installed /tafi-dashboard app on phone screens.
export function TafiAppShell() {
  const { signOut } = useAuth()
  const [profile] = useState(() => getWorkspaceProfile())
  const token = profile?.session_token
  const [tab, setTab] = useSessionStorageState('tafi-admin-app-tab', 'home', TABS.map((item) => item.id))
  const requests = useLoad(() => loadBranchRequests(), [], { live: [LIVE.cashAdvances, LIVE.leaves] })
  const royalty = useRoyaltyMonths(token, Number(manilaToday().slice(0, 4)))
  // The admin's own employee record ("Me" tab); an error means the account is not linked yet.
  const employee = useLoad(() => employeeApi.profile(), [])
  const photo = useLoad(async () => (employee.data ? employeeApi.photo() : null), [employee.data])
  const current = TABS.find((item) => item.id === tab) ?? TABS[0]
  const todoCount = (requests.data ?? []).filter(needsTafi).length
  const tabletUnlock = useTabletUnlock()
  const [scanningTablet, setScanningTablet] = useState(false)

  const navigate = (id) => {
    setTab(id)
    window.scrollTo({ top: 0 })
  }
  const initials = (profile?.admin_name || 'T').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()

  const page = {
    home: <TafiHome requests={requests} royalty={royalty} employee={employee} onNavigate={navigate} onScanTablet={() => setScanningTablet(true)} />,
    requests: <BranchAppRequests requests={requests} onChanged={requests.reload} step={TAFI_STEP} />,
    royalty: <TafiAppRoyalty token={token} />,
    faces: <TafiAppFaces />,
    me: <BranchAppMe employee={employee} />,
    profile: <TafiProfile profile={profile} onSignOut={signOut} />,
  }[current.id]

  return (
    <div className="min-h-screen bg-slate-100 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      <header className="bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-5 pb-8 pt-[max(1.25rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <BrandMark size="sm" />
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] text-brand-50/90">
              <Building2 className="size-3" /> Head office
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
            <p className="truncate text-xl font-semibold">{profile?.admin_name || 'TAFI Admin'}</p>
            <p className="truncate text-xs text-brand-100/75">
              {current.id === 'me' && employee.data ? `${employee.data.position} · ${employee.data.employee_code}` : 'TAFI Admin · Triton ACCE Food Inc.'}
            </p>
          </div>
        </div>
      </header>

      {/* Bottom tab bar, within thumb reach; it clears the phone's home indicator. */}
      <nav className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]" aria-label="TAFI Admin app">
        <div className="mx-auto grid max-w-xl grid-cols-6 gap-1 rounded-3xl bg-white/95 p-1.5 shadow-[0_-4px_24px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/70 backdrop-blur">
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

      <main className="mx-auto -mt-4 max-w-xl px-4">
        <UnlockNotice state={tabletUnlock.state} onClose={tabletUnlock.clear} />
        {page}
      </main>
      {scanningTablet && (
        <QrScanner
          title="Scan the tablet's unlock QR"
          help="Tap Manager on the attendance tablet, then point the camera at its QR code."
          wrong="That is not a tablet unlock QR code."
          parse={unlockCodeFrom}
          onClose={() => setScanningTablet(false)}
          onCode={(code) => { setScanningTablet(false); tabletUnlock.approve(code) }}
        />
      )}
    </div>
  )
}

export default function TafiAdminApp() {
  return (
    <DeviceGate
      roles={['tafi_admin']}
      icon={Building2}
      title="TAFI Admin"
      description="Certify leave requests, add royalty fee receipts and enroll employees' faces from your phone."
      manifest="/tafi-app.webmanifest"
      appTitle="Triton TAFI Admin"
      submitLabel="Sign in"
      footnote="Use your TAFI Admin email and password. Forgot it? Ask the Super Admin to reset it."
      wrongAccountLabel="Sign out and use a TAFI Admin account"
    >
      {() => <TafiAppShell />}
    </DeviceGate>
  )
}
