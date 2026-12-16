import { getAttendanceDayValue } from '../Pages/Branch_admin/branchAttendanceRecords'

// Payroll rows for one branch and period, computed from the weekly payroll RPC data.
// Shared by the Branch Payroll page, the All Branch Payroll page and the PDF export.

const sumByEmployee = (records) => (records ?? []).reduce((totals, record) => {
  totals[record.employee_code] = (totals[record.employee_code] ?? 0) + Number(record.amount)
  return totals
}, {})

const NO_ADDITIONS = { holiday_regular_pay: 0, overtime_pay: 0, special_nonworking_holiday: 0 }

export function buildPayrollRows(data, startDate, endDate) {
  if (!data) return []
  const cashAdvances = sumByEmployee(data.cash_advance_payments)
  const hdmfPayments = sumByEmployee(data.hdmf_payments)
  const undertimeDeductions = sumByEmployee(data.undertime_deductions)
  const otherDeductions = sumByEmployee(data.other_deductions)
  const payrollAdditions = (data.payroll_additions ?? []).reduce((totals, addition) => {
    const current = totals[addition.employee_code] ?? { ...NO_ADDITIONS }
    current[addition.addition_type] += Number(addition.amount)
    totals[addition.employee_code] = current
    return totals
  }, {})
  const contributions = Object.fromEntries((data.contributions ?? []).map((record) => [
    record.employee_code,
    { sss: Number(record.sss), philhealth: Number(record.philhealth), pagibig: Number(record.pagibig) },
  ]))
  const attendance = data.attendance ?? []

  return (data.employees ?? []).map((source) => {
    const employee = {
      id: source.employee_code,
      name: source.employee_name,
      position: source.position ?? '',
      dailyRate: Number(source.daily_rate),
      employmentClassification: source.employment_classification ?? '',
    }
    const employeeRecords = attendance.filter((record) =>
      record.employee_code === employee.id
      && record.attendance_date >= startDate
      && record.attendance_date <= endDate)
    const presentDays = employeeRecords.reduce((total, record) => total + getAttendanceDayValue(record.status), 0)
    const leaveWithPayDays = employeeRecords.filter((record) => record.status === 'vl_with_pay').length
    const paidDays = presentDays + leaveWithPayDays
    const hasAttendance = employeeRecords.some((record) => record.status !== 'not_marked')
    const dailyRate = Number.isFinite(employee.dailyRate) ? employee.dailyRate : null
    const monthlyRate = dailyRate === null ? null : dailyRate * 26
    const basicSalary = hasAttendance && dailyRate !== null ? paidDays * dailyRate : null
    const contribution = contributions[employee.id]
    const sss = contribution?.sss ?? 0
    const philhealth = contribution?.philhealth ?? 0
    const pagibig = contribution?.pagibig ?? 0
    const cashAdvanceDeduction = cashAdvances[employee.id] ?? 0
    const hdmfLoanDeduction = hdmfPayments[employee.id] ?? 0
    const additions = payrollAdditions[employee.id] ?? NO_ADDITIONS
    const totalAdditions = additions.holiday_regular_pay + additions.overtime_pay + additions.special_nonworking_holiday
    const lateMinutes = employeeRecords.reduce(
      (total, record) => total + (record.status === 'present_late' ? Number(record.late_minutes) : 0), 0)
    const lateDeduction = dailyRate === null ? 0 : Math.round((dailyRate / 8 / 60 * lateMinutes) * 100) / 100
    const undertimeDeduction = undertimeDeductions[employee.id] ?? 0
    const otherDeduction = otherDeductions[employee.id] ?? 0
    const totalDeductions = sss + philhealth + pagibig + cashAdvanceDeduction
      + hdmfLoanDeduction + lateDeduction + undertimeDeduction + otherDeduction
    const salaryCredit = basicSalary === null ? null : basicSalary + totalAdditions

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
      hasContributions: Boolean(contribution),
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
      weeklyNet: contribution && salaryCredit !== null ? salaryCredit - totalDeductions : null,
    }
  })
}

// Totals shown on the summary cards.
export function summarizePayroll(rows) {
  const calculated = rows.filter((row) => row.basicSalary !== null)
  return {
    employees: rows.length,
    calculatedCount: calculated.length,
    salaryCredit: rows.reduce((total, row) => total + (row.salaryCredit ?? 0), 0),
    deductions: rows.reduce((total, row) => total + (row.basicSalary === null || !row.hasContributions ? 0 : row.totalDeductions), 0),
    missingContributionCount: calculated.filter((row) => !row.hasContributions).length,
    net: rows.reduce((total, row) => total + (row.weeklyNet ?? 0), 0),
  }
}
