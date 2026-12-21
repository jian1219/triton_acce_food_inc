import { useCallback, useState } from 'react'
import { Camera, ChevronRight, CircleDollarSign, ClipboardCheck, FileText, Home, IdCard, KeyRound, LogOut, Monitor, PackageCheck, Settings, Smartphone, Store } from 'lucide-react'
import DeviceGate from '../../components/DeviceGate'
import { QrGate, ScanQrButton } from '../../components/QrSignIn'
import PhoneNotifications from '../../components/PhoneNotifications'
import { MySignature } from '../../components/SignaturePad'
import { Alert, BrandMark, Button, Field, PasswordInput, cx } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/client'
import { getWorkspaceProfile } from '../../lib/session'
import useSessionStorageState from '../../lib/useSessionStorageState'
import { employeeApi, formatDate, leaveTypeLabel, peso } from '../../lib/workflowApi'
import { Panel, Row, Stat, useLoad } from '../Employee_Account/employeeUi'
import BranchAppRequests from './Branch_App_Requests'
import BranchAppInventory from './Branch_App_Inventory'
import BranchAppMe from './Branch_App_Me'
import BranchAppOrderSlips from './Branch_App_Order_Slips'
import { inventoryApi, loadBranchRequests, needsBranchAdmin } from './branchAppData'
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
  { id: 'inventory', label: 'Inventory', icon: PackageCheck, title: 'Daily inventory log' },
  { id: 'slips', label: 'Slips', icon: Camera, title: 'Order slips' },
  { id: 'me', label: 'Me', icon: IdCard, title: 'My Info' },
  { id: 'profile', label: 'Account', icon: Settings, title: 'Account' },
]

