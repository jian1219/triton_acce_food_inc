// Loads payroll data for one payroll period (a week or a semi-monthly period of up to 16 days).
export async function getPayrollDataForPeriod({
  getPayrollData,
  sessionToken,
  branchId,
  periodStart,
  periodEnd
}) {
  if (!periodStart || !periodEnd || periodEnd < periodStart) {
    return { data: null, error: new Error('The selected payroll period has no valid date range.') }
  }

  const { data, error } = await getPayrollData(sessionToken, branchId, periodStart, periodEnd)
  if (error) return { data: null, error }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { data: null, error: new Error('The payroll service returned invalid data.') }
  }
  return { data, error: null }
}
