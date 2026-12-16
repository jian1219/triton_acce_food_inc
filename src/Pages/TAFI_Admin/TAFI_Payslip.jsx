import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import {
  getTafiAdminWeeklyPayrollData,
  listTafiAdminBranchPayrollSettings,
  listTafiAdminEmployees
} from '../../lib/supabase'
import { getPayrollDataForPeriod } from '../../lib/payrollData'
import { getPayrollPeriodsForFrequency } from '../../lib/payrollPeriods'
import { calculateMonthlyPayslip } from '../Branch_admin/branchPayslipCalculations'
import {
  downloadPayslipFile,
  PAYSLIP_FORMATS,
  rememberPayslipFormat,
  savedPayslipFormat,
} from '../Branch_admin/branchPayslipPdfExport'

const getCurrentMonthKey = () => {
  const today = new Date()
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
}

const getErrorMessage = (error) => (
  error instanceof Error ? error.message : 'An unexpected error occurred.'
)

const getArrayField = (data, field) => {
  if (!Array.isArray(data[field])) {
    throw new Error(`The payroll service returned invalid ${field} data.`)
  }
  return data[field]
}

const loadPayslipData = async (sessionToken, employee, monthKey) => {
  const { data: settings, error: settingsError } = await listTafiAdminBranchPayrollSettings(sessionToken)
  if (settingsError) throw settingsError
  const frequency = (settings ?? []).find((setting) => setting.branch_id === employee.branchId)?.payroll_frequency
  const periods = getPayrollPeriodsForFrequency(monthKey, frequency)
  if (periods.length === 0) throw new Error('No payroll periods were found for that month.')

  const results = await Promise.all(periods.map((period) => getPayrollDataForPeriod({
    getPayrollData: getTafiAdminWeeklyPayrollData,
    sessionToken,
    branchId: employee.branchId,
    periodStart: period.startDate,
    periodEnd: period.endDate
  })))
  const failedResult = results.find((result) => result.error)
  if (failedResult) throw failedResult.error

  const periodData = results.map((result) => result.data)
  const employeeRows = periodData.map((data) => (
    getArrayField(data, 'employees').find((row) => row.employee_code === employee.id)
  ))
  const payrollEmployee = employeeRows.find(Boolean)
  if (!payrollEmployee || employeeRows.some((row) => !row)) {
    throw new Error(`Payroll data for ${employee.name} is unavailable for part of ${monthKey}.`)
  }

  const contributionTotals = {
    employee_code: employee.id,
    sss: 0,
    philhealth: 0,
    pagibig: 0
  }
  let hasContributionForEveryPeriod = true
  for (const data of periodData) {
    const contribution = getArrayField(data, 'contributions')
      .find((row) => row.employee_code === employee.id)
    if (!contribution) {
      hasContributionForEveryPeriod = false
      continue
    }

    for (const field of ['sss', 'philhealth', 'pagibig']) {
      const amount = Number(contribution[field])
      if (!Number.isFinite(amount)) {
        throw new Error(`Invalid ${field} contribution amount in payroll data.`)
      }
      contributionTotals[field] += amount
    }
  }

  const combineRecords = (field) => periodData.flatMap((data) => getArrayField(data, field))
  const employeeForPayslip = {
    id: employee.id,
    name: payrollEmployee.employee_name || employee.name,
    position: payrollEmployee.position || employee.position,
    dailyRate: payrollEmployee.daily_rate === null || payrollEmployee.daily_rate === undefined
      ? null
      : Number(payrollEmployee.daily_rate),
    employmentClassification: payrollEmployee.employment_classification
      || employee.employmentClassification,
    address: employee.address,
    phone: employee.phone,
    email: employee.email
  }

  return {
    employee: employeeForPayslip,
    periods,
    attendanceRecords: combineRecords('attendance'),
    cashAdvancePayments: combineRecords('cash_advance_payments'),
    contributions: hasContributionForEveryPeriod ? [contributionTotals] : [],
    hdmfPayments: combineRecords('hdmf_payments'),
    otherDeductions: combineRecords('other_deductions'),
    payrollAdditions: combineRecords('payroll_additions'),
    undertimeDeductions: combineRecords('undertime_deductions'),
    contributionPeriodsEnabled: [true]
  }
}

