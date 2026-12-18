import { useState } from 'react'
import { CalendarCheck, CircleDollarSign, Home, UserRound, Wallet } from 'lucide-react'
import DeviceGate from '../../components/DeviceGate'
import { Alert, BrandMark, Button, cx } from '../../components/ui'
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
import EmployeeQrSignIn, { InstallAppBanner, qrCodeFromUrl, ScanQrButton } from './Employee_QR_Sign_In'

const TABS = [
  { id: 'home', label: 'Home', icon: Home, title: 'Home' },
  { id: 'payslip', label: 'Payslip', icon: Wallet, title: 'My payslip' },
  { id: 'cash', label: 'Cash adv.', icon: CircleDollarSign, title: 'Cash advance' },
  { id: 'leave', label: 'Leave', icon: CalendarCheck, title: 'Leave' },
  { id: 'profile', label: 'Profile', icon: UserRound, title: 'My profile' },
]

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
  const initials = data.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  const page = {
    home: <EmployeeHome profile={data} onNavigate={navigate} />,
    payslip: <EmployeePayslip profile={data} />,
    cash: <EmployeeCashAdvance profile={data} />,
    leave: <EmployeeLeave profile={data} />,
    profile: <EmployeeProfile profile={data} onSignOut={signOut} notifications />,
  }[current.id]

  return (
    <div className="min-h-screen bg-slate-100 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      <header className="bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-5 pb-8 pt-[max(1.25rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <BrandMark size="sm" />
          <div className="flex min-w-0 items-center gap-2">
            <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-brand-50/90">{data.branch_name}</span>
            <PhoneMenu />
          </div>
        </div>
        <div className="mx-auto mt-6 flex max-w-xl items-center gap-4">
          <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-3xl bg-gold-400 text-xl font-bold text-brand-950 ring-4 ring-white/10">
            {photo.data ? <img src={photo.data} alt="" className="size-full object-cover" /> : initials}
          </span>
          <div className="min-w-0">
            <p className="text-xs text-brand-100/75">{current.id === 'home' ? 'Welcome back,' : current.title}</p>
            <p className="truncate text-xl font-semibold">{data.name}</p>
            <p className="truncate text-xs text-brand-100/75">{data.position} · {data.employee_code}</p>
          </div>
        </div>
      </header>

      {/* Bottom tab bar, within thumb reach; it clears the phone's home indicator. */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        aria-label="Employee app"
      >
        <div className="mx-auto grid max-w-xl grid-cols-5 gap-1 rounded-3xl bg-white/95 p-1.5 shadow-[0_-4px_24px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/70 backdrop-blur">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => navigate(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={cx(
                'flex flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-medium transition',
                tab === id ? 'bg-gold-100 text-gold-700' : 'text-slate-500 hover:bg-slate-50',
              )}
            >
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </nav>

      <main className="mx-auto -mt-4 max-w-xl px-4">{page}</main>
    </div>
  )
}

export default function EmployeeApp() {
  // A one-time QR sign-in code in the link (?c=...) is handled first.
  const [qrCode, setQrCode] = useState(qrCodeFromUrl)
  if (qrCode) return <EmployeeQrSignIn code={qrCode} onDone={() => setQrCode(null)} />

  return (
    <>
    <InstallAppBanner />
    <DeviceGate
      roles={['employee']}
      icon={UserRound}
      title="Employee app"
      description="See your profile, create your payslip, and request cash advances and leave."
      manifest="/employee.webmanifest"
      appTitle="Triton Employee"
      submitLabel="Sign in"
      footnote="Your account is created by the Super Admin. Forgot your password? Ask the Super Admin to reset it."
      wrongAccountLabel="Sign out and use an employee account"
      belowSignIn={<ScanQrButton onCode={setQrCode} />}
    >
      {() => <EmployeeShell />}
    </DeviceGate>
    </>
  )
}
