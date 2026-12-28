import { CalendarCheck, CircleDollarSign, Home, UserRound, Wallet } from 'lucide-react'
import DeviceGate from '../../components/DeviceGate'
import { Alert, Button, cx } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { employeeApi } from '../../lib/workflowApi'
import useSessionStorageState from '../../lib/useSessionStorageState'
import EmployeeHome from './Employee_Home'
import EmployeePayslip from './Employee_Payslip'
import EmployeeCashAdvance from './Employee_Cash_Advance'
import EmployeeLeave from './Employee_Leave'
import EmployeeProfile from './Employee_Profile'
import { useLoad } from './employeeUi'
import PhoneMenu from '../../components/PhoneMenu'
import CameraButton from '../../components/WatermarkCamera'
import { QrGate, ScanQrButton } from '../../components/QrSignIn'
import { InstallAppSheet } from '../../components/InstallApp'

const TABS = [
  { id: 'home', label: 'Home', icon: Home, title: 'Home' },
  { id: 'payslip', label: 'Payslip', icon: Wallet, title: 'My payslip' },
  { id: 'cash', label: 'Cash', icon: CircleDollarSign, title: 'Cash advance' },
  { id: 'leave', label: 'Leave', icon: CalendarCheck, title: 'Leave' },
  { id: 'profile', label: 'Profile', icon: UserRound, title: 'My profile' },
]

const titleCase = (text) => text.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (letter) => letter.toUpperCase())
// Records hold "LAST NAME, FIRST NAMES".
const firstName = (name) => titleCase(((name.split(',')[1] ?? name).trim().split(/\s+/)[0]) || name)
const initialsOf = (name) => {
  const [last, first] = name.split(',').map((part) => part.trim())
  return (first ? [first, last] : name.split(/\s+/)).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
}

function Avatar({ name, photo, className }) {
  return (
    <span className={cx('grid shrink-0 place-items-center overflow-hidden rounded-full bg-gold-400 font-semibold text-brand-950', className)}>
      {photo ? <img src={photo} alt="" className="size-full object-cover" /> : initialsOf(name)}
    </span>
  )
}

function Identity({ profile, photo }) {
  return (
    <section className="-mx-4 -mt-4 bg-brand-800 px-4 pb-6 pt-2 text-center text-white">
      <Avatar name={profile.name} photo={photo} className="mx-auto size-24 text-3xl ring-4 ring-white/20" />
      <p className="mt-3 break-words text-xl font-semibold leading-snug">{titleCase(profile.name)}</p>
      <p className="mt-0.5 text-sm text-brand-100">{profile.position}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2 text-sm">
        <span className="rounded-full bg-white/10 px-3 py-1">{profile.branch_name}</span>
        <span className="rounded-full bg-white/10 px-3 py-1">{profile.employee_code}</span>
      </div>
    </section>
  )
}

function EmployeeShell() {
  const { signOut } = useAuth()
  const [tab, setTab] = useSessionStorageState('tafi-employee-app-tab', 'home', TABS.map((item) => item.id))
  const profile = useLoad(() => employeeApi.profile(), [])
  const photo = useLoad(() => employeeApi.photo(), [])
  const current = TABS.find((item) => item.id === tab) ?? TABS[0]

  const navigate = (id) => {
    setTab(id)
    window.scrollTo({ top: 0 })
  }

  if (profile.loading) {
    return <div className="grid min-h-screen place-items-center bg-slate-100 text-sm text-slate-500">Loading your profile…</div>
  }
  if (profile.error || !profile.data) {
    return (
      <div className="mx-auto max-w-md space-y-4 p-6">
        <Alert>{profile.error || 'Your profile could not be loaded.'}</Alert>
        <Button tone="dark" className="w-full" onClick={signOut}>Sign out</Button>
      </div>
    )
  }

  const data = profile.data
  const page = {
    home: <EmployeeHome profile={data} onNavigate={navigate} />,
    payslip: <EmployeePayslip profile={data} />,
    cash: <EmployeeCashAdvance profile={data} />,
    leave: <EmployeeLeave profile={data} />,
    profile: (
      <div className="space-y-4">
        <Identity profile={data} photo={photo.data} />
        <EmployeeProfile profile={data} onSignOut={signOut} notifications />
      </div>
    ),
  }[current.id]
  const today = new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })

  return (
    <div className="min-h-screen bg-slate-100 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      <header className="sticky top-0 z-30 bg-brand-800 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          {current.id === 'home' ? (
            <>
              <button type="button" onClick={() => navigate('profile')} aria-label="My profile" className="shrink-0 rounded-full">
                <Avatar name={data.name} photo={photo.data} className="size-11 text-base" />
              </button>
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-lg font-semibold leading-tight">Hi, {firstName(data.name)}</h1>
                <p className="truncate text-sm text-brand-100">{today}</p>
              </div>
            </>
          ) : <h1 className="min-w-0 flex-1 truncate py-2 text-xl font-semibold leading-7">{current.title}</h1>}
          <CameraButton />
          <PhoneMenu />
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 pt-4">{page}</main>

      {/* Bottom tab bar, the same as in the Store Manager app; it clears the phone's home indicator. */}
      <nav className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]" aria-label="Employee app">
        <div className="mx-auto grid max-w-xl grid-cols-5 gap-1 rounded-3xl bg-white/95 p-1.5 shadow-[0_-4px_24px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/70 backdrop-blur">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => navigate(id)}
              aria-current={current.id === id ? 'page' : undefined}
              className={cx(
                'flex flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-medium transition',
                current.id === id ? 'bg-gold-100 text-gold-700' : 'text-slate-500 hover:bg-slate-50',
              )}
            >
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </nav>
      <InstallAppSheet />
    </div>
  )
}

export default function EmployeeApp() {
  // A QR sign-in code in the link (?c=...) is handled first.
  return (
    <QrGate role="employee">{(scan) => (
    <DeviceGate
      roles={['employee']}
      icon={UserRound}
      plain
      title="Triton Employee"
      description="Sign in to see your attendance, payslip, leave and cash advances."
      manifest="/employee.webmanifest"
      appTitle="Triton Employee"
      submitLabel="Sign in"
      footnote="Your account is created by the Super Admin. Forgot your password? Ask the Super Admin to reset it."
      wrongAccountLabel="Sign out and use an employee account"
      belowSignIn={<ScanQrButton onCode={scan} />}
    >
      {() => <EmployeeShell />}
    </DeviceGate>
    )}</QrGate>
  )
}
