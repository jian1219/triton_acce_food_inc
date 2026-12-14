import { getAttendanceDayValue } from './branchAttendanceRecords'

const leaveStatuses = new Set([
  'maternity_leave',
  'paternity_leave',
  'authorized_leave',
  'birthday_leave',
  'sick_leave',
  'emergency_leave',
  'vl_with_pay',
  'vl_without_pay'
])

const getAmount = (value, label) => {
  if (value === null || value === undefined || value === '') return 0
  const amount = Number(value)
  if (!Number.isFinite(amount)) throw new Error(`Invalid ${label} amount in payroll data.`)
  return amount
}

const sumEmployeeRecords = (records, employeeCode, label) => records.reduce(
  (total, record) => record.employee_code === employeeCode
    ? total + getAmount(record.amount, label)
    : total,
  0
)

export function calculateMonthlyPayslip(employee, monthKey, data) {
  if (!Number.isFinite(employee.dailyRate) || employee.dailyRate <= 0) {
    throw new Error(`A valid daily rate is required for ${employee.name}.`)
  }

  const employeeAttendance = data.attendanceRecords.filter((record) =>
    record.employee_code === employee.id
  )
  const hasAttendance = employeeAttendance.some((record) => record.status !== 'not_marked')
  if (!hasAttendance) {
    throw new Error(`No recorded attendance was found for ${employee.name} in ${monthKey}.`)
  }

  let presentDays = 0
  let leaveWithPayDays = 0
  let lateDeduction = 0
  for (const period of data.periods) {
    const periodRecords = employeeAttendance.filter((record) =>
      record.attendance_date >= period.startDate
      && record.attendance_date <= period.endDate
    )
    presentDays += periodRecords.reduce(
      (total, record) => total + getAttendanceDayValue(record.status),
      0
    )
    leaveWithPayDays += periodRecords.filter((record) => record.status === 'vl_with_pay').length
    const lateMinutes = periodRecords.reduce(
      (total, record) => total + (
        record.status === 'present_late' ? getAmount(record.late_minutes, 'late minutes') : 0
      ),
      0
    )
    lateDeduction += Math.round((employee.dailyRate / 8 / 60 * lateMinutes) * 100) / 100
  }

  const paidDays = presentDays + leaveWithPayDays
  const basicSalary = paidDays * employee.dailyRate
  const additions = {
    holiday_regular_pay: 0,
    overtime_pay: 0,
    special_nonworking_holiday: 0
  }
  for (const addition of data.payrollAdditions) {
    if (addition.employee_code !== employee.id) continue
    if (!Object.hasOwn(additions, addition.addition_type)) {
      throw new Error(`Unknown payroll addition type: ${addition.addition_type}.`)
    }
    additions[addition.addition_type] += getAmount(addition.amount, 'payroll addition')
  }

  const enabledContributionPeriods = data.contributionPeriodsEnabled.filter(Boolean).length
  const contribution = data.contributions.find((record) => record.employee_code === employee.id)
  if (enabledContributionPeriods > 0 && !contribution) {
    throw new Error(`Contribution details are missing for ${employee.name}. Update the employee contribution record before generating this payslip.`)
  }

  const contributionAmount = (field) => enabledContributionPeriods > 0
    ? getAmount(contribution[field], field) * enabledContributionPeriods
    : 0
  const hdmfLoan = sumEmployeeRecords(data.hdmfPayments, employee.id, 'HDMF loan')
  const cashAdvance = sumEmployeeRecords(data.cashAdvancePayments, employee.id, 'cash advance')
  const undertime = sumEmployeeRecords(data.undertimeDeductions, employee.id, 'undertime')
  const otherDeductions = sumEmployeeRecords(data.otherDeductions, employee.id, 'other deduction')
  const regularHolidayPay = additions.holiday_regular_pay
    + additions.special_nonworking_holiday
  const totalEarnings = basicSalary + additions.overtime_pay + regularHolidayPay
  const totalDeductions = lateDeduction + undertime
    + contributionAmount('sss')
    + contributionAmount('philhealth')
    + contributionAmount('pagibig')
    + hdmfLoan
    + cashAdvance
    + otherDeductions
  const absenceDays = employeeAttendance.filter((record) => record.status === 'absent').length
  const leaveDays = employeeAttendance.filter((record) => leaveStatuses.has(record.status)).length

  return {
    employee,
    monthKey,
    paidDays,
    absenceDays,
    leaveDays,
    basicSalary,
    overtimePay: additions.overtime_pay,
    holidayPay: regularHolidayPay,
    lateAndUndertime: lateDeduction + undertime,
    sss: contributionAmount('sss'),
    philhealth: contributionAmount('philhealth'),
    pagibig: contributionAmount('pagibig'),
    hdmfLoan,
    sssLoan: 0,
    cashAdvance,
    otherDeductions,
    totalEarnings,
    totalDeductions,
    netPay: totalEarnings - totalDeductions
  }
}
