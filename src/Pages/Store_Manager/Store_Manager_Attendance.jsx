import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Alert, Badge, Card, cx, inputClass } from '../../components/ui'
import { listBranchAttendance } from '../../lib/supabase'
import { getBranchEmployees } from '../Branch_admin/branchEmployees'
import { getAttendanceDayValue, getLocalDateKey } from '../Branch_admin/branchAttendanceRecords'

const STATUS = {
  present: { label: 'Present', tone: 'green', code: 'P' },
  present_late: { label: 'Late', tone: 'amber', code: 'L' },
  half_day: { label: 'Half day', tone: 'green', code: 'HD' },
  absent: { label: 'Absent', tone: 'red', code: 'A' },
  day_off: { label: 'Day off', tone: 'slate', code: 'OFF' },
  not_marked: { label: 'Not marked', tone: 'slate', code: '' },
}
const statusOf = (status) => STATUS[status] ?? { label: status?.replaceAll('_', ' ') ?? 'Not marked', tone: 'violet', code: 'LV' }
const cellTone = {
  green: 'bg-emerald-100 text-emerald-800', amber: 'bg-amber-100 text-amber-800', red: 'bg-rose-100 text-rose-800',
  violet: 'bg-violet-100 text-violet-800', slate: 'bg-slate-100 text-slate-500',
}

const shiftMonth = (monthKey, delta) => {
  const [year, month] = monthKey.split('-').map(Number)
  const date = new Date(year, month - 1 + delta, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export default function StoreManagerAttendance({ branchAdmin }) {
  const sessionToken = branchAdmin?.session_token
  const today = getLocalDateKey(new Date())
  const [monthKey, setMonthKey] = useState(today.slice(0, 7))
  const [selectedDate, setSelectedDate] = useState(today)
  const [employees, setEmployees] = useState([])
  const [result, setResult] = useState({ key: '', records: [], error: '' })

  const [year, month] = monthKey.split('-').map(Number)
  const lastDay = new Date(year, month, 0).getDate()
  const startDate = `${monthKey}-01`
  const endDate = `${monthKey}-${String(lastDay).padStart(2, '0')}`
  const loading = result.key !== monthKey

  useEffect(() => {
    let active = true
    getBranchEmployees(sessionToken).then(({ employees: list }) => active && setEmployees(list))
    return () => { active = false }
  }, [sessionToken])

  useEffect(() => {
    let active = true
    listBranchAttendance(sessionToken, startDate, endDate).then(({ data, error }) => {
      if (active) setResult({ key: monthKey, records: data ?? [], error: error?.message ?? '' })
    })
    return () => { active = false }
  }, [sessionToken, monthKey, startDate, endDate])

  const byEmployee = useMemo(() => {
    const map = new Map()
    for (const record of result.records) {
      if (!map.has(record.employee_code)) map.set(record.employee_code, new Map())
      map.get(record.employee_code).set(record.attendance_date, record)
    }
    return map
  }, [result.records])

  const days = Array.from({ length: lastDay }, (_, index) => `${monthKey}-${String(index + 1).padStart(2, '0')}`)
  const dateInMonth = selectedDate.startsWith(monthKey) ? selectedDate : (monthKey === today.slice(0, 7) ? today : endDate)

  const changeMonth = (delta) => {
    const next = shiftMonth(monthKey, delta)
    if (next > today.slice(0, 7)) return
    setMonthKey(next)
    setSelectedDate(next === today.slice(0, 7) ? today : `${next}-01`)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => changeMonth(-1)} className="rounded-xl p-2 ring-1 ring-slate-200 hover:bg-slate-50" aria-label="Previous month"><ChevronLeft className="size-4" /></button>
        <input
          type="date"
          value={dateInMonth}
          max={today}
          onChange={(event) => {
            if (!event.target.value) return
            setSelectedDate(event.target.value)
            setMonthKey(event.target.value.slice(0, 7))
          }}
          className={cx(inputClass, 'w-auto')}
          aria-label="Day"
        />
        <button type="button" onClick={() => changeMonth(1)} disabled={monthKey >= today.slice(0, 7)} className="rounded-xl p-2 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-40" aria-label="Next month"><ChevronRight className="size-4" /></button>
        {loading && <span className="text-xs text-slate-500">Loading…</span>}
      </div>
      <Alert>{result.error}</Alert>

      <Card className="overflow-hidden">
        <p className="border-b border-slate-100 px-4 py-3 font-semibold text-slate-900 sm:px-5">
          {new Intl.DateTimeFormat('en-PH', { dateStyle: 'full' }).format(new Date(`${dateInMonth}T00:00:00`))}
        </p>
        <ul className="divide-y divide-slate-100">
          {employees.map((employee) => {
            const record = byEmployee.get(employee.id)?.get(dateInMonth)
            const status = statusOf(record?.status ?? 'not_marked')
            return (
              <li key={employee.id} className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">{employee.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {employee.position}{record?.shift ? ` · ${record.shift}` : ''}{record?.status === 'present_late' ? ` · ${record.late_minutes} min late` : ''}
                  </p>
                </div>
                <Badge tone={status.tone} className="shrink-0 capitalize">{status.label}</Badge>
              </li>
            )
          })}
        </ul>
      </Card>

      <Card className="overflow-hidden">
        <p className="border-b border-slate-100 px-4 py-3 font-semibold text-slate-900 sm:px-5">
          {new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' }).format(new Date(`${startDate}T00:00:00`))} · monthly record
        </p>
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500">
                <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2 text-left font-semibold">Employee</th>
                <th className="px-2 py-2 font-semibold">Days</th>
                <th className="px-2 py-2 font-semibold">Late</th>
                <th className="px-2 py-2 font-semibold">Absent</th>
                {days.map((day) => <th key={day} className="px-1 py-2 font-medium">{Number(day.slice(8))}</th>)}
              </tr>
            </thead>
            <tbody>
              {employees.map((employee) => {
                const records = byEmployee.get(employee.id) ?? new Map()
                const list = [...records.values()]
                const present = list.reduce((sum, record) => sum + getAttendanceDayValue(record.status), 0)
                return (
                  <tr key={employee.id} className="border-t border-slate-100">
                    <td className="sticky left-0 z-10 whitespace-nowrap bg-white px-3 py-1.5 font-medium text-slate-900">{employee.name}</td>
                    <td className="px-2 text-center font-semibold">{present}</td>
                    <td className="px-2 text-center">{list.filter((record) => record.status === 'present_late').length}</td>
                    <td className="px-2 text-center">{list.filter((record) => record.status === 'absent').length}</td>
                    {days.map((day) => {
                      const record = records.get(day)
                      const status = record ? statusOf(record.status) : null
                      return (
                        <td key={day} className="px-0.5 py-1 text-center">
                          <button
                            type="button"
                            onClick={() => setSelectedDate(day)}
                            title={`${day}: ${status?.label ?? 'No record'}`}
                            className={cx(
                              'grid h-6 min-w-6 place-items-center rounded px-0.5 text-[10px] font-semibold',
                              status ? cellTone[status.tone] : 'text-slate-300',
                              day === dateInMonth && 'ring-2 ring-slate-900',
                            )}
                          >
                            {status?.code || '·'}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
