import { CalendarCheck, ChevronRight, CircleDollarSign, FileText, Wallet } from 'lucide-react'
import { Badge } from '../../components/ui'
import { cashAdvanceStatus, employeeApi, formatDate, leaveStatus, leaveTypeLabel, peso, workflowApi } from '../../lib/workflowApi'
import { getAttendanceDayValue } from '../Branch_admin/branchAttendanceRecords'
import { Panel, Stat, useLoad } from './employeeUi'
import AnnouncementsPanel from '../../components/PhoneAnnouncements'
import PhoneFaceAttendance from '../../components/PhoneFaceAttendance'
import { LIVE } from '../../lib/liveUpdates'

const monthRange = () => {
  const now = new Date()
  const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  return { start: `${key}-01`, end: `${key}-${String(last).padStart(2, '0')}` }
}

export default function EmployeeHome({ profile, onNavigate }) {
  const { start, end } = monthRange()
  const loans = useLoad(() => employeeApi.cashAdvances(), [], { live: [LIVE.cashAdvances] })
  const leave = useLoad(() => employeeApi.leaveSummary(), [], { live: [LIVE.leaves] })
  const attendance = useLoad(() => employeeApi.attendance(start, end), [start, end], { live: [LIVE.attendance] })
  const requests = useLoad(async () => {
    const [cashAdvances, leaves] = await Promise.all([workflowApi.listCashAdvances(), workflowApi.listLeaves()])
    return [
      ...(cashAdvances ?? []).filter((request) => request.employee_id === profile.id).map((request) => ({ kind: 'ca', request, at: request.submitted_at })),
      ...(leaves ?? []).filter((request) => request.employee_id === profile.id).map((request) => ({ kind: 'leave', request, at: request.created_at })),
    ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 4)
  }, [profile.id], { live: [LIVE.cashAdvances, LIVE.leaves] })

  const balance = (loans.data ?? []).reduce((sum, loan) => sum + Number(loan.balance), 0)
  const records = attendance.data ?? []
  const presentDays = records.reduce((sum, record) => sum + getAttendanceDayValue(record.status), 0)
  const lateDays = records.filter((record) => record.status === 'present_late').length
  const absentDays = records.filter((record) => record.status === 'absent').length

  return (
    <div className="space-y-4">
      <AnnouncementsPanel />
      <PhoneFaceAttendance />
      <div className="grid grid-cols-2 gap-3">
        <Stat
          tone="dark"
          label="Cash advance balance"
          value={loans.loading ? '…' : peso(balance)}
          hint="still to be deducted"
          onClick={() => onNavigate('cash')}
        />
        <Stat
          tone="amber"
          label="Leave credits"
          value={leave.loading ? '…' : `${Number(leave.data?.available_balance ?? 0)} day${Number(leave.data?.available_balance) === 1 ? '' : 's'}`}
          hint={profile.employment_classification === 'Regular' ? 'available to use' : 'for Regular employees'}
          onClick={() => onNavigate('leave')}
        />
      </div>

      <Panel title="This month’s attendance">
        {attendance.error ? <p className="text-sm text-rose-600">{attendance.error}</p> : (
          <div className="grid grid-cols-3 gap-2 text-center">
            {[['Present', presentDays, 'text-emerald-600'], ['Late', lateDays, 'text-amber-600'], ['Absent', absentDays, 'text-rose-600']].map(([label, value, tone]) => (
              <div key={label} className="rounded-2xl bg-slate-50 py-3">
                <p className={`text-2xl font-semibold ${tone}`}>{attendance.loading ? '…' : value}</p>
                <p className="text-xs text-slate-500">{label}</p>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-3 gap-2">
        {[
          { id: 'payslip', label: 'Payslip', icon: Wallet },
          { id: 'cash', label: 'Cash advance', icon: CircleDollarSign },
          { id: 'leave', label: 'File leave', icon: CalendarCheck },
        ].map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => onNavigate(id)} className="flex flex-col items-center gap-2 rounded-3xl bg-white py-4 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200/70 active:scale-[0.98]">
            <span className="grid size-10 place-items-center rounded-2xl bg-gold-50 text-gold-600"><Icon className="size-5" /></span>
            {label}
          </button>
        ))}
      </div>

      <Panel title="Latest requests">
        {requests.loading ? <p className="text-sm text-slate-500">Loading…</p>
          : requests.error ? <p className="text-sm text-rose-600">{requests.error}</p>
            : !requests.data?.length ? <p className="text-sm text-slate-500">You have no requests yet.</p>
              : (
                <ul className="divide-y divide-slate-100">
                  {requests.data.map(({ kind, request }) => {
                    const status = kind === 'ca' ? cashAdvanceStatus(request) : leaveStatus(request)
                    return (
                      <li key={`${kind}-${request.id}`}>
                        <button type="button" onClick={() => onNavigate(kind === 'ca' ? 'cash' : 'leave')} className="flex w-full items-center gap-3 py-3 text-left">
                          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500">
                            {kind === 'ca' ? <CircleDollarSign className="size-4" /> : <FileText className="size-4" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-slate-900">
                              {kind === 'ca' ? `Cash advance ${peso(request.amount)}` : leaveTypeLabel(request.leave_type)}
                            </span>
                            <span className="block text-xs text-slate-500">
                              {kind === 'ca' ? formatDate(request.advance_date) : `${formatDate(request.start_date)} – ${formatDate(request.end_date)}`}
                            </span>
                          </span>
                          <Badge tone={status.tone}>{status.label}</Badge>
                          <ChevronRight className="size-4 text-slate-300" />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
      </Panel>
    </div>
  )
}
