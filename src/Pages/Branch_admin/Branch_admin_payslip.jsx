import { useEffect, useState } from 'react'
import {
  getBranchAdminContributionPeriodRangeEnabled,
  getBranchAdminPayrollFrequency,
  listBranchAttendance,
  listBranchCashAdvancePayments,
  listBranchEmployeeContributions,
  listBranchHdmfPayments,
  listBranchOtherDeductions,
  listBranchPayrollAdditions,
  listBranchUndertimeDeductions
} from '../../lib/supabase'
import { getPayrollPeriodsForFrequency } from '../../lib/payrollPeriods'
import { getLocalDateKey } from './branchAttendanceRecords'
import { getBranchEmployees } from './branchEmployees'
import { calculateMonthlyPayslip } from './branchPayslipCalculations'
import {
  downloadPayslipFile,
  PAYSLIP_FORMATS,
  rememberPayslipFormat,
  savedPayslipFormat,
} from './branchPayslipPdfExport'

const getCurrentMonthKey = () => {
  const today = new Date()
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
}

const getMonthRange = (monthKey, frequency) => {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey)
  if (!match) throw new Error('Choose a valid payslip month.')

  const year = Number(match[1])
  const month = Number(match[2])
  if (month < 1 || month > 12) throw new Error('Choose a valid payslip month.')

  const firstDay = new Date(year, month - 1, 1)
  const lastDay = new Date(year, month, 0)
  return {
    startDate: getLocalDateKey(firstDay),
    endDate: getLocalDateKey(lastDay),
    periods: getPayrollPeriodsForFrequency(monthKey, frequency),
    monthLabel: firstDay.toLocaleDateString('en-PH', {
      month: 'long',
      year: 'numeric'
    })
  }
}

const getArrayResult = (result, label) => {
  if (result.error) throw result.error
  if (!Array.isArray(result.data)) {
    throw new Error(`The ${label} service returned invalid data.`)
  }
  return result.data
}

const loadPayslipData = async (sessionToken, monthKey) => {
  const { data: frequency, error: frequencyError } = await getBranchAdminPayrollFrequency(sessionToken)
  if (frequencyError) throw frequencyError
  const { startDate, endDate, periods } = getMonthRange(monthKey, frequency)
  if (periods.length === 0) throw new Error('No payroll periods were found for that month.')

  const [
    attendanceResult,
    cashAdvanceResult,
    contributionsResult,
    hdmfResult,
    otherDeductionsResult,
    additionsResult,
    undertimeResult,
    ...contributionPeriodResults
  ] = await Promise.all([
    listBranchAttendance(sessionToken, startDate, endDate),
    listBranchCashAdvancePayments(sessionToken, startDate, endDate),
    listBranchEmployeeContributions(sessionToken),
    listBranchHdmfPayments(sessionToken, startDate, endDate),
    listBranchOtherDeductions(sessionToken, startDate, endDate),
    listBranchPayrollAdditions(sessionToken, startDate, endDate),
    listBranchUndertimeDeductions(sessionToken, startDate, endDate),
    ...periods.map((period) => getBranchAdminContributionPeriodRangeEnabled(
      sessionToken,
      period.startDate,
      period.endDate
    ))
  ])

  const contributionPeriodsEnabled = contributionPeriodResults.map((result) => {
    if (result.error) throw result.error
    if (typeof result.data !== 'boolean') {
      throw new Error('The contribution period service returned invalid data.')
    }
    return result.data
  })

  return {
    attendanceRecords: getArrayResult(attendanceResult, 'attendance'),
    cashAdvancePayments: getArrayResult(cashAdvanceResult, 'cash advance'),
    contributions: getArrayResult(contributionsResult, 'employee contribution'),
    hdmfPayments: getArrayResult(hdmfResult, 'HDMF payment'),
    otherDeductions: getArrayResult(otherDeductionsResult, 'other deduction'),
    payrollAdditions: getArrayResult(additionsResult, 'payroll addition'),
    undertimeDeductions: getArrayResult(undertimeResult, 'undertime deduction'),
    contributionPeriodsEnabled,
    periods
  }
}

const getErrorMessage = (error) => (
  error instanceof Error ? error.message : 'An unexpected error occurred.'
)

