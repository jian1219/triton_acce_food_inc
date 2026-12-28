import { CalendarCheck, ChevronRight, CircleDollarSign, FileText } from 'lucide-react'
import { Badge } from '../../components/ui'
import { cashAdvanceStatus, employeeApi, formatDate, leaveStatus, leaveTypeLabel, peso, workflowApi } from '../../lib/workflowApi'
import { getAttendanceDayValue } from '../Branch_admin/branchAttendanceRecords'
import { Empty, Panel, useLoad } from './employeeUi'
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
  const credits = Number(leave.data?.available_balance ?? 0)
  const records = attendance.data ?? []
  const presentDays = records.reduce((sum, record) => sum + getAttendanceDayValue(record.status), 0)
  const lateDays = records.filter((record) => record.status === 'present_late').length
  const absentDays = records.filter((record) => record.status === 'absent').length

  // The day-by-day calendar is on the Profile page.
  const showDays = () => {
    onNavigate('profile')
    window.setTimeout(() => document.getElementById('attendance')?.scrollIntoView(), 50)
  }

  return (
    <div className="space-y-4">
      <PhoneFaceAttendance />

      <section className="grid grid-cols-2 gap-3">
        {[
          { id: 'cash', label: 'Cash advance', icon: CircleDollarSign, tone: 'bg-gold-100 text-gold-700', value: loans.loading ? '…' : peso(balance), hint: 'Balance to pay' },
          {
            id: 'leave', label: 'Leave credits', icon: CalendarCheck, tone: 'bg-brand-100 text-brand-700',
            value: leave.loading ? '…' : `${credits} day${credits === 1 ? '' : 's'}`,
            hint: profile.employment_classification === 'Regular' ? 'Available to use' : 'For Regular employees',
          },
        ].map(({ id, label, icon: Icon, tone, value, hint }) => (
          <button key={id} type="button" onClick={() => onNavigate(id)} className="min-w-0 rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200/80 active:bg-slate-50">
            <span className={`grid size-10 place-items-center rounded-xl ${tone}`}><Icon className="size-5" aria-hidden="true" /></span>
            <span className="mt-3 block text-sm text-slate-600">{label}</span>
            <span className="mt-1 block truncate text-xl font-semibold tracking-tight tabular-nums text-slate-900">{value}</span>
            <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>
          </button>
        ))}
      </section>

      <Panel title="Attendance this month" action={<button type="button" onClick={showDays} className="-my-2 py-2 text-sm font-semibold text-brand-700">View days</button>}>
        {attendance.error ? <p className="text-sm text-rose-600">{attendance.error}</p> : (
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[['Present', presentDays, 'bg-emerald-50 text-emerald-700'], ['Late', lateDays, 'bg-amber-50 text-amber-700'], ['Absent', absentDays, 'bg-rose-50 text-rose-700']].map(([label, value, tone]) => (
              <div key={label} className={`flex flex-col-reverse rounded-xl py-3 ${tone}`}>
                <dt className="text-sm">{label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{attendance.loading ? '…' : value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Panel>

      <AnnouncementsPanel preview={1} />

      <Panel title="Latest requests">
        {requests.loading ? <p className="text-sm text-slate-500">Loading…</p>
          : requests.error ? <p className="text-sm text-rose-600">{requests.error}</p>
            : !requests.data?.length ? <Empty icon={FileText}>Your cash advance and leave requests will show here</Empty>
              : (
                <ul className="divide-y divide-slate-100">
                  {requests.data.map(({ kind, request }) => {
                    const status = kind === 'ca' ? cashAdvanceStatus(request) : leaveStatus(request)
                    return (
                      <li key={`${kind}-${request.id}`}>
                        <button type="button" onClick={() => onNavigate(kind === 'ca' ? 'cash' : 'leave')} className="flex w-full items-center gap-3 py-3 text-left">
                          <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${kind === 'ca' ? 'bg-gold-100 text-gold-700' : 'bg-brand-100 text-brand-700'}`}>
                            {kind === 'ca' ? <CircleDollarSign className="size-5" /> : <CalendarCheck className="size-5" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-slate-900">
                              {kind === 'ca' ? `Cash advance ${peso(request.amount)}` : leaveTypeLabel(request.leave_type)}
                            </span>
                            <span className="block text-xs text-slate-500">
                              {kind === 'ca' ? formatDate(request.advance_date) : `${formatDate(request.start_date)} – ${formatDate(request.end_date)}`}
                            </span>
                            <Badge tone={status.tone} className="mt-1">{status.label}</Badge>
                          </span>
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
