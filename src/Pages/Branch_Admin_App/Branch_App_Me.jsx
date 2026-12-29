import { CalendarCheck, CircleDollarSign, Home, IdCard, UserRound, Wallet } from 'lucide-react'
import { Alert, cx } from '../../components/ui'
import useSessionStorageState from '../../lib/useSessionStorageState'
import EmployeeHome from '../Employee_Account/Employee_Home'
import EmployeePayslip from '../Employee_Account/Employee_Payslip'
import EmployeeCashAdvance from '../Employee_Account/Employee_Cash_Advance'
import EmployeeLeave from '../Employee_Account/Employee_Leave'
import EmployeeProfile from '../Employee_Account/Employee_Profile'
import { Panel } from '../Employee_Account/employeeUi'

const PAGES = [
  { id: 'home', label: 'Summary', icon: Home },
  { id: 'payslip', label: 'Payslip', icon: Wallet },
  { id: 'cash', label: 'Cash adv.', icon: CircleDollarSign },
  { id: 'leave', label: 'Leave', icon: CalendarCheck },
  { id: 'profile', label: 'Profile', icon: UserRound },
]

// The signed-in admin's own employee record: the same pages as the employee phone app.
export default function BranchAppMe({ employee, requesterRole = 'branch_admin' }) {
  const [page, setPage] = useSessionStorageState('tafi-branch-app-me', 'home', PAGES.map((item) => item.id))

  if (employee.loading) return <p className="text-sm text-slate-500" role="status">Loading your employee record…</p>
  if (employee.error || !employee.data) {
    return (
      <Panel title="My Info is not turned on">
        <div className="space-y-3">
          <Alert tone="amber">{employee.error || 'Your employee record could not be loaded.'}</Alert>
          <p className="flex gap-3 text-sm text-slate-600">
            <IdCard className="mt-0.5 size-5 shrink-0 text-gold-600" />
            <span>
              Here you can see your own payslip, attendance, cash advance and leave. Ask the Super Admin to link your
              account to your employee record (Control Center → People &amp; access → Edit).
            </span>
          </p>
        </div>
      </Panel>
    )
  }

  const data = employee.data
  const go = (id) => {
    setPage(PAGES.some((item) => item.id === id) ? id : 'home')
    window.scrollTo({ top: 0 })
  }

  return (
    <div className="space-y-4">
      <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
        <div className="flex w-max gap-2">
          {PAGES.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => go(id)} aria-current={page === id ? 'page' : undefined}
              className={cx('inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold ring-1 transition',
                page === id ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200')}>
              <Icon className="size-4" aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </div>
      {page === 'home' && <EmployeeHome profile={data} onNavigate={go} />}
      {page === 'payslip' && <EmployeePayslip profile={data} />}
      {page === 'cash' && <EmployeeCashAdvance profile={data} requesterRole={requesterRole} />}
      {page === 'leave' && <EmployeeLeave profile={data} />}
      {page === 'profile' && <EmployeeProfile profile={data} />}
    </div>
  )
}