export default function BranchAdminPayslip({ branchName = 'Branch', branchAdmin }) {
  const sessionToken = branchAdmin?.session_token
  const [employees, setEmployees] = useState([])
  const [employeesStatus, setEmployeesStatus] = useState('loading')
  const [employeesError, setEmployeesError] = useState('')
  const [selectedEmployee, setSelectedEmployee] = useState(null)
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthKey)
  const [fileFormat, setFileFormat] = useState(savedPayslipFormat)
  const [isGenerating, setIsGenerating] = useState(false)
  const [generationError, setGenerationError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let isCurrent = true
    const loadEmployees = async () => {
      setEmployeesStatus('loading')
      setEmployeesError('')
      if (!sessionToken) {
        setEmployeesError('Your Branch Admin session is missing. Sign in again to load employees.')
        setEmployeesStatus('error')
        return
      }

      try {
        const result = await getBranchEmployees(sessionToken)
        if (result.error) throw result.error
        if (isCurrent) {
          setEmployees(result.employees)
          setEmployeesStatus('ready')
        }
      } catch (error) {
        if (isCurrent) {
          setEmployeesError(getErrorMessage(error))
          setEmployeesStatus('error')
        }
      }
    }

    loadEmployees()
    return () => {
      isCurrent = false
    }
  }, [sessionToken])

  const openGenerateDialog = (employee) => {
    setSelectedEmployee(employee)
    setSelectedMonth(getCurrentMonthKey())
    setGenerationError('')
    setMessage('')
  }

  const generatePayslip = async () => {
    if (!selectedEmployee || isGenerating) return
    if (!sessionToken) {
      setGenerationError('Your Branch Admin session is missing. Sign in again to generate payslips.')
      return
    }

    setIsGenerating(true)
    setGenerationError('')
    setMessage('')
    try {
      const monthData = await loadPayslipData(sessionToken, selectedMonth)
      const payslip = calculateMonthlyPayslip(selectedEmployee, selectedMonth, monthData)
      const fileName = await downloadPayslipFile(payslip, branchName, fileFormat)
      setMessage(`Generated ${fileName}.`)
      setSelectedEmployee(null)
    } catch (error) {
      setGenerationError(getErrorMessage(error))
    } finally {
      setIsGenerating(false)
    }
  }

  return (
    <section className="employee-info-shell" aria-labelledby="branch-payslip-title">
      <header className="employee-info-header">
        <div>
          <p className="employee-info-eyebrow">{branchName}</p>
          <h3 id="branch-payslip-title">Employee Payslips</h3>
          <p className="employee-info-description">
            Select an employee, choose a month, then generate a payslip as a PDF or in the provided Excel format.
          </p>
        </div>
      </header>

      {employeesError && (
        <p className="payroll-contribution-message error" role="alert">
          Could not load employees: {employeesError}
        </p>
      )}
      {message && <p className="payroll-contribution-message" role="status">{message}</p>}
      {employeesStatus === 'loading' && (
        <p className="payroll-contribution-message" role="status">Loading branch employees…</p>
      )}

      {employeesStatus === 'ready' && (
        <div className="employee-table-wrap">
          <table className="employee-info-table">
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Employee ID</th>
                <th scope="col">Position</th>
                <th scope="col">Employment status</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((employee) => (
                <tr key={employee.id}>
                  <td><strong>{employee.name}</strong></td>
                  <td>{employee.id}</td>
                  <td>{employee.position || '—'}</td>
                  <td>{employee.employmentClassification || '—'}</td>
                  <td>
                    <button
                      type="button"
                      className="report-download-button"
                      onClick={() => openGenerateDialog(employee)}
                    >
                      Generate payslip
                    </button>
                  </td>
                </tr>
              ))}
              {employees.length === 0 && (
                <tr>
                  <td className="employee-empty-state" colSpan="5">
                    No employees were found for this branch.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {selectedEmployee && (
        <div
          className="payroll-xlsx-dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (!isGenerating && event.target === event.currentTarget) {
              setSelectedEmployee(null)
            }
          }}
        >
          <section
            className="payroll-xlsx-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="branch-payslip-dialog-title"
          >
            <div className="payroll-xlsx-dialog-heading">
              <div>
                <h4 id="branch-payslip-dialog-title">Generate payslip</h4>
                <p>{selectedEmployee.name} · {selectedEmployee.id}</p>
              </div>
              <button
                type="button"
                className="payroll-xlsx-dialog-close"
                aria-label="Close payslip month selection"
                disabled={isGenerating}
                onClick={() => setSelectedEmployee(null)}
              >
                ×
              </button>
            </div>

            <label className="payroll-period-control">
              <span>Payslip month</span>
              <input
                type="month"
                value={selectedMonth}
                disabled={isGenerating}
                onChange={(event) => setSelectedMonth(event.target.value)}
              />
            </label>

            <label className="payroll-period-control">
              <span>File type</span>
              <select
                value={fileFormat}
                disabled={isGenerating}
                onChange={(event) => {
                  setFileFormat(event.target.value)
                  rememberPayslipFormat(event.target.value)
                }}
              >
                {PAYSLIP_FORMATS.map((format) => (
                  <option key={format.value} value={format.value}>{format.label}</option>
                ))}
              </select>
            </label>

            {generationError && (
              <p className="payroll-contribution-message error" role="alert">
                Could not generate payslip: {generationError}
              </p>
            )}

            <div className="payroll-xlsx-dialog-actions">
              <button
                type="button"
                className="payroll-xlsx-cancel-button"
                disabled={isGenerating}
                onClick={() => setSelectedEmployee(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="report-download-button"
                disabled={!selectedMonth || isGenerating}
                onClick={generatePayslip}
              >
                {isGenerating ? 'Generating…' : 'Continue'}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}