export default function TafiPayslip({ sessionToken }) {
  const [employees, setEmployees] = useState([])
  const [employeesStatus, setEmployeesStatus] = useState('loading')
  const [employeesError, setEmployeesError] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedBranch, setSelectedBranch] = useState('all')
  const [selectedEmployee, setSelectedEmployee] = useState(null)
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthKey)
  const [fileFormat, setFileFormat] = useState(savedPayslipFormat)
  const [isGenerating, setIsGenerating] = useState(false)
  const [generationError, setGenerationError] = useState('')
  const [message, setMessage] = useState('')

  const branchOptions = [...new Set(
    employees.map((employee) => employee.branchName).filter(Boolean)
  )].sort((first, second) => first.localeCompare(second))
  const normalizedSearch = searchTerm.trim().toLocaleLowerCase()
  const filteredEmployees = employees.filter((employee) => {
    const matchesBranch = selectedBranch === 'all' || employee.branchName === selectedBranch
    const matchesSearch = !normalizedSearch || [
      employee.name,
      employee.id,
      employee.branchName,
      employee.position,
      employee.employmentClassification
    ].some((value) => String(value ?? '').toLocaleLowerCase().includes(normalizedSearch))
    return matchesBranch && matchesSearch
  })

  useEffect(() => {
    let isCurrent = true
    const loadEmployees = async () => {
      setEmployeesStatus('loading')
      setEmployeesError('')
      if (!sessionToken) {
        setEmployeesError('Your TAFI Admin session is missing. Sign in again to load employees.')
        setEmployeesStatus('error')
        return
      }

      try {
        const { data, error } = await listTafiAdminEmployees(sessionToken)
        if (error) throw error
        if (!Array.isArray(data)) {
          throw new Error('The employee directory returned invalid data.')
        }
        if (isCurrent) {
          setEmployees(data
            .filter((employee) => employee.employment_status === 'active')
            .map((employee) => ({
              id: employee.employee_code,
              branchId: employee.branch_id,
              branchName: employee.branch_name,
              name: employee.employee_name,
              position: employee.employee_position ?? '',
              employmentClassification: employee.employment_classification ?? '',
              dailyRate: employee.daily_rate === null || employee.daily_rate === undefined
                ? null
                : Number(employee.daily_rate),
              address: employee.address ?? '',
              phone: employee.phone ?? '',
              email: employee.email ?? ''
            })))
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
      setGenerationError('Your TAFI Admin session is missing. Sign in again to generate payslips.')
      return
    }

    setIsGenerating(true)
    setGenerationError('')
    setMessage('')
    try {
      const payrollData = await loadPayslipData(sessionToken, selectedEmployee, selectedMonth)
      const payslip = calculateMonthlyPayslip(
        payrollData.employee,
        selectedMonth,
        payrollData
      )
      const fileName = await downloadPayslipFile(payslip, selectedEmployee.branchName, fileFormat)
      setMessage(`Generated ${fileName}.`)
      setSelectedEmployee(null)
    } catch (error) {
      setGenerationError(getErrorMessage(error))
    } finally {
      setIsGenerating(false)
    }
  }

  return (
    <section className="employee-info-shell" aria-labelledby="tafi-payslip-title">
      <header className="employee-info-header">
        <div>
          <p className="employee-info-eyebrow">TAFI Admin</p>
          <h3 id="tafi-payslip-title">Employee Payslips</h3>
          <p className="employee-info-description">
            Active employees across all branches. Select an employee and month to generate a payslip as a PDF or in the provided Excel format.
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
        <p className="payroll-contribution-message" role="status">Loading employees…</p>
      )}

      {employeesStatus === 'ready' && (
        <>
          <div className="tafi-connect-account-filters">
            <label className="tafi-connect-account-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search payslip employees"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search name, employee ID, position, or branch"
              />
            </label>
            <label className="tafi-connect-account-branch-filter">
              <span>Branch</span>
              <select
                aria-label="Filter payslip employees by branch"
                value={selectedBranch}
                onChange={(event) => setSelectedBranch(event.target.value)}
              >
                <option value="all">All branches</option>
                {branchOptions.map((branch) => (
                  <option key={branch} value={branch}>{branch}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="employee-table-wrap">
          <table className="employee-info-table">
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Employee ID</th>
                <th scope="col">Branch</th>
                <th scope="col">Position</th>
                <th scope="col">Employment status</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredEmployees.map((employee) => (
                <tr key={`${employee.branchId}:${employee.id}`}>
                  <td><strong>{employee.name}</strong></td>
                  <td>{employee.id}</td>
                  <td>{employee.branchName}</td>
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
              {filteredEmployees.length === 0 && (
                <tr>
                  <td className="employee-empty-state" colSpan="6">
                    {employees.length === 0
                      ? 'No active employees were found.'
                      : 'No employees match your search or branch selection.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
        </>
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
            aria-labelledby="tafi-payslip-dialog-title"
          >
            <div className="payroll-xlsx-dialog-heading">
              <div>
                <h4 id="tafi-payslip-dialog-title">Generate payslip</h4>
                <p>{selectedEmployee.name} · {selectedEmployee.branchName}</p>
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