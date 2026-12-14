import { getPayrollPeriods } from './payrollPeriods'

export async function getPayrollDataForPeriod({
  getPayrollData,
  sessionToken,
  branchId,
  monthKey,
  periodStart,
  periodEnd
}) {
  const requests = getPayrollPeriods(monthKey)
    .filter((period) => period.endDate >= periodStart && period.startDate <= periodEnd)
    .map((period) => ({
      startDate: period.startDate > periodStart ? period.startDate : periodStart,
      endDate: period.endDate < periodEnd ? period.endDate : periodEnd
    }))

  if (requests.length === 0) {
    return { data: null, error: new Error('The selected payroll period has no valid date ranges.') }
  }

  const recordFields = [
    'attendance',
    'cash_advance_payments',
    'hdmf_payments',
    'undertime_deductions',
    'other_deductions',
    'payroll_additions'
  ]
  let combinedData = null

  for (const request of requests) {
    const { data, error } = await getPayrollData(
      sessionToken,
      branchId,
      request.startDate,
      request.endDate
    )
    if (error) return { data: null, error }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { data: null, error: new Error('The payroll service returned invalid data.') }
    }

    if (!combinedData) {
      combinedData = data
      continue
    }

    const mergedData = { ...combinedData }
    for (const field of recordFields) {
      const currentRecords = combinedData[field] ?? []
      const nextRecords = data[field] ?? []
      if (!Array.isArray(currentRecords) || !Array.isArray(nextRecords)) {
        return { data: null, error: new Error('The payroll service returned invalid data.') }
      }
      mergedData[field] = [...currentRecords, ...nextRecords]
    }
    combinedData = mergedData
  }

  return { data: combinedData, error: null }
}
