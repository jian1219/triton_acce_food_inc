import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cx } from '../../components/ui'
import { employeeApi, leaveTypeLabel } from '../../lib/workflowApi'
import { getAttendanceDayValue } from '../Branch_admin/branchAttendanceRecords'
import { LIVE } from '../../lib/liveUpdates'
import { Panel, useLoad } from './employeeUi'

const STATUS = {
  present: { label: 'Present', dot: 'bg-emerald-600', cell: 'bg-emerald-600 text-white' },
  present_late: { label: 'Late', dot: 'bg-amber-400', cell: 'bg-amber-400 text-amber-950' },
  half_day: { label: 'Half day', dot: 'bg-sky-600', cell: 'bg-sky-600 text-white' },
  absent: { label: 'Absent', dot: 'bg-rose-600', cell: 'bg-rose-600 text-white' },
  day_off: { label: 'Day off', dot: 'bg-slate-300', cell: 'bg-slate-200 text-slate-600' },
  not_marked: { label: 'Not marked', dot: 'bg-slate-200', cell: 'bg-white text-slate-500 ring-1 ring-slate-200' },
}
const LEAVE = { label: 'Leave', dot: 'bg-violet-600', cell: 'bg-violet-600 text-white' }
const statusInfo = (status) => STATUS[status] ?? (status ? { ...LEAVE, label: leaveTypeLabel(status) } : null)
const isLeave = (status) => Boolean(status) && !STATUS[status]

const pad = (value) => String(value).padStart(2, '0')
const monthKeyOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`

function monthInfo(monthKey) {
  const [year, month] = monthKey.split('-').map(Number)
  const days = new Date(year, month, 0).getDate()
  return {
    year, month, days,
    firstWeekday: new Date(year, month - 1, 1).getDay(),
    start: `${monthKey}-01`,
    end: `${monthKey}-${pad(days)}`,
    label: new Date(year, month - 1, 1).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' }),
  }
}

// The employee's own attendance by month: summary, calendar and day list.
export default function EmployeeAttendance() {
  const [thisMonth] = useState(() => monthKeyOf(new Date()))
  const [monthKey, setMonthKey] = useState(thisMonth)
  const now = new Date()
  const today = `${monthKeyOf(now)}-${pad(now.getDate())}`
  const info = monthInfo(monthKey)
  const attendance = useLoad(() => employeeApi.attendance(info.start, info.end), [info.start, info.end], { live: [LIVE.attendance] })

  const byDate = useMemo(
    () => Object.fromEntries((attendance.data ?? []).map((record) => [record.attendance_date, record])),
    [attendance.data]
  )
  const records = attendance.data ?? []
  const summary = [
    { label: 'Days worked', value: records.reduce((sum, r) => sum + getAttendanceDayValue(r.status), 0), tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'Late', value: records.filter((r) => r.status === 'present_late').length, tone: 'bg-amber-50 text-amber-700' },
    { label: 'Absent', value: records.filter((r) => r.status === 'absent').length, tone: 'bg-rose-50 text-rose-700' },
    { label: 'Leave', value: records.filter((r) => isLeave(r.status)).length, tone: 'bg-violet-50 text-violet-700' },
  ]
  const lateMinutes = records.reduce((sum, r) => sum + Number(r.late_minutes ?? 0), 0)

  const shiftMonth = (step) => {
    const date = new Date(info.year, info.month - 1 + step, 1)
    setMonthKey(monthKeyOf(date))
  }

  return (
    <Panel
      title="Attendance"
      action={(
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => shiftMonth(-1)} className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Previous month">
            <ChevronLeft className="size-4" />
          </button>
          <span className="min-w-28 text-center text-xs font-semibold text-slate-700">{info.label}</span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            disabled={monthKey >= thisMonth}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
            aria-label="Next month"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}
    >
      {attendance.error ? <p className="text-sm text-rose-600">{attendance.error}</p> : (
        <div className="space-y-4">
          <div className="grid grid-cols-4 gap-2 text-center">
            {summary.map(({ label, value, tone }) => (
              <div key={label} className={cx('rounded-xl py-2.5', tone)}>
                <p className="text-xl font-semibold tabular-nums">{attendance.loading ? '…' : value}</p>
                <p className="text-xs">{label}</p>
              </div>
            ))}
          </div>
          {lateMinutes > 0 && <p className="text-xs text-slate-500">Total late this month: <strong className="text-slate-700">{lateMinutes} min</strong></p>}

          <div>
            <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-medium text-slate-500">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day}>{day}</span>)}
            </div>
            <div className="mt-2 grid grid-cols-7 gap-1.5">
              {Array.from({ length: info.firstWeekday }, (_, index) => <span key={`blank-${index}`} />)}
              {Array.from({ length: info.days }, (_, index) => {
                const date = `${monthKey}-${pad(index + 1)}`
                const status = statusInfo(byDate[date]?.status)
                return (
                  <span
                    key={date}
                    title={status ? `${date}: ${status.label}` : date}
                    className={cx(
                      'grid aspect-square place-items-center rounded-full text-sm font-semibold tabular-nums',
                      status ? status.cell : 'text-slate-400',
                      date === today && 'outline-2 outline-offset-2 outline-gold-500',
                    )}
                  >
                    {index + 1}
                  </span>
                )
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
              {[STATUS.present, STATUS.present_late, STATUS.half_day, STATUS.absent, LEAVE, STATUS.day_off].map((item) => (
                <span key={item.label} className="inline-flex items-center gap-1.5"><span className={cx('size-2 rounded-full', item.dot)} />{item.label}</span>
              ))}
            </div>
          </div>

          {attendance.loading ? <p className="text-sm text-slate-500">Loading…</p> : records.length === 0 ? (
            <p className="text-sm text-slate-500">No attendance recorded for {info.label}.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {[...records].reverse().map((record) => {
                const status = statusInfo(record.status)
                return (
                  <li key={record.attendance_date} className="flex items-center gap-3 py-2.5">
                    <span className={cx('size-2.5 shrink-0 rounded-full', status?.dot ?? 'bg-slate-200')} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900">
                        {new Date(`${record.attendance_date}T00:00:00`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })}
                      </p>
                      {record.shift && <p className="truncate text-xs text-slate-500">{record.shift}</p>}
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-semibold text-slate-700">{status?.label ?? record.status}</p>
                      {Number(record.late_minutes) > 0 && <p className="text-[11px] text-amber-600">{record.late_minutes} min late</p>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </Panel>
  )
}
