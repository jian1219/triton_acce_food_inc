import { useEffect, useMemo, useState } from 'react'
import { getAttendanceDayValue } from './branchAttendanceRecords'
import {
  listBranchAttendance,
  listBranchCashAdvancePayments,
  listBranchEmployeeContributions,
  listBranchHdmfPayments,
  listBranchOtherDeductions,
  listBranchUndertimeDeductions,
  listBranchPayrollAdditions,
  getBranchAdminContributionPeriodRangeEnabled
} from '../../lib/supabase'
import { getBranchEmployees } from './branchEmployees'
import { getLocalDateKey } from './branchAttendanceRecords'
import { downloadPayrollWorkbook } from '../TAFI_Admin/payrollXlsxExport'
import { getPayrollFrequencyLabel, getPayrollPeriodsForFrequency } from '../../lib/payrollPeriods'
import { useBranchPayrollFrequency } from '../../lib/useBranchPayrollFrequency'

const formatCurrency = (amount) => amount.toLocaleString('en-PH', {
  style: 'currency',
  currency: 'PHP',
  minimumFractionDigits: 2
})

const getEmploymentStatusLabel = (classification) => (
  typeof classification === 'string' && classification.trim()
    ? classification.trim()
    : 'Unspecified'
)

export default function BranchPayroll({ branchName = 'Bansasi Branch', branchAdmin }) {
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })
  const [selectedWeekIndex, setSelectedWeekIndex] = useState(0)
  const [selectedPayrollRowKey, setSelectedPayrollRowKey] = useState('')
  const [employees, setEmployees] = useState([])
  const [attendanceRecords, setAttendanceRecords] = useState([])
  const [contributions, setContributions] = useState({})
  const [cashAdvances, setCashAdvances] = useState({})
  const [hdmfPayments, setHdmfPayments] = useState({})
  const [undertimeDeductions, setUndertimeDeductions] = useState({})
  const [otherDeductions, setOtherDeductions] = useState({})
  const [payrollAdditions, setPayrollAdditions] = useState({})
  const [mandatoryContributionsEnabled, setMandatoryContributionsEnabled] = useState(true)
  const [contributionStatus, setContributionStatus] = useState('loading')
  const [contributionError, setContributionError] = useState('')
  const [isDownloadingXlsx, setIsDownloadingXlsx] = useState(false)
  const [xlsxMessage, setXlsxMessage] = useState('')
  const [isXlsxOptionsOpen, setIsXlsxOptionsOpen] = useState(false)
  const [selectedXlsxClassifications, setSelectedXlsxClassifications] = useState([])
  const payrollMonthStart = useMemo(() => {
    const [year, month] = selectedMonth.split('-').map(Number)
    return new Date(year, month - 1, 1)
  }, [selectedMonth])
  const payrollMonthLabel = payrollMonthStart.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric'
  })
  const sessionToken = branchAdmin?.session_token
  const { frequency: payrollFrequency, status: frequencyStatus, error: frequencyError } = useBranchPayrollFrequency(sessionToken)
  const frequencyLabel = getPayrollFrequencyLabel(payrollFrequency)
  const payrollWeeks = useMemo(
    () => getPayrollPeriodsForFrequency(selectedMonth, payrollFrequency),
    [selectedMonth, payrollFrequency]
  )
  const selectedWeek = payrollWeeks[selectedWeekIndex] ?? payrollWeeks[0]
  const selectedStartDate = selectedWeek?.startDate ?? getLocalDateKey(payrollMonthStart)
  const selectedEndDate = selectedWeek?.endDate ?? selectedStartDate

  useEffect(() => {
    let isCurrent = true

    const loadContributions = async () => {
      if (frequencyStatus === 'loading') return
      setContributionStatus('loading')
      setContributionError('')
      setMandatoryContributionsEnabled(true)
      if (!sessionToken) {
        setContributionError('Apply the Supabase contribution SQL, then sign out and sign in again to calculate take-home pay.')
        setContributionStatus('error')
        return
      }

      const [
        { employees: loadedEmployees, error: employeeError },
        { data: contributionData, error: contributionLoadError },
        { data: periodContributionsEnabled, error: periodContributionError },
        { data: loadedAttendance, error: attendanceError },
        { data: loadedCashAdvancePayments, error: cashAdvanceError },
        { data: loadedHdmfPayments, error: hdmfPaymentError },
        { data: loadedUndertimeDeductions, error: undertimeError },
        { data: loadedOtherDeductions, error: otherDeductionsError },
        { data: loadedPayrollAdditions, error: additionsError }
      ] = await Promise.all([
        getBranchEmployees(sessionToken),
        listBranchEmployeeContributions(sessionToken),
        getBranchAdminContributionPeriodRangeEnabled(sessionToken, selectedStartDate, selectedEndDate),
        listBranchAttendance(sessionToken, selectedStartDate, selectedEndDate),
        listBranchCashAdvancePayments(sessionToken, selectedStartDate, selectedEndDate),
        listBranchHdmfPayments(sessionToken, selectedStartDate, selectedEndDate),
        listBranchUndertimeDeductions(sessionToken, selectedStartDate, selectedEndDate),
        listBranchOtherDeductions(sessionToken, selectedStartDate, selectedEndDate),
        listBranchPayrollAdditions(sessionToken, selectedStartDate, selectedEndDate)
      ])
      if (!isCurrent) return

      const error = employeeError ?? contributionLoadError ?? attendanceError ?? cashAdvanceError
        ?? periodContributionError ?? hdmfPaymentError ?? undertimeError ?? otherDeductionsError ?? additionsError
      if (error) {
        setContributionError(error.message)
        setContributionStatus('error')
        return
      }

      if (typeof periodContributionsEnabled !== 'boolean') {
        setContributionError('The contribution period service returned invalid data.')
        setContributionStatus('error')
        return
      }

      setMandatoryContributionsEnabled(periodContributionsEnabled)
      setEmployees(loadedEmployees)
      setAttendanceRecords(loadedAttendance ?? [])
      setCashAdvances(Object.fromEntries(
        (loadedCashAdvancePayments ?? []).reduce((totals, record) => {
          totals.set(
            record.employee_code,
            (totals.get(record.employee_code) ?? 0) + Number(record.amount)
          )
          return totals
        }, new Map())
      ))
      setHdmfPayments(Object.fromEntries(
        (loadedHdmfPayments ?? []).reduce((totals, record) => {
          totals.set(
            record.employee_code,
            (totals.get(record.employee_code) ?? 0) + Number(record.amount)
          )
          return totals
        }, new Map())
      ))
      setUndertimeDeductions(Object.fromEntries(
        (loadedUndertimeDeductions ?? []).reduce((totals, record) => {
          totals.set(
            record.employee_code,
            (totals.get(record.employee_code) ?? 0) + Number(record.amount)
          )
          return totals
        }, new Map())
      ))
      setOtherDeductions(Object.fromEntries(
        (loadedOtherDeductions ?? []).reduce((totals, record) => {
          totals.set(
            record.employee_code,
            (totals.get(record.employee_code) ?? 0) + Number(record.amount)
          )
          return totals
        }, new Map())
      ))
      setPayrollAdditions(Object.fromEntries(
        (loadedPayrollAdditions ?? []).reduce((totals, addition) => {
          const current = totals.get(addition.employee_code) ?? {
            holiday_regular_pay: 0,
            overtime_pay: 0,
            special_nonworking_holiday: 0
          }
          current[addition.addition_type] += Number(addition.amount)
          totals.set(addition.employee_code, current)
          return totals
        }, new Map())
      ))
      setContributions(Object.fromEntries(
        (contributionData ?? []).map((record) => [
          record.employee_code,
          {
            sss: Number(record.sss),
            philhealth: Number(record.philhealth),
            pagibig: Number(record.pagibig)
          }
        ])
      ))
      setContributionError('')
      setContributionStatus('ready')
    }

    loadContributions()
    return () => {
      isCurrent = false
    }
  }, [sessionToken, selectedStartDate, selectedEndDate, frequencyStatus])

  const payrollRows = useMemo(() => employees.map((employee) => {
    const employeeRecords = attendanceRecords.filter((record) =>
      record.employee_code === employee.id
      && record.attendance_date >= selectedStartDate
      && record.attendance_date <= selectedEndDate
    )
    const presentDays = employeeRecords.reduce(
      (total, record) => total + getAttendanceDayValue(record.status),
      0
    )
    const leaveWithPayDays = employeeRecords.filter((record) => record.status === 'vl_with_pay').length
    const paidDays = presentDays + leaveWithPayDays
    const hasAttendance = employeeRecords.some((record) => record.status !== 'not_marked')
    const dailyRate = Number.isFinite(employee.dailyRate) ? employee.dailyRate : null
    const monthlyRate = dailyRate === null ? null : dailyRate * 26
    const basicSalary = hasAttendance && dailyRate !== null
      ? paidDays * dailyRate
      : null
    const contribution = contributions[employee.id]
    const sss = mandatoryContributionsEnabled ? contribution?.sss ?? 0 : 0
    const philhealth = mandatoryContributionsEnabled ? contribution?.philhealth ?? 0 : 0
    const pagibig = mandatoryContributionsEnabled ? contribution?.pagibig ?? 0 : 0
    const cashAdvanceDeduction = cashAdvances[employee.id] ?? 0
    const hdmfLoanDeduction = hdmfPayments[employee.id] ?? 0
    const additions = payrollAdditions[employee.id] ?? {
      holiday_regular_pay: 0,
      overtime_pay: 0,
      special_nonworking_holiday: 0
    }
    const totalAdditions = additions.holiday_regular_pay + additions.overtime_pay
      + additions.special_nonworking_holiday
    const lateMinutes = employeeRecords.reduce(
      (total, record) => total + (record.status === 'present_late' ? Number(record.late_minutes) : 0),
      0
    )
    const lateDeduction = dailyRate === null
      ? 0
      : Math.round((dailyRate / 8 / 60 * lateMinutes) * 100) / 100
    const undertimeDeduction = undertimeDeductions[employee.id] ?? 0
    const otherDeduction = otherDeductions[employee.id] ?? 0
    const totalDeductions = sss + philhealth + pagibig + cashAdvanceDeduction
      + hdmfLoanDeduction + lateDeduction + undertimeDeduction + otherDeduction
    const salaryCredit = basicSalary === null
      ? null
      : basicSalary + totalAdditions

    return {
      ...employee,
      hasAttendance,
      presentDays,
      leaveWithPayDays,
      totalDays: hasAttendance ? paidDays : null,
      dailyRate,
      monthlyRate,
      basicSalary,
      salaryCredit,
      hasContributions: !mandatoryContributionsEnabled || Boolean(contribution),
      mandatoryContributionsEnabled,
      sss,
      philhealth,
      pagibig,
      cashAdvanceDeduction,
      hdmfLoanDeduction,
      lateDeduction,
      undertimeDeduction,
      otherDeduction,
      totalDeductions,
      ...additions,
      totalAdditions,
      weeklyNet: contributionStatus === 'ready' && (!mandatoryContributionsEnabled || contribution) && salaryCredit !== null
        ? salaryCredit - totalDeductions
        : null
    }
  }), [employees, attendanceRecords, selectedStartDate, selectedEndDate, contributions, cashAdvances, hdmfPayments, undertimeDeductions, otherDeductions, payrollAdditions, contributionStatus, mandatoryContributionsEnabled])

  const xlsxEmploymentClassifications = useMemo(() => {
    const availableClassifications = new Set(
      payrollRows.map((employee) => getEmploymentStatusLabel(employee.employmentClassification))
    )
    const standardClassifications = ['Regular', 'Probationary', 'Trainee', 'OnCall', 'Unspecified']
    return [
      ...standardClassifications.filter((classification) => availableClassifications.has(classification)),
      ...[...availableClassifications]
        .filter((classification) => !standardClassifications.includes(classification))
        .sort((first, second) => first.localeCompare(second))
    ]
  }, [payrollRows])

  const estimatedTotal = payrollRows.reduce((total, employee) =>
    total + (employee.salaryCredit ?? 0), 0)
  const calculatedCount = payrollRows.filter((employee) => employee.basicSalary !== null).length
  const estimatedDeductions = payrollRows.reduce(
    (total, employee) => total + (employee.basicSalary === null || !employee.hasContributions ? 0 : employee.totalDeductions),
    0
  )
  const missingContributionCount = payrollRows.filter(
    (employee) => employee.basicSalary !== null && !employee.hasContributions
  ).length
  const estimatedNetTotal = payrollRows.reduce((total, employee) => total + (employee.weeklyNet ?? 0), 0)

  const openPayrollXlsxOptions = () => {
    if (contributionStatus !== 'ready' || !sessionToken || isDownloadingXlsx) return

    setSelectedXlsxClassifications(xlsxEmploymentClassifications)
    setIsXlsxOptionsOpen(true)
  }

  const downloadPayrollXlsx = async () => {
    if (contributionStatus !== 'ready' || !sessionToken || isDownloadingXlsx) return

    const selectedRows = payrollRows.filter((employee) =>
      selectedXlsxClassifications.includes(getEmploymentStatusLabel(employee.employmentClassification))
    )
    if (selectedRows.length === 0) return

    setIsXlsxOptionsOpen(false)
    setIsDownloadingXlsx(true)
    setXlsxMessage('')
    try {
      const fileName = await downloadPayrollWorkbook({
        payrollRows: selectedRows,
        branchName,
        selectedMonth,
        selectedWeek,
        payrollMonthLabel,
        selectedStartDate,
        selectedEndDate
      })
      setXlsxMessage(`Downloaded ${fileName}.`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error.'
      setXlsxMessage(`Could not create the Excel file: ${message}`)
    } finally {
      setIsDownloadingXlsx(false)
    }
  }

  return (
    <section className="branch-payroll-shell">
      <header className="branch-payroll-header">
        <div>
          <p className="employee-info-eyebrow">{branchName}</p>
          <h3>{frequencyLabel} Payroll</h3>
          <p className="employee-info-description">Payroll shows monthly rate, attendance-based basic salary, additional earnings, deductions, and estimated final net pay for the selected {payrollFrequency === 'semi_monthly' ? 'period (1st–15th or 16th–end of month)' : 'week'}. TAFI Admin sets whether this branch is paid weekly or semi-monthly.</p>
          {frequencyError && <p className="payroll-contribution-message error" role="alert">Could not load the payroll frequency, so weekly periods are shown: {frequencyError}</p>}
        </div>
        <div className="payroll-period-controls">
          <label className="payroll-period-control">
            <span>Payroll month</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(event) => {
                if (!event.target.value) return
                setSelectedMonth(event.target.value)
                setSelectedWeekIndex(0)
              }}
            />
          </label>
          <label className="payroll-period-control">
            <span>Payroll period</span>
            <select
              value={selectedWeekIndex}
              onChange={(event) => setSelectedWeekIndex(Number(event.target.value))}
            >
              {payrollWeeks.map((week) => (
                <option key={week.index} value={week.index}>
                  {week.label} · {payrollMonthLabel.split(' ')[0]} {week.startDay}–{week.endDay}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="report-download-button branch-payroll-xlsx-button"
            onClick={openPayrollXlsxOptions}
            disabled={contributionStatus !== 'ready' || !sessionToken || isDownloadingXlsx}
          >
            {isDownloadingXlsx ? 'Preparing XLSX…' : 'Download payroll XLSX'}
          </button>
        </div>
      </header>

      {xlsxMessage && (
        <p
          className={`payroll-contribution-message${xlsxMessage.startsWith('Could not') ? ' error' : ''}`}
          role={xlsxMessage.startsWith('Could not') ? 'alert' : 'status'}
        >
          {xlsxMessage}
        </p>
      )}

      {isXlsxOptionsOpen && (
        <div
          className="payroll-xlsx-dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsXlsxOptionsOpen(false)
          }}
        >
          <section
            className="payroll-xlsx-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="branch-payroll-xlsx-dialog-title"
          >
            <div className="payroll-xlsx-dialog-heading">
              <div>
                <h4 id="branch-payroll-xlsx-dialog-title">Choose employment statuses</h4>
                <p>Select which employees to include in this payroll XLSX.</p>
              </div>
              <button
                type="button"
                className="payroll-xlsx-dialog-close"
                aria-label="Close employment status selection"
                onClick={() => setIsXlsxOptionsOpen(false)}
              >
                ×
              </button>
            </div>
            {xlsxEmploymentClassifications.length > 0 ? (
              <fieldset className="payroll-xlsx-status-list">
                <legend>Employment status</legend>
                {xlsxEmploymentClassifications.map((classification) => (
                  <label className="payroll-xlsx-status-option" key={classification}>
                    <input
                      type="checkbox"
                      checked={selectedXlsxClassifications.includes(classification)}
                      onChange={(event) => {
                        setSelectedXlsxClassifications((current) => (
                          event.target.checked
                            ? [...current, classification]
                            : current.filter((selected) => selected !== classification)
                        ))
                      }}
                    />
                    <span>{classification}</span>
                  </label>
                ))}
              </fieldset>
            ) : (
              <p className="payroll-xlsx-empty">There are no employees in this payroll period.</p>
            )}
            <div className="payroll-xlsx-dialog-actions">
              <button
                type="button"
                className="payroll-xlsx-cancel-button"
                onClick={() => setIsXlsxOptionsOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="report-download-button"
                onClick={downloadPayrollXlsx}
                disabled={selectedXlsxClassifications.length === 0 || isDownloadingXlsx}
              >
                {isDownloadingXlsx ? 'Preparing XLSX…' : 'Download XLSX'}
              </button>
            </div>
          </section>
        </div>
      )}

      <div className="payroll-summary-grid">
        <div className="payroll-summary-card">
          <span>Selected period</span>
          <strong>{selectedWeek.label} · {payrollMonthLabel.split(' ')[0]} {selectedWeek.startDay}–{selectedWeek.endDay}</strong>
        </div>
        <div className="payroll-summary-card">
          <span>Estimated salary credit</span>
          <strong>{calculatedCount === 0 ? 'Awaiting data' : formatCurrency(estimatedTotal)}</strong>
        </div>
        <div className="payroll-summary-card">
          <span>Total {payrollFrequency === 'semi_monthly' ? 'period' : 'weekly'} deductions</span>
          <strong>{contributionStatus !== 'ready' ? 'Unavailable' : formatCurrency(estimatedDeductions)}</strong>
          {contributionStatus === 'ready' && missingContributionCount > 0 && (
            <small>{missingContributionCount} employees need contribution entries</small>
          )}
        </div>
        <div className="payroll-summary-card">
          <span>Estimated net pay</span>
          <strong>
            {contributionStatus !== 'ready' || calculatedCount === 0 || missingContributionCount > 0
              ? 'Awaiting complete data'
              : formatCurrency(estimatedNetTotal)}
          </strong>
        </div>
      </div>

      {contributionStatus === 'loading' && (
        <p className="payroll-contribution-message" role="status">Loading {frequencyLabel.toLowerCase()} payroll amounts…</p>
      )}
      {contributionStatus === 'error' && (
        <p className="payroll-contribution-message error" role="alert">
          Could not calculate final pay: {contributionError}
        </p>
      )}

      <div className="weekly-payroll-table-wrap" role="region" aria-label={`${frequencyLabel} payroll details`} tabIndex="0">
        <table className="weekly-payroll-table">
          <thead>
            <tr>
              <th>Employee ID</th>
              <th className="payroll-sticky-name">Employee name</th>
              <th>Employment status</th>
              <th>Monthly rate</th>
              <th>Daily rate</th>
              <th>Present days</th>
              <th>Leave with Pay</th>
              <th>Total number of days</th>
              <th>Basic salary</th>
              <th>Regular holiday</th>
              <th>Overtime</th>
              <th>Special non-working holiday</th>
              <th>Salary credit</th>
              <th>SSS</th>
              <th>PhilHealth</th>
              <th>Pag-IBIG</th>
              <th>HDMF loan</th>
              <th>CA</th>
              <th>Late</th>
              <th>Und</th>
              <th>Others</th>
              <th>Total deduction</th>
              <th>Final net pay</th>
              <th>Record status</th>
            </tr>
          </thead>
          <tbody>
            {payrollRows.map((employee) => {
              const rowKey = `${sessionToken}:${selectedStartDate}:${selectedEndDate}:${employee.id}`
              const isSelected = selectedPayrollRowKey === rowKey
              return (
              <tr
                key={employee.id}
                className={isSelected ? 'selected' : ''}
                aria-selected={isSelected}
                tabIndex="0"
                onClick={() => setSelectedPayrollRowKey(rowKey)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedPayrollRowKey(rowKey)
                  }
                }}
              >
                <td>{employee.id}</td>
                <td className="payroll-sticky-name"><strong>{employee.name}</strong></td>
                <td>{employee.employmentClassification || '—'}</td>
                <td>{employee.monthlyRate === null ? 'Not set' : formatCurrency(employee.monthlyRate)}</td>
                <td>{employee.dailyRate === null ? 'Not set' : formatCurrency(employee.dailyRate)}</td>
                <td>{employee.hasAttendance ? employee.presentDays : '—'}</td>
                <td>{employee.hasAttendance ? employee.leaveWithPayDays : '—'}</td>
                <td>{employee.totalDays ?? '—'}</td>
                <td className="weekly-payroll-amount">
                  {employee.basicSalary === null ? '—' : formatCurrency(employee.basicSalary)}
                </td>
                <td>{formatCurrency(employee.holiday_regular_pay)}</td>
                <td>{formatCurrency(employee.overtime_pay)}</td>
                <td>{formatCurrency(employee.special_nonworking_holiday)}</td>
                <td className="weekly-payroll-amount">
                  {employee.salaryCredit === null ? '—' : formatCurrency(employee.salaryCredit)}
                </td>
                <td>{employee.hasContributions ? formatCurrency(employee.sss) : '—'}</td>
                <td>{employee.hasContributions ? formatCurrency(employee.philhealth) : '—'}</td>
                <td>{employee.hasContributions ? formatCurrency(employee.pagibig) : '—'}</td>
                <td>{formatCurrency(employee.hdmfLoanDeduction)}</td>
                <td>{formatCurrency(employee.cashAdvanceDeduction)}</td>
                <td>{formatCurrency(employee.lateDeduction)}</td>
                <td>{formatCurrency(employee.undertimeDeduction)}</td>
                <td>{formatCurrency(employee.otherDeduction)}</td>
                <td>{employee.hasContributions ? formatCurrency(employee.totalDeductions) : '—'}</td>
                <td className="weekly-payroll-amount">
                  {employee.weeklyNet === null ? '—' : formatCurrency(employee.weeklyNet)}
                </td>
                <td>
                  <span className={`payroll-record-status ${employee.basicSalary === null || contributionStatus !== 'ready' ? 'incomplete' : 'ready'}`}>
                    {employee.basicSalary === null
                      ? 'Needs data'
                      : contributionStatus !== 'ready'
                        ? 'Needs contributions'
                        : !employee.mandatoryContributionsEnabled
                          ? 'No mandatory contribution'
                        : !employee.hasContributions
                          ? 'Set contributions'
                          : 'Calculated'}
                  </span>
                </td>
              </tr>
              )
            })}
            {payrollRows.length === 0 && (
              <tr><td className="employee-empty-state" colSpan="24">No branch employees have been added.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="payroll-calculation-note">
        Monthly rate is daily rate × 26. Total paid days include attendance marked Present, Present (Late), or Leave with Pay; basic salary is daily rate × total paid days. Salary credit adds regular holiday, overtime, and special non-working holiday pay. Late deduction is daily rate ÷ 8 ÷ 60 × recorded late minutes; Und is the separately entered undertime deduction for the period. Others includes employee-specific deductions entered with a description. Total deduction includes SSS, PhilHealth, Pag-IBIG, HDMF loan, cash advance (CA), late, Und, and Others. Final net pay is salary credit minus total deduction.
      </p>
    </section>
  )
}