function BranchHome({ requests, inventory, employee, onNavigate }) {
  const todo = (requests.data ?? []).filter(needsBranchAdmin)
  const items = inventory.data?.items ?? []
  const logged = inventory.data?.loggedIds?.size ?? 0

  return (
    <div className="space-y-4">
      <AnnouncementsPanel />
      <PhoneFaceAttendance />
      <div className="grid grid-cols-2 gap-3">
        <Stat tone="amber" label="Requests to prepare" value={requests.loading ? '…' : todo.length} hint={todo.length ? 'tap to review' : 'all caught up'} onClick={() => onNavigate('requests')} />
        <Stat tone="dark" label="Inventory logged today" value={inventory.loading ? '…' : `${logged}/${items.length}`} hint={items.length && logged >= items.length ? 'complete' : 'tap to log usage'} onClick={() => onNavigate('inventory')} />
      </div>

      <Panel title="Waiting for you" action={todo.length > 0 && (
        <button type="button" onClick={() => onNavigate('requests')} className="text-xs font-semibold text-gold-700">See all</button>
      )}>
        {requests.loading ? <p className="text-sm text-slate-500">Loading…</p>
          : requests.error ? <p className="text-sm text-rose-600">{requests.error}</p>
            : todo.length === 0 ? <p className="text-sm text-slate-500">No cash advance or leave is waiting for you.</p>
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

      <button type="button" onClick={() => onNavigate('inventory')}
        className="flex w-full items-center gap-4 rounded-3xl bg-brand-800 p-4 text-left text-white shadow-sm active:scale-[0.99]">
        <span className="grid size-12 place-items-center rounded-2xl bg-gold-400 text-brand-950"><PackageCheck className="size-6" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Log today’s usage</span>
          <span className="block text-xs text-slate-400">{items.length - logged > 0 ? `${items.length - logged} item${items.length - logged === 1 ? '' : 's'} not logged yet` : 'Everything is logged'}</span>
        </span>
        <ChevronRight className="size-5 text-slate-500" />
      </button>

      <button type="button" onClick={() => onNavigate('slips')}
        className="flex w-full items-center gap-4 rounded-3xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200/70 active:scale-[0.99]">
        <span className="grid size-12 place-items-center rounded-2xl bg-gold-100 text-gold-700"><Camera className="size-6" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-900">Order slips</span>
          <span className="block text-xs text-slate-500">Take photos of today’s order slips</span>
        </span>
        <ChevronRight className="size-5 text-slate-300" />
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

export function ChangePassword() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState({ tone: 'red', text: '' })

  const submit = async (event) => {
    event.preventDefault()
    if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      return setMessage({ tone: 'red', text: 'Use at least 10 characters with letters and numbers.' })
    }
    if (password !== confirm) return setMessage({ tone: 'red', text: 'The two passwords do not match.' })
    setBusy(true)
    const { error } = await supabase.rpc('app_change_own_password', { p_new_password: password })
    setBusy(false)
    if (error) return setMessage({ tone: 'red', text: error.message })
    setPassword('')
    setConfirm('')
    setMessage({ tone: 'green', text: 'Password changed. Use the new password next time you sign in.' })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="New password" htmlFor="ba-new-password"><PasswordInput id="ba-new-password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" /></Field>
      <Field label="Type it again" htmlFor="ba-confirm-password"><PasswordInput id="ba-confirm-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" /></Field>
      <Alert tone={message.tone}>{message.text}</Alert>
      <Button type="submit" tone="dark" icon={KeyRound} loading={busy} className="w-full">Change password</Button>
    </form>
  )
}

function BranchProfile({ profile, onSignOut }) {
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
          <span>Payroll, sales, inventory and everything else are on the full Branch Admin dashboard. Open <strong>{window.location.origin}/login</strong> on a laptop.</span>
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

function BranchAppShell() {
  const { signOut } = useAuth()
  const [profile] = useState(() => getWorkspaceProfile())
  const token = profile?.session_token
  const [tab, setTab] = useSessionStorageState('tafi-branch-app-tab', 'home', TABS.map((item) => item.id))
  const requests = useLoad(() => loadBranchRequests(), [], { live: [LIVE.cashAdvances, LIVE.leaves] })
  // The admin's own employee record ("Me" tab); an error means the account is not linked yet.
  const employee = useLoad(() => employeeApi.profile(), [])
  const photo = useLoad(async () => (employee.data ? employeeApi.photo() : null), [employee.data])
  const inventory = useLoad(async () => {
    const items = await inventoryApi.today(token)
    const date = items[0]?.usage_date
    const logged = date ? await inventoryApi.history(token, date) : []
    return { items, loggedIds: new Set(logged.map((row) => row.branch_inventory_id)) }
  }, [token], { live: [LIVE.inventoryLog] })
  const current = TABS.find((item) => item.id === tab) ?? TABS[0]
  const todoCount = (requests.data ?? []).filter(needsBranchAdmin).length

  // Usage saved during this visit counts as logged straight away, without reloading the list.
  const [savedUsage, setSavedUsage] = useState({})
  const onInventorySaved = useCallback((id, usage) => setSavedUsage((map) => ({ ...map, [id]: usage })), [])
  const inventoryView = {
    ...inventory,
    data: inventory.data && {
      items: inventory.data.items.map((item) => (item.branch_inventory_id in savedUsage
        ? { ...item, usage_quantity: savedUsage[item.branch_inventory_id], ending_stock: Number(item.beginning_stock) - savedUsage[item.branch_inventory_id] }
        : item)),
      loggedIds: new Set([...inventory.data.loggedIds, ...Object.keys(savedUsage)]),
    },
  }

  const navigate = (id) => {
    setTab(id)
    window.scrollTo({ top: 0 })
  }
  const initials = (profile?.admin_name || 'B').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()

  const page = {
    home: <BranchHome requests={requests} inventory={inventoryView} employee={employee} onNavigate={navigate} />,
    requests: <BranchAppRequests requests={requests} onChanged={requests.reload} />,
    inventory: <BranchAppInventory token={token} inventory={inventoryView} onSaved={onInventorySaved} />,
    slips: <BranchAppOrderSlips token={token} />,
    me: <BranchAppMe employee={employee} />,
    profile: <BranchProfile profile={profile} onSignOut={signOut} />,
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
            <p className="truncate text-xl font-semibold">{profile?.admin_name || 'Branch Admin'}</p>
            <p className="truncate text-xs text-brand-100/75">
              {current.id === 'me' && employee.data ? `${employee.data.position} · ${employee.data.employee_code}` : `Branch Admin · ${profile?.branch_name ?? ''}`}
            </p>
          </div>
        </div>
      </header>

      {/* Bottom tab bar, within thumb reach; it clears the phone's home indicator. */}
      <nav className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]" aria-label="Branch Admin app">
        <div className="mx-auto grid max-w-xl grid-cols-6 gap-0.5 rounded-3xl bg-white/95 p-1.5 shadow-[0_-4px_24px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/70 backdrop-blur">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => navigate(id)} aria-current={tab === id ? 'page' : undefined}
              className={cx('relative flex min-w-0 flex-col items-center gap-1 rounded-2xl py-2 text-[10.5px] font-medium transition',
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

export default function BranchAdminApp() {
  return (
    <QrGate role="branch_admin">{(scan) => (
    <DeviceGate
      roles={['branch_admin']}
      icon={Store}
      title="Branch Admin"
      description="Prepare employee requests, log the daily inventory and photograph order slips from your phone."
      manifest="/branch-admin.webmanifest"
      appTitle="Triton Branch Admin"
      submitLabel="Sign in"
      footnote="Use your Branch Admin email and password. Forgot it? Ask the Super Admin to reset it."
      wrongAccountLabel="Sign out and use a Branch Admin account"
      belowSignIn={<ScanQrButton onCode={scan} />}
    >
      {() => <BranchAppShell />}
    </DeviceGate>
    )}</QrGate>
  )
}
