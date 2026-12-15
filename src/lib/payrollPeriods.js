export function getPayrollPeriods(monthKey) {
  const [year, month] = monthKey.split('-').map(Number)
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return []
  }

  const daysInMonth = new Date(year, month, 0).getDate()
  const firstDayOfWeek = new Date(year, month - 1, 1).getDay()
  const periods = []
  let startDay = 1
  let weekNumber = 1

  const addPeriod = (endDay, type) => {
    const dateKey = (day) =>
      `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const period = {
      index: periods.length,
      type,
      startDay,
      endDay,
      startDate: dateKey(startDay),
      endDate: dateKey(endDay),
      label: type === 'week' ? `Week ${weekNumber}` : `Covered ${startDay}–${endDay}`
    }

    if (type === 'week') {
      period.weekNumber = weekNumber
      weekNumber += 1
    }
    periods.push(period)
    startDay = endDay + 1
  }

  if (firstDayOfWeek !== 0) {
    addPeriod(Math.min(7 - firstDayOfWeek, daysInMonth), 'covered')
  }

  while (startDay + 6 <= daysInMonth) {
    addPeriod(startDay + 6, 'week')
  }

  if (startDay <= daysInMonth) {
    addPeriod(daysInMonth, 'covered')
  }

  return periods
}

export function getSemiMonthlyPayrollPeriods(monthKey) {
  const [year, month] = monthKey.split('-').map(Number)
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return []
  }

  const daysInMonth = new Date(year, month, 0).getDate()
  const dateKey = (day) =>
    `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

  return [
    {
      index: 0,
      type: 'covered',
      startDay: 1,
      endDay: Math.min(15, daysInMonth),
      startDate: dateKey(1),
      endDate: dateKey(Math.min(15, daysInMonth)),
      label: '1st period'
    },
    {
      index: 1,
      type: 'covered',
      startDay: 16,
      endDay: daysInMonth,
      startDate: dateKey(16),
      endDate: dateKey(daysInMonth),
      label: '2nd period'
    }
  ]
}

export const PAYROLL_FREQUENCIES = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'semi_monthly', label: 'Semi-monthly' }
]

export const normalizePayrollFrequency = (frequency) => (
  frequency === 'semi_monthly' ? 'semi_monthly' : 'weekly'
)

export const getPayrollFrequencyLabel = (frequency) => (
  normalizePayrollFrequency(frequency) === 'semi_monthly' ? 'Semi-monthly' : 'Weekly'
)

// Payroll periods for a month in the branch's payroll frequency. Each period carries
// its frequency so exports and labels can tell weekly and semi-monthly payroll apart.
export function getPayrollPeriodsForFrequency(monthKey, frequency) {
  const normalizedFrequency = normalizePayrollFrequency(frequency)
  const periods = normalizedFrequency === 'semi_monthly'
    ? getSemiMonthlyPayrollPeriods(monthKey)
    : getPayrollPeriods(monthKey)
  return periods.map((period) => ({ ...period, frequency: normalizedFrequency }))
}

// Every date in a payroll period with its weekday name, for per-day entry such as overtime hours.
export function getPayrollPeriodDates(period) {
  if (!period?.startDate || !period?.endDate) return []
  const dates = []
  const [startYear, startMonth, startDay] = period.startDate.split('-').map(Number)
  for (let date = new Date(startYear, startMonth - 1, startDay, 12); ; date.setDate(date.getDate() + 1)) {
    const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    if (dateKey > period.endDate) break
    dates.push({ date: dateKey, label: date.toLocaleDateString('en-US', { weekday: 'long' }) })
  }
  return dates
}
