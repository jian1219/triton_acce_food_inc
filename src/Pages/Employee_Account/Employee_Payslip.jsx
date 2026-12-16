import { useMemo, useState } from 'react'
import { Download, Wallet } from 'lucide-react'
import { Alert, Button, Field, Select, inputClass } from '../../components/ui'
import { getPayrollPeriodsForFrequency, getPayrollFrequencyLabel } from '../../lib/payrollPeriods'
import { downloadPayslip } from '../../lib/requestForms'
import { employeeApi, formatDate, peso } from '../../lib/workflowApi'
import { calculateMonthlyPayslip } from '../Branch_admin/branchPayslipCalculations'
import { Panel } from './employeeUi'

const currentMonth = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

const monthName = (monthKey) => new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' })
  .format(new Date(`${monthKey}-01T00:00:00`))

function Line({ label, value, strong, negative }) {
  return (
    <div className={`flex items-center justify-between py-2 text-sm ${strong ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
      <span>{label}</span>
      <span className={negative && Number(value) > 0 ? 'text-rose-600' : ''}>{negative && Number(value) > 0 ? '− ' : ''}{peso(value)}</span>
    </div>
  )
}

export default function EmployeePayslip({ profile }) {
  const [monthKey, setMonthKey] = useState(currentMonth)
  const [periodIndex, setPeriodIndex] = useState('all')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const periods = useMemo(
    () => getPayrollPeriodsForFrequency(monthKey, profile.payroll_frequency),
    [monthKey, profile.payroll_frequency],
  )
  const chosen = periodIndex === 'all' ? periods : periods.filter((period) => String(period.index) === periodIndex)
  const periodLabel = periodIndex === 'all'
    ? monthName(monthKey)
    : `${formatDate(chosen[0]?.startDate)} – ${formatDate(chosen[0]?.endDate)}`

  const generate = async () => {
    if (!chosen.length) return
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const data = await employeeApi.payslipData(chosen[0].startDate, chosen[chosen.length - 1].endDate, chosen)
      const employee = { ...data.employee, dailyRate: Number(data.employee.dailyRate) }
      const payslip = calculateMonthlyPayslip(employee, monthKey, { ...data, periods: chosen })
      setResult({ payslip, employee, periodLabel })
    } catch (err) {
      setError(err.message?.replace(` for ${profile.name}`, '') ?? 'Unable to create the payslip.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Panel title="Create my payslip">
        <div className="space-y-3">
          <Field label="Month" htmlFor="payslip-month">
            <input
              id="payslip-month"
              type="month"
              value={monthKey}
              max={currentMonth()}
              onChange={(event) => { setMonthKey(event.target.value || currentMonth()); setPeriodIndex('all'); setResult(null) }}
              className={inputClass}
            />
          </Field>
          <Field label={`Pay period (${getPayrollFrequencyLabel(profile.payroll_frequency).toLowerCase()} payroll)`} htmlFor="payslip-period">
            <Select id="payslip-period" value={periodIndex} onChange={(event) => { setPeriodIndex(event.target.value); setResult(null) }}>
              <option value="all">Whole month</option>
              {periods.map((period) => (
                <option key={period.index} value={String(period.index)}>
                  {period.label}: {formatDate(period.startDate)} – {formatDate(period.endDate)}
                </option>
              ))}
            </Select>
          </Field>
          <Button icon={Wallet} loading={busy} onClick={generate} className="w-full">Create payslip</Button>
          <Alert>{error}</Alert>
        </div>
      </Panel>

      {result && (
        <Panel
          title={`Payslip · ${result.periodLabel}`}
          action={(
            <Button tone="dark" icon={Download} className="px-3 py-2 text-xs" onClick={() => downloadPayslip({ ...result, branchName: profile.branch_name })}>
              PDF
            </Button>
          )}
        >
          <div className="rounded-2xl bg-amber-50 p-4 text-center ring-1 ring-amber-200">
            <p className="text-xs font-medium text-amber-800">Net pay</p>
            <p className="text-3xl font-semibold tracking-tight text-slate-900">{peso(result.payslip.netPay)}</p>
            <p className="text-xs text-amber-800">{result.payslip.paidDays} paid day{result.payslip.paidDays === 1 ? '' : 's'} × {peso(result.employee.dailyRate)}</p>
          </div>
          <div className="mt-3 divide-y divide-slate-100">
            <p className="pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Earnings</p>
            <Line label="Basic pay" value={result.payslip.basicSalary} />
            <Line label="Overtime pay" value={result.payslip.overtimePay} />
            <Line label="Holiday pay" value={result.payslip.holidayPay} />
            <Line label="Total earnings" value={result.payslip.totalEarnings} strong />
            <p className="pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">Deductions</p>
            <Line label="Late and undertime" value={result.payslip.lateAndUndertime} negative />
            <Line label="SSS" value={result.payslip.sss} negative />
            <Line label="PhilHealth" value={result.payslip.philhealth} negative />
            <Line label="Pag-IBIG" value={result.payslip.pagibig} negative />
            <Line label="HDMF loan" value={result.payslip.hdmfLoan} negative />
            <Line label="Cash advance" value={result.payslip.cashAdvance} negative />
            <Line label="Other deductions" value={result.payslip.otherDeductions} negative />
            <Line label="Total deductions" value={result.payslip.totalDeductions} strong />
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Computed from your recorded attendance and payroll entries. The amount released by payroll is final.
          </p>
        </Panel>
      )}
    </div>
  )
}
