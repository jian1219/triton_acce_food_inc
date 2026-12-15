import { useEffect, useMemo, useState } from 'react'
import {
  createTafiAdminHdmfLoan,
  createTafiAdminHdmfPayment,
  createTafiAdminOtherDeduction,
  deleteTafiAdminHdmfLoan,
  deleteTafiAdminHdmfPayment,
  deleteTafiAdminOtherDeduction,
  deleteTafiAdminUndertimeRecord,
  listTafiAdminBranches,
  listTafiAdminBranchPayrollSettings,
  listTafiAdminEmployees,
  listTafiAdminHdmfLoans,
  listTafiAdminHdmfPayments,
  listTafiAdminOtherDeductions,
  listTafiAdminUndertimeRecords,
  saveTafiAdminUndertimeMinutes,
  updateTafiAdminOtherDeduction
} from '../../lib/supabase'
import { getPayrollFrequencyLabel, normalizePayrollFrequency } from '../../lib/payrollPeriods'
import BranchOtherDeduction from '../Branch_admin/Branch_Other_deduction'

export default function TafiOtherDeductionPay({ sessionToken }) {
  const [branches, setBranches] = useState([])
  const [branchFrequencies, setBranchFrequencies] = useState({})
  const [employees, setEmployees] = useState([])
  const [selectedBranchId, setSelectedBranchId] = useState('')
  const [directoryStatus, setDirectoryStatus] = useState('loading')
  const [error, setError] = useState('')

  useEffect(() => {
    let isCurrent = true

    const loadDirectory = async () => {
      if (!sessionToken) {
        setError('Your TAFI Admin session is missing. Sign in again to manage payroll deductions.')
        setDirectoryStatus('error')
        return
      }

      setDirectoryStatus('loading')
      const [branchesResult, employeesResult, settingsResult] = await Promise.all([
        listTafiAdminBranches(sessionToken),
        listTafiAdminEmployees(sessionToken),
        listTafiAdminBranchPayrollSettings(sessionToken)
      ])
      if (!isCurrent) return

      const directoryError = branchesResult.error ?? employeesResult.error ?? settingsResult.error
      if (directoryError) {
        setError(directoryError.message)
        setDirectoryStatus('error')
        return
      }

      const loadedBranches = branchesResult.data ?? []
      setBranches(loadedBranches)
      setBranchFrequencies(Object.fromEntries(
        (settingsResult.data ?? []).map((setting) => [setting.branch_id, setting.payroll_frequency])
      ))
      setEmployees(employeesResult.data ?? [])
      setSelectedBranchId((current) =>
        loadedBranches.some((branch) => branch.branch_id === current)
          ? current
          : loadedBranches[0]?.branch_id ?? ''
      )
      setError('')
      setDirectoryStatus('ready')
    }

    loadDirectory()
    return () => {
      isCurrent = false
    }
  }, [sessionToken])

  const selectedBranch = branches.find((branch) => branch.branch_id === selectedBranchId)
  const payrollFrequency = normalizePayrollFrequency(branchFrequencies[selectedBranchId])
  const branchEmployees = useMemo(() => employees
    .filter((employee) =>
      employee.branch_id === selectedBranchId && employee.employment_status === 'active'
    )
    .map((employee) => ({
      id: employee.employee_code,
      name: employee.employee_name,
      dailyRate: Number(employee.daily_rate)
    })), [employees, selectedBranchId])

  const deductionApi = useMemo(() => ({
    createHdmfLoan: (token, loan) => createTafiAdminHdmfLoan(token, selectedBranchId, loan),
    createHdmfPayment: (token, payment) =>
      createTafiAdminHdmfPayment(token, selectedBranchId, payment),
    createOtherDeduction: (token, deduction) =>
      createTafiAdminOtherDeduction(token, selectedBranchId, deduction),
    updateOtherDeduction: (token, deductionId, deduction) =>
      updateTafiAdminOtherDeduction(token, selectedBranchId, deductionId, deduction),
    deleteOtherDeduction: (token, deductionId) =>
      deleteTafiAdminOtherDeduction(token, selectedBranchId, deductionId),
    deleteHdmfLoan: (token, loanId) => deleteTafiAdminHdmfLoan(token, selectedBranchId, loanId),
    deleteHdmfPayment: (token, paymentId) => deleteTafiAdminHdmfPayment(token, selectedBranchId, paymentId),
    deleteUndertimeRecord: (token, deductionId) =>
      deleteTafiAdminUndertimeRecord(token, selectedBranchId, deductionId),
    listHdmfLoans: (token) => listTafiAdminHdmfLoans(token, selectedBranchId),
    listHdmfPayments: (token, periodStart, periodEnd) =>
      listTafiAdminHdmfPayments(token, selectedBranchId, periodStart, periodEnd),
    listOtherDeductions: (token, periodStart, periodEnd) =>
      listTafiAdminOtherDeductions(token, selectedBranchId, periodStart, periodEnd),
    listUndertimeDeductions: (token, periodStart, periodEnd) =>
      listTafiAdminUndertimeRecords(token, selectedBranchId, periodStart, periodEnd),
    saveUndertimeMinutes: (token, undertime) =>
      saveTafiAdminUndertimeMinutes(token, selectedBranchId, undertime)
  }), [selectedBranchId])
  const branchSelector = (
    <label className="other-deduction-branch-picker">
      <span>Branch</span>
      <select
        value={selectedBranchId}
        onChange={(event) => setSelectedBranchId(event.target.value)}
      >
        {branches.map((branch) => (
          <option key={branch.branch_id} value={branch.branch_id}>
            {branch.branch_name} · {getPayrollFrequencyLabel(branchFrequencies[branch.branch_id])}
          </option>
        ))}
      </select>
    </label>
  )

  if (directoryStatus === 'loading') {
    return <p className="other-deduction-message" role="status">Loading branches and employees…</p>
  }

  if (directoryStatus === 'error') {
    return <p className="other-deduction-message error" role="alert">{error}</p>
  }

  if (branches.length === 0) {
    return <p className="other-deduction-message" role="status">No branches are available for payroll deductions.</p>
  }

  return (
    selectedBranch && (
      <BranchOtherDeduction
        key={selectedBranchId}
        branchName={selectedBranch.branch_name}
        sessionToken={sessionToken}
        employees={branchEmployees}
        deductionApi={deductionApi}
        isTafiAdmin
        payrollFrequency={payrollFrequency}
        headerControl={branchSelector}
      />
    )
  )
}