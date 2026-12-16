import { UserRound } from 'lucide-react'
import { Alert } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { employeeApi } from '../../lib/workflowApi'
import EmployeeHome from '../Employee_Account/Employee_Home'
import EmployeePayslip from '../Employee_Account/Employee_Payslip'
import EmployeeCashAdvance from '../Employee_Account/Employee_Cash_Advance'
import EmployeeLeave from '../Employee_Account/Employee_Leave'
import EmployeeProfile from '../Employee_Account/Employee_Profile'
import { useLoad } from '../Employee_Account/employeeUi'

// Employee app pages -> Store Manager dashboard tab names
const TAB_FOR = { home: 'My Summary', payslip: 'My Payslip', cash: 'My Cash Advance', leave: 'My Leave', profile: 'My Profile' }

// The Store Manager's own employee record: the same pages as the employee phone app.
function MyInfo({ page, onNavigate }) {
  const { signOut } = useAuth()
  const profile = useLoad(() => employeeApi.profile(), [])
  const photo = useLoad(() => employeeApi.photo(), [])

  if (profile.loading) return <p className="text-sm text-slate-500" role="status">Loading your employee record…</p>
  if (profile.error || !profile.data) {
    return (
      <div className="max-w-xl space-y-3">
        <Alert tone="amber">{profile.error || 'Your employee record could not be loaded.'}</Alert>
        <p className="text-sm text-slate-600">
          My Info shows your own profile, payslip, cash advance and leave. The Super Admin links your account to your
          employee record in Control Center → People &amp; access → Edit.
        </p>
      </div>
    )
  }

  const data = profile.data
  const initials = data.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  const go = (id) => onNavigate?.(TAB_FOR[id] ?? 'My Summary')

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <section className="flex items-center gap-4 rounded-3xl bg-slate-950 p-5 text-white">
        <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-3xl bg-amber-400 text-xl font-bold text-slate-950 ring-4 ring-white/10">
          {photo.data ? <img src={photo.data} alt="" className="size-full object-cover" /> : initials || <UserRound className="size-6" />}
        </span>
        <div className="min-w-0">
          <p className="truncate text-xl font-semibold">{data.name}</p>
          <p className="truncate text-sm text-slate-300">{data.position} · {data.employee_code}</p>
          <p className="truncate text-xs text-slate-400">{data.branch_name}</p>
        </div>
      </section>
      {page === 'home' && <EmployeeHome profile={data} onNavigate={go} />}
      {page === 'payslip' && <EmployeePayslip profile={data} />}
      {page === 'cash' && <EmployeeCashAdvance profile={data} />}
      {page === 'leave' && <EmployeeLeave profile={data} />}
      {page === 'profile' && <EmployeeProfile profile={data} onSignOut={signOut} />}
    </div>
  )
}

export const MySummary = (props) => <MyInfo page="home" {...props} />
export const MyPayslip = (props) => <MyInfo page="payslip" {...props} />
export const MyCashAdvance = (props) => <MyInfo page="cash" {...props} />
export const MyLeave = (props) => <MyInfo page="leave" {...props} />
export const MyProfile = (props) => <MyInfo page="profile" {...props} />
