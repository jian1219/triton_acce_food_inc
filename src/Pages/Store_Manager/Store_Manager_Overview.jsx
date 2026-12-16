import { useEffect, useState } from 'react'
import BranchPulse from '../../components/BranchPulse'
import { Badge, Card, cx } from '../../components/ui'
import { getBranchEmployees } from '../Branch_admin/branchEmployees'

const toneOf = (label) => {
  const value = String(label).toLowerCase()
  if (value === 'present' || value.includes('half')) return 'green'
  if (value.includes('late')) return 'amber'
  if (value === 'absent') return 'red'
  if (value === 'not marked') return 'slate'
  return 'violet'
}

export default function StoreManagerOverview({ branchAdmin, onNavigate }) {
  const sessionToken = branchAdmin?.session_token
  const [employees, setEmployees] = useState({ list: [], loading: true, error: '' })

  useEffect(() => {
    let active = true
    getBranchEmployees(sessionToken).then(({ employees: list, error }) => {
      if (active) setEmployees({ list, loading: false, error: error?.message ?? '' })
    })
    return () => { active = false }
  }, [sessionToken])

  return (
    <div className="space-y-6">
      <BranchPulse
        role="store_manager"
        branchId={branchAdmin?.branch_id}
        title="Your branch today"
        onOpenRequests={() => onNavigate?.('Requests')}
      />

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 sm:px-5">
          <p className="font-semibold text-slate-900">Today’s attendance</p>
          <button type="button" onClick={() => onNavigate?.('Attendance')} className="text-xs font-semibold text-amber-700 hover:underline">
            Full attendance →
          </button>
        </div>
        {employees.error && <p className="px-5 py-4 text-sm text-rose-600">{employees.error}</p>}
        {employees.loading ? (
          <p className="px-5 py-6 text-sm text-slate-500">Loading employees…</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {employees.list.map((employee) => (
              <li key={employee.id} className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">{employee.name}</p>
                  <p className="truncate text-xs text-slate-500">{employee.position} · {employee.id}</p>
                </div>
                <Badge tone={toneOf(employee.todayStatus)} className={cx('shrink-0')}>{employee.todayStatus}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
