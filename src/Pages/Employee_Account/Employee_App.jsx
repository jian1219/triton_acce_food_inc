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
    profile: <EmployeeProfile profile={data} onSignOut={signOut} />,
  }[current.id]

  return (
    <div className="min-h-screen bg-slate-100 pb-28">
      <header className="bg-slate-950 px-5 pb-16 pt-[max(1.25rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <BrandMark size="sm" />
          <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-slate-300">{data.branch_name}</span>
        </div>
        <div className="mx-auto mt-6 flex max-w-xl items-center gap-4">
          <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-3xl bg-amber-400 text-xl font-bold text-slate-950 ring-4 ring-white/10">
            {photo.data ? <img src={photo.data} alt="" className="size-full object-cover" /> : initials}
          </span>
          <div className="min-w-0">
            <p className="text-xs text-slate-400">{current.id === 'home' ? 'Welcome back,' : current.title}</p>
            <p className="truncate text-xl font-semibold">{data.name}</p>
            <p className="truncate text-xs text-slate-400">{data.position} · {data.employee_code}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto -mt-10 max-w-xl px-4">{page}</main>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
        aria-label="Employee app"
      >
        <div className="mx-auto grid max-w-xl grid-cols-5">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => navigate(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={cx('flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium', tab === id ? 'text-amber-600' : 'text-slate-500')}
            >
              <span className={cx('grid h-7 w-12 place-items-center rounded-full transition', tab === id && 'bg-amber-100')}>
                <Icon className="size-5" aria-hidden="true" />
              </span>
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  )
}

export default function EmployeeApp() {
  return (
    <DeviceGate
      roles={['employee']}
      icon={UserRound}
      title="Employee app"
      description="See your profile, create your payslip, and request cash advances and leave."
      manifest="/employee.webmanifest"
      submitLabel="Sign in"
      footnote="Your account is created by the Super Admin. Forgot your password? Ask the Super Admin to reset it."
      wrongAccountLabel="Sign out and use an employee account"
    >
      {() => <EmployeeShell />}
    </DeviceGate>
  )
}
