import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useConfirm } from '../../lib/ConfirmationContext'
import { Pencil, Trash2 } from 'lucide-react'
import {
  deleteBranchFaceOvertime,
  deleteBranchOvertimeHours,
  listBranchFaceOvertime,
  listBranchOvertimeHours,
  saveBranchOvertimeHours
} from '../../lib/supabase'
import { getBranchEmployees } from './branchEmployees'
import { getLocalDateKey } from './branchAttendanceRecords'
import { getPayrollPeriodDates, getPayrollPeriodsForFrequency } from '../../lib/payrollPeriods'
import { useBranchPayrollFrequency } from '../../lib/useBranchPayrollFrequency'
import { mergeOvertimeHours, overtimeHoursText, useFaceOvertime } from '../../lib/faceOvertime'
import { LIVE, useLiveRefresh } from '../../lib/liveUpdates'
import { FaceOvertimeTable } from '../../components/FaceOvertime'

const today = new Date()
const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`

const formatCurrency = (amount) => Number(amount).toLocaleString('en-PH', {
  style: 'currency',
  currency: 'PHP',
  minimumFractionDigits: 2
})

const formatDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric'
})

const formatWeekdayDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  weekday: 'long'
})


const getOvertimeKey = (employeeCode, date) => `${employeeCode}:${date}`
const toHoursMap = (entries) => Object.fromEntries(entries.map((entry) => [
  getOvertimeKey(entry.employee_code, entry.overtime_date), String(entry.hours)
]))

export default function BranchOtherAdditionPay({ branchName = 'Bansasi Branch', branchAdmin }) {
  const confirm = useConfirm()
  const [employees, setEmployees] = useState([])
  const [savedOvertimeHours, setSavedOvertimeHours] = useState([])
  const [overtimeHours, setOvertimeHours] = useState({})
  const [employeeCode, setEmployeeCode] = useState('')
  const [weekIndex, setWeekIndex] = useState(0)
  const [selectedMonth, setSelectedMonth] = useState(currentMonth)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [editingOvertimeKey, setEditingOvertimeKey] = useState('')
  const overtimeFormRef = useRef(null)
  const sessionToken = branchAdmin?.session_token
  const { frequency: payrollFrequency } = useBranchPayrollFrequency(sessionToken)
  const payrollWeeks = useMemo(
    () => getPayrollPeriodsForFrequency(selectedMonth, payrollFrequency),
    [selectedMonth, payrollFrequency]
  )

  const fetchData = useCallback(async (monthKey) => {
    if (!sessionToken) return { employees: [], overtimeHours: [], error: null }
    const [year, month] = monthKey.split('-').map(Number)
    const periodStart = getLocalDateKey(new Date(year, month - 1, 1))
    const periodEnd = getLocalDateKey(new Date(year, month, 0))
    const [
      { employees: loadedEmployees, error: employeeError },
      { data: loadedOvertimeHours, error: overtimeError }
    ] = await Promise.all([
      getBranchEmployees(sessionToken),
      listBranchOvertimeHours(sessionToken, periodStart, periodEnd)
    ])
    return {
      employees: loadedEmployees,
      overtimeHours: loadedOvertimeHours ?? [],
      error: employeeError ?? overtimeError
    }
  }, [sessionToken])

  useEffect(() => {
    let isCurrent = true

    const loadData = async () => {
      if (!sessionToken) {
        setError('Your login session is missing. Sign out and sign in again after applying the Supabase SQL.')
        setStatus('error')
        return
      }
      const result = await fetchData(selectedMonth)
      if (!isCurrent) return
      if (result.error) {
        setError(result.error.message)
        setStatus('error')
        return
      }
      setEmployees(result.employees)
      setSavedOvertimeHours(result.overtimeHours)
      setEmployeeCode((current) => current || result.employees[0]?.id || '')
      setOvertimeHours(Object.fromEntries(result.overtimeHours.map((entry) => [
        getOvertimeKey(entry.employee_code, entry.overtime_date),
        String(entry.hours)
      ])))
      setError('')
      setStatus('ready')
    }

    loadData()
    return () => {
      isCurrent = false
    }
  }, [sessionToken, selectedMonth, fetchData])

  // Overtime from the face attendance: listed below, and its hours show up in the form by themselves.
  const [year, month] = selectedMonth.split('-').map(Number)
  const faceOvertime = useFaceOvertime(
    () => listBranchFaceOvertime(sessionToken, `${selectedMonth}-01`, getLocalDateKey(new Date(year, month, 0))),
    sessionToken ? `${sessionToken}:${selectedMonth}` : ''
  )
  const [deletingOvertimeId, setDeletingOvertimeId] = useState(null)
  const refreshHours = async () => {
    const result = await fetchData(selectedMonth)
    if (result.error) return
    setOvertimeHours((current) => mergeOvertimeHours(current, toHoursMap(savedOvertimeHours), toHoursMap(result.overtimeHours)))
    setSavedOvertimeHours(result.overtimeHours)
  }
  useLiveRefresh(status === 'ready' && !isSaving ? [LIVE.overtime] : [], refreshHours)

  const deleteFaceOvertime = async (row) => {
    const hours = row.time_out_at ? overtimeHoursText(row.hours) : ''
    if (!await confirm({
      title: 'Delete this overtime?',
      message: hours
        ? `Delete ${row.employee_name}'s overtime on ${formatWeekdayDate(row.overtime_date)}? Its ${hours} will be taken off that day's overtime. This cannot be undone.`
        : `Delete ${row.employee_name}'s overtime time in on ${formatWeekdayDate(row.overtime_date)}? This cannot be undone.`,
      confirmLabel: 'Delete'
    })) return
    setError('')
    setMessage('')
    setDeletingOvertimeId(row.overtime_id)
    const { error: deleteError } = await deleteBranchFaceOvertime(sessionToken, row.overtime_id)
    if (deleteError) setError(deleteError.message)
    else {
      setMessage(`${row.employee_name}'s overtime was deleted.`)
      await refreshHours()
      faceOvertime.reload()
    }
    setDeletingOvertimeId(null)
  }

  const selectedWeek = payrollWeeks[weekIndex] ?? payrollWeeks[0]
  const monthLabel = new Date(`${selectedMonth}-01T12:00:00`).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric'
  })
  const selectedEmployee = employees.find((employee) => employee.id === employeeCode)
  const selectedWeekOvertime = getPayrollPeriodDates(selectedWeek).map((day) => ({
    ...day,
    hours: overtimeHours[getOvertimeKey(employeeCode, day.date)] ?? ''
  }))
  const totalOvertimeHours = selectedWeekOvertime.reduce((total, day) => total + (Number(day.hours) || 0), 0)
  const overtimePay = selectedEmployee
    ? Math.round((Number(selectedEmployee.dailyRate) / 8 * totalOvertimeHours) * 100) / 100
    : 0
  const overtimeHistoryGroups = savedOvertimeHours.reduce((groups, entry) => {
    const week = payrollWeeks.find((payrollWeek) =>
      entry.overtime_date >= payrollWeek.startDate && entry.overtime_date <= payrollWeek.endDate
    )
    if (!week) return groups

    const key = `${entry.employee_code}:${week.startDate}`
    let group = groups.find((item) => item.key === key)
    if (!group) {
      group = {
        key,
        employeeName: entry.employee_name,
        employeeCode: entry.employee_code,
        week,
        entries: []
      }
      groups.push(group)
    }
    group.entries.push(entry)
    return groups
  }, []).map((group) => ({
    ...group,
    entries: group.entries.sort((first, second) => first.overtime_date.localeCompare(second.overtime_date)),
    totalHours: group.entries.reduce((total, entry) => total + Number(entry.hours), 0)
  })).sort((first, second) =>
    second.week.startDate.localeCompare(first.week.startDate)
      || first.employeeName.localeCompare(second.employeeName)
  )

  const startEditingOvertime = (group) => {
    setEmployeeCode(group.employeeCode)
    setSelectedMonth(group.week.startDate.slice(0, 7))
    setWeekIndex(group.week.index)
    setOvertimeHours((current) => ({
      ...current,
      ...Object.fromEntries(group.entries.map((entry) => [
        getOvertimeKey(group.employeeCode, entry.overtime_date),
        String(entry.hours)
      ]))
    }))
    setEditingOvertimeKey(group.key)
    setError('')
    setMessage(`Editing overtime hours for ${group.employeeName}.`)
    overtimeFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const saveOvertime = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!sessionToken || !employeeCode || !selectedWeek || selectedWeekOvertime.length === 0) {
      setError('Choose an employee and payroll period before entering overtime hours.')
      return
    }

    const dailyHours = selectedWeekOvertime.map((day) => ({
      date: day.date,
      hours: day.hours.trim() === '' ? 0 : Number(day.hours)
    }))
    if (dailyHours.some((day) => !Number.isFinite(day.hours) || day.hours < 0 || day.hours > 24)) {
      setError('Enter a valid number of overtime hours between 0 and 24 for each day.')
      return
    }

    setIsSaving(true)
    const { error: saveError } = await saveBranchOvertimeHours(sessionToken, {
      employeeCode,
      periodStart: selectedWeek.startDate,
      periodEnd: selectedWeek.endDate,
      dailyHours
    })
    if (saveError) {
      setError(saveError.message)
      setIsSaving(false)
      return
    }

    const result = await fetchData(selectedMonth)
    if (result.error) {
      setError(`Overtime hours saved, but the list could not refresh: ${result.error.message}`)
      setStatus('error')
    } else {
      setEmployees(result.employees)
      setSavedOvertimeHours(result.overtimeHours)
      setOvertimeHours(Object.fromEntries(result.overtimeHours.map((entry) => [
        getOvertimeKey(entry.employee_code, entry.overtime_date),
        String(entry.hours)
      ])))
      setStatus('ready')
      setEditingOvertimeKey('')
      setMessage(`${editingOvertimeKey ? 'Updated' : 'Saved'} ${totalOvertimeHours} overtime hours. ${formatCurrency(overtimePay)} will be included in the selected period’s payroll.`)
    }
    setIsSaving(false)
  }

  const deleteOvertime = async (group) => {
    if (!sessionToken || isSaving) return
    const periodLabel = `${formatWeekdayDate(group.week.startDate)} to ${formatWeekdayDate(group.week.endDate)}`
    if (!await confirm({
      title: 'Delete these overtime hours?',
      message: `Delete all ${group.totalHours.toFixed(2)} overtime hours for ${group.employeeName} during ${periodLabel}? This will update the selected period’s payroll and cannot be undone.`,
      confirmLabel: 'Delete'
    })) return

    setError('')
    setMessage('')
    setIsSaving(true)
    const { error: deleteError } = await deleteBranchOvertimeHours(sessionToken, {
      employeeCode: group.employeeCode,
      periodStart: group.week.startDate,
      periodEnd: group.week.endDate
    })
    if (deleteError) {
      setError(deleteError.message)
      setIsSaving(false)
      return
    }

    const result = await fetchData(selectedMonth)
    if (result.error) {
      setSavedOvertimeHours((current) => current.filter((entry) => !(
        entry.employee_code === group.employeeCode
        && entry.overtime_date >= group.week.startDate
        && entry.overtime_date <= group.week.endDate
      )))
      setOvertimeHours((current) => {
        const next = { ...current }
        group.entries.forEach((entry) => {
          delete next[getOvertimeKey(group.employeeCode, entry.overtime_date)]
        })
        return next
      })
      setEditingOvertimeKey((current) => current === group.key ? '' : current)
      setError(`Overtime hours deleted, but the history could not refresh: ${result.error.message}`)
      setStatus('error')
      setIsSaving(false)
      return
    }

    setEmployees(result.employees)
    setSavedOvertimeHours(result.overtimeHours)
    setOvertimeHours(Object.fromEntries(result.overtimeHours.map((entry) => [
      getOvertimeKey(entry.employee_code, entry.overtime_date),
      String(entry.hours)
    ])))
    setEditingOvertimeKey((current) => current === group.key ? '' : current)
    setStatus('ready')
    setMessage(`Overtime hours for ${group.employeeName} during ${periodLabel} were deleted.`)
    setIsSaving(false)
  }

  return (
    <section className="branch-other-deduction-page">
      <header className="branch-other-deduction-header">
        <div>
          <p className="employee-info-eyebrow">{branchName}</p>
          <h3>Branch Other Addition</h3>
          <p className="employee-info-description">
            Enter daily overtime hours for employees and review their overtime history.
          </p>
        </div>
      </header>

      {status === 'loading' && <p className="other-deduction-message" role="status">Loading employees and overtime hours…</p>}
      {!sessionToken && <p className="other-deduction-message error" role="alert">Your login session is missing. Sign out and sign in again after applying the Supabase SQL.</p>}
      {error && <p className="other-deduction-message error" role="alert">{error}</p>}
      {message && <p className="other-deduction-message" role="status">{message}</p>}

      <section className="other-deduction-panel">
        <h4>Enter daily overtime hours</h4>
        <p className="other-deduction-help">
          Enter the hours worked on each day. Overtime pay is calculated automatically as daily rate ÷ 8 × total overtime hours.
        </p>
        <form ref={overtimeFormRef} className="other-deduction-form fm-theme fm-card" onSubmit={saveOvertime}>
          <label>
            <span>Employee</span>
            <select
              value={employeeCode}
              onChange={(event) => {
                setEmployeeCode(event.target.value)
                setEditingOvertimeKey('')
              }}
              required
              disabled={status !== 'ready' || employees.length === 0}
            >
              {employees.length === 0 && <option value="">No employees available</option>}
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>{employee.name} · {employee.id}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Payroll period</span>
            <select
              value={weekIndex}
              onChange={(event) => {
                setWeekIndex(Number(event.target.value))
                setEditingOvertimeKey('')
              }}
            >
              {payrollWeeks.map((week) => (
                <option key={week.startDate} value={week.index}>
                  {week.label} · {formatDate(week.startDate)}–{formatDate(week.endDate)}
                </option>
              ))}
            </select>
          </label>
          <div className="overtime-hours-entry">
              {selectedWeekOvertime.map((day) => (
                <label key={day.date} className="overtime-hours-day">
                  <span>{day.label} · {formatDate(day.date)}</span>
                  <input
                    type="number"
                    min="0"
                    max="24"
                    step="0.25"
                    value={day.hours}
                    onChange={(event) => setOvertimeHours((current) => ({
                      ...current,
                      [getOvertimeKey(employeeCode, day.date)]: event.target.value
                    }))}
                    disabled={status !== 'ready'}
                    placeholder="Hours"
                  />
                </label>
              ))}
              <div className="overtime-hours-total">
                <span>Total hours</span><strong>{totalOvertimeHours.toFixed(2)}</strong>
                <span>Calculated overtime pay</span><strong>{formatCurrency(overtimePay)}</strong>
                {selectedEmployee && <small>Daily rate {formatCurrency(selectedEmployee.dailyRate)} ÷ 8 × {totalOvertimeHours.toFixed(2)} hours</small>}
              </div>
              <button type="submit" disabled={isSaving || status !== 'ready' || employees.length === 0}>
                {isSaving ? 'Saving…' : editingOvertimeKey ? 'Update overtime hours' : 'Save overtime hours'}
              </button>
              {editingOvertimeKey && (
                <button
                  type="button"
                  className="other-deduction-full-payment"
                  onClick={() => {
                    setEditingOvertimeKey('')
                    setMessage('')
                    setError('')
                  }}
                  disabled={isSaving}
                >
                  Cancel edit
                </button>
              )}
          </div>
        </form>
      </section>

      <div className="other-deduction-history-heading other-addition-history-heading">
        <div>
          <h4>Overtime Pay history</h4>
          <p>Showing entries for {monthLabel}.</p>
        </div>
        <label className="cash-advance-month-control">
          <span>Payroll month</span>
          <input
            type="month"
            value={selectedMonth}
            required
            disabled={isSaving}
            onChange={(event) => {
              if (!event.target.value) return
              setSelectedMonth(event.target.value)
              setWeekIndex(0)
              setEditingOvertimeKey('')
              setMessage('')
              setError('')
              setStatus('loading')
            }}
          />
        </label>
      </div>

      <div className="other-deduction-table-wrap" role="region" aria-label="Overtime hours history" tabIndex="0">
          <table className="other-deduction-table">
            <thead>
              <tr><th>Employee</th><th>Payroll period</th><th>Daily overtime hours</th><th>Total hours</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {overtimeHistoryGroups.map((group) => (
                <tr key={group.key}>
                  <td><strong>{group.employeeName}</strong><span>{group.employeeCode}</span></td>
                  <td>{formatWeekdayDate(group.week.startDate)} to {formatWeekdayDate(group.week.endDate)}</td>
                  <td className="overtime-history-days">
                    {group.entries.map((entry) => (
                      <span key={entry.id}>
                        {formatWeekdayDate(entry.overtime_date)}: {Number(entry.hours).toFixed(2)} hours
                      </span>
                    ))}
                  </td>
                  <td>{group.totalHours.toFixed(2)} hours</td>
                  <td>
                    <div className="overtime-history-row-actions">
                      <button
                        type="button"
                        className="overtime-history-edit-button"
                        onClick={() => startEditingOvertime(group)}
                        disabled={isSaving || status !== 'ready'}
                        aria-label={`Edit overtime hours for ${group.employeeName}`}
                        title="Edit overtime hours"
                      >
                        <Pencil size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="overtime-history-delete-button"
                        onClick={() => deleteOvertime(group)}
                        disabled={isSaving || status !== 'ready'}
                        aria-label={`Delete overtime hours for ${group.employeeName} during ${formatWeekdayDate(group.week.startDate)} to ${formatWeekdayDate(group.week.endDate)}`}
                        title="Delete overtime hours"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {status === 'ready' && overtimeHistoryGroups.length === 0 && (
                <tr><td className="employee-empty-state" colSpan="5">No overtime hours have been entered for this month.</td></tr>
              )}
            </tbody>
          </table>
      </div>

      <FaceOvertimeTable rows={faceOvertime.rows} error={faceOvertime.error} onDelete={deleteFaceOvertime} busyId={deletingOvertimeId} />
    </section>
  )
}
