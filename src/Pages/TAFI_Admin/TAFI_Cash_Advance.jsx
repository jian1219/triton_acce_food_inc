import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Download, Pencil, Trash2, X } from 'lucide-react'
import { downloadCashAdvanceForm } from '../../lib/requestForms'
import { workflowApi } from '../../lib/workflowApi'
import { useConfirm } from '../../lib/ConfirmationContext'
import {
	createTafiAdminCashAdvanceLoan,
	deleteTafiAdminCashAdvanceLoan,
	listGuestBranchPayrollSettings,
	listGuestCashAdvanceLoans,
	listGuestCashAdvancePayments,
	listGuestEmployeeBranches,
	listTafiAdminBranches,
	listTafiAdminBranchPayrollSettings,
	listTafiAdminCashAdvanceLoans,
	listTafiAdminCashAdvancePayments,
	listTafiAdminEmployees,
	saveTafiAdminCashAdvanceWeeklyDeductions,
	updateTafiAdminCashAdvanceLoan
} from '../../lib/supabase'
import { getLocalDateKey } from '../Branch_admin/branchAttendanceRecords'
import {
	getPayrollFrequencyLabel,
	getPayrollPeriodsForFrequency,
	normalizePayrollFrequency
} from '../../lib/payrollPeriods'
import { useViewOnly } from '../../lib/viewOnly'

const today = new Date()
const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
const formatCurrency = (amount) => Number(amount).toLocaleString('en-PH', {
	style: 'currency',
	currency: 'PHP',
	minimumFractionDigits: 2
})

const formatDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
	month: 'short',
	day: 'numeric',
	year: 'numeric'
})

const getPaymentKey = (loanId, periodStart) => `${loanId}:${periodStart}`

export default function TafiCashAdvance({ sessionToken, readOnly = false }) {
	const noWrites = useViewOnly() || readOnly
	const confirm = useConfirm()
	const [branches, setBranches] = useState([])
	const [branchFrequencies, setBranchFrequencies] = useState({})
	const [editingAdvance, setEditingAdvance] = useState(null)
	const [directoryEmployees, setDirectoryEmployees] = useState([])
	const [selectedBranchId, setSelectedBranchId] = useState('')
	const [employeeCode, setEmployeeCode] = useState('')
	const [advances, setAdvances] = useState([])
	const [weeklyDeductions, setWeeklyDeductions] = useState({})
	const [advanceDate, setAdvanceDate] = useState(() => getLocalDateKey(today))
	const [advanceAmount, setAdvanceAmount] = useState('')
	const [selectedMonth, setSelectedMonth] = useState(currentMonth)
	const [advanceStatusFilter, setAdvanceStatusFilter] = useState('unpaid')
	const [isLoadingDirectory, setIsLoadingDirectory] = useState(true)
	const [status, setStatus] = useState('loading')
	const [error, setError] = useState('')
	const [message, setMessage] = useState('')
	const [isSaving, setIsSaving] = useState(false)
	const [savingAdvanceId, setSavingAdvanceId] = useState('')
	const [downloadingAdvanceId, setDownloadingAdvanceId] = useState('')
	const selectedBranch = branches.find((branch) => branch.branch_id === selectedBranchId)
	const payrollFrequency = normalizePayrollFrequency(branchFrequencies[selectedBranchId])
	const periodWord = payrollFrequency === 'semi_monthly' ? 'period' : 'week'
	const payrollWeeks = useMemo(
		() => getPayrollPeriodsForFrequency(selectedMonth, payrollFrequency),
		[selectedMonth, payrollFrequency]
	)
	const employees = useMemo(() => directoryEmployees
		.filter((employee) =>
			employee.branch_id === selectedBranchId
			&& employee.employment_status === 'active'
		)
		.map((employee) => ({
			id: employee.employee_code,
			name: employee.employee_name
		})), [directoryEmployees, selectedBranchId])
	const selectedEmployeeCode = employees.some((employee) => employee.id === employeeCode)
		? employeeCode
		: employees[0]?.id ?? ''
	const visibleAdvances = useMemo(() => {
		if (advanceStatusFilter === 'all') return advances
		return advances.filter((advance) => (
			advanceStatusFilter === 'paid'
				? Number(advance.balance) <= 0
				: Number(advance.balance) > 0
		))
	}, [advanceStatusFilter, advances])

	const fetchData = useCallback(async (branchId, monthKey) => {
		const [year, month] = monthKey.split('-').map(Number)
		const periodStart = getLocalDateKey(new Date(year, month - 1, 1))
		const periodEnd = getLocalDateKey(new Date(year, month, 0))
		const [advancesResult, paymentsResult] = await Promise.all([
			readOnly
				? listGuestCashAdvanceLoans(sessionToken, branchId)
				: listTafiAdminCashAdvanceLoans(sessionToken, branchId),
			readOnly
				? listGuestCashAdvancePayments(sessionToken, branchId, periodStart, periodEnd)
				: listTafiAdminCashAdvancePayments(sessionToken, branchId, periodStart, periodEnd)
		])

		return {
			advances: advancesResult.data ?? [],
			payments: paymentsResult.data ?? [],
			error: advancesResult.error ?? paymentsResult.error
		}
	}, [sessionToken, readOnly])

	useEffect(() => {
		let isCurrent = true

		const loadDirectory = async () => {
			if (!sessionToken) {
				setError(`Your ${readOnly ? 'Guest' : 'TAFI Admin'} login session is missing. Sign out and sign in again.`)
				setIsLoadingDirectory(false)
				setStatus('error')
				return
			}

			const [branchesResult, employeesResult, settingsResult] = await Promise.all([
				readOnly
					? listGuestEmployeeBranches(sessionToken)
					: listTafiAdminBranches(sessionToken),
				readOnly
					? Promise.resolve({ data: [], error: null })
					: listTafiAdminEmployees(sessionToken),
				readOnly
					? listGuestBranchPayrollSettings(sessionToken)
					: listTafiAdminBranchPayrollSettings(sessionToken)
			])
			if (!isCurrent) return

			if (branchesResult.error || employeesResult.error || settingsResult.error) {
				setError(
					[branchesResult.error?.message, employeesResult.error?.message, settingsResult.error?.message]
						.filter(Boolean)
						.join(' ')
				)
				setIsLoadingDirectory(false)
				setStatus('error')
				return
			}

			const loadedBranches = branchesResult.data ?? []
			setBranches(loadedBranches)
			setBranchFrequencies(Object.fromEntries(
				(settingsResult.data ?? []).map((setting) => [setting.branch_id, setting.payroll_frequency])
			))
			setDirectoryEmployees(employeesResult.data ?? [])
			setSelectedBranchId((currentBranchId) =>
				loadedBranches.some((branch) => branch.branch_id === currentBranchId)
					? currentBranchId
					: loadedBranches[0]?.branch_id ?? ''
			)
			setError('')
			if (loadedBranches.length === 0) setStatus('ready')
			setIsLoadingDirectory(false)
		}

		loadDirectory()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, readOnly])

	useEffect(() => {
		if (!sessionToken || !selectedBranchId) return undefined

		let isCurrent = true
		const loadAdvances = async () => {
			const result = await fetchData(selectedBranchId, selectedMonth)
			if (!isCurrent) return
			if (result.error) {
				setError(result.error.message)
				setStatus('error')
				return
			}

			setAdvances(result.advances)
			setWeeklyDeductions(Object.fromEntries(
				result.payments.map((payment) => [
					getPaymentKey(payment.advance_id, payment.period_start),
					String(payment.amount)
				])
			))
			setError('')
			setStatus('ready')
		}

		loadAdvances()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, selectedBranchId, selectedMonth, fetchData])

	const refreshData = async () => {
		const result = await fetchData(selectedBranchId, selectedMonth)
		if (result.error) {
			setError(`Saved, but the cash advance monitor could not refresh: ${result.error.message}`)
			setStatus('error')
			return false
		}

		setAdvances(result.advances)
		setWeeklyDeductions(Object.fromEntries(
			result.payments.map((payment) => [
				getPaymentKey(payment.advance_id, payment.period_start),
				String(payment.amount)
			])
		))
		setError('')
		return true
	}

	const handleCreateAdvance = async (event) => {
		event.preventDefault()
		setError('')
		setMessage('')

		const amount = Number(advanceAmount)
		if (!sessionToken || !selectedBranchId || !selectedEmployeeCode || !advanceDate
			|| !Number.isFinite(amount) || amount <= 0) {
			setError('Choose a branch and employee, enter the cash advance date, and enter an amount greater than zero.')
			return
		}

		setIsSaving(true)
		const { error: saveError } = await createTafiAdminCashAdvanceLoan(sessionToken, selectedBranchId, {
			employeeCode: selectedEmployeeCode,
			advanceDate,
			advanceAmount: amount
		})
		if (saveError) {
			setError(saveError.message)
			setIsSaving(false)
			return
		}

		setAdvanceAmount('')
		setStatus('loading')
		const refreshed = await refreshData()
		if (refreshed) {
			setMessage(`Cash advance saved. Enter each ${periodWord}’s repayment in the monitoring table.`)
			setStatus('ready')
		}
		setIsSaving(false)
	}

	const saveWeeklyDeductions = async (advance) => {
		setError('')
		setMessage('')
		const deductions = payrollWeeks.map((week) => {
			const rawAmount = weeklyDeductions[getPaymentKey(advance.id, week.startDate)] ?? ''
			return {
				periodStart: week.startDate,
				periodEnd: week.endDate,
				amount: rawAmount.trim() === '' ? 0 : Number(rawAmount)
			}
		})
		if (deductions.some(({ amount }) => !Number.isFinite(amount) || amount < 0)) {
			setError(`Enter valid non-negative ${periodWord} amounts for ${advance.employee_name}.`)
			return
		}

		setSavingAdvanceId(advance.id)
		const { error: saveError } = await saveTafiAdminCashAdvanceWeeklyDeductions(
			sessionToken,
			selectedBranchId,
			advance.id,
			deductions
		)
		if (saveError) {
			setError(`Could not save ${periodWord} deductions for ${advance.employee_name}: ${saveError.message}`)
			setSavingAdvanceId('')
			return
		}

		const refreshed = await refreshData()
		if (refreshed) setMessage(`${periodWord === 'week' ? 'Weekly' : 'Period'} deductions saved for ${advance.employee_name}.`)
		setSavingAdvanceId('')
	}

	const saveAdvanceCorrection = async () => {
		if (!editingAdvance || savingAdvanceId) return
		const amount = Number(editingAdvance.amount)
		if (!editingAdvance.date || editingAdvance.amount.trim() === '' || !Number.isFinite(amount) || amount <= 0) {
			setError('Enter the cash advance date and an amount greater than zero.')
			return
		}

		setError('')
		setMessage('')
		setSavingAdvanceId(editingAdvance.id)
		const { error: saveError } = await updateTafiAdminCashAdvanceLoan(sessionToken, selectedBranchId, editingAdvance.id, {
			advanceDate: editingAdvance.date,
			advanceAmount: amount
		})
		if (saveError) {
			setError(`Could not update the cash advance: ${saveError.message}`)
			setSavingAdvanceId('')
			return
		}

		const refreshed = await refreshData()
		if (refreshed) setMessage(`Cash advance updated for ${editingAdvance.employeeName}.`)
		setEditingAdvance(null)
		setSavingAdvanceId('')
	}

	const deleteAdvance = async (advance) => {
		if (savingAdvanceId || isSaving) return
		if (!await confirm({
			title: 'Delete this cash advance?',
			message: `Delete ${advance.employee_name}’s ${formatCurrency(advance.advance_amount)} cash advance from ${formatDate(advance.advance_date)}? Its ${formatCurrency(advance.amount_paid)} of repayments are removed from every payroll period. This cannot be undone.`,
			confirmLabel: 'Delete'
		})) return

		setError('')
		setMessage('')
		setSavingAdvanceId(advance.id)
		const { error: deleteError } = await deleteTafiAdminCashAdvanceLoan(sessionToken, selectedBranchId, advance.id)
		if (deleteError) {
			setError(`Could not delete the cash advance: ${deleteError.message}`)
			setSavingAdvanceId('')
			return
		}

		const refreshed = await refreshData()
		if (refreshed) setMessage(`Cash advance for ${advance.employee_name} deleted.`)
		setSavingAdvanceId('')
	}

	// Cash Advance Form (PDF) for a paid or unpaid cash advance. A cash advance that came from an
	// employee request downloads that signed form; one entered here gets the same form filled in
	// from the cash advance, with every repayment so far.
	const downloadCaForm = async (advance) => {
		if (downloadingAdvanceId) return
		setError('')
		setDownloadingAdvanceId(advance.id)
		try {
			let requestForm = null
			if (!readOnly) {
				try {
					const requests = await workflowApi.listCashAdvances({ branchId: selectedBranchId })
					const request = (requests ?? []).find((entry) => entry.loan_id === advance.id)
					if (request) requestForm = await workflowApi.getCashAdvanceForm(request.id)
				} catch (lookupError) {
					console.error('Unable to load the cash advance request form.', lookupError)
				}
			}
			if (requestForm) {
				await downloadCashAdvanceForm(requestForm)
				return
			}

			const { data, error: paymentsError } = readOnly
				? await listGuestCashAdvancePayments(sessionToken, selectedBranchId)
				: await listTafiAdminCashAdvancePayments(sessionToken, selectedBranchId)
			if (paymentsError) throw paymentsError
			await downloadCashAdvanceForm({
				payee: advance.employee_name,
				employee_name: advance.employee_name,
				employee_code: advance.employee_code,
				branch_name: selectedBranch?.branch_name ?? '',
				department: selectedBranch?.branch_name ?? '',
				advance_date: advance.advance_date,
				release_date: advance.advance_date,
				amount: advance.advance_amount,
				loan_amount: advance.advance_amount,
				status: 'approved',
				payments: (data ?? [])
					.filter((payment) => payment.advance_id === advance.id && Number(payment.amount) > 0)
					.sort((a, b) => String(a.period_start).localeCompare(String(b.period_start)))
			})
		} catch (downloadError) {
			setError(`Could not download the CA form for ${advance.employee_name}: ${downloadError.message}`)
		} finally {
			setDownloadingAdvanceId('')
		}
	}

	const monthLabel = new Date(`${selectedMonth}-01T12:00:00`).toLocaleDateString(undefined, {
		month: 'long',
		year: 'numeric'
	})

	return (
		<section className="branch-cash-advance-page">
			<header className="branch-cash-advance-header">
				<div>
					<p className="employee-info-eyebrow">{selectedBranch?.branch_name ?? 'TAFI Admin'}</p>
					<h3>{noWrites ? 'Cash Advance' : 'TAFI Cash Advance'}</h3>
					<p className="employee-info-description">
						{noWrites
							? `Review employee cash advances, ${getPayrollFrequencyLabel(payrollFrequency).toLowerCase()} repayments, and remaining balances.`
							: `Track each employee’s cash advance and enter a partial deduction for each payroll ${periodWord} until the balance is paid. Use the edit and delete buttons to correct a wrong cash advance.`}
					</p>
				</div>
				<label className="tafi-attendance-branch-select tafi-cash-advance-branch-select">
					<span>Branch</span>
					<select
						value={selectedBranchId}
						disabled={isLoadingDirectory || branches.length === 0 || isSaving || Boolean(savingAdvanceId)}
						onChange={(event) => {
							setSelectedBranchId(event.target.value)
							setEmployeeCode('')
							setEditingAdvance(null)
							setError('')
							setMessage('')
							setStatus('loading')
						}}
					>
						{branches.length === 0 && <option value="">No branches available</option>}
						{branches.map((branch) => (
							<option key={branch.branch_id} value={branch.branch_id}>
								{branch.branch_name}
							</option>
						))}
					</select>
				</label>
			</header>

			{!noWrites && <form className="cash-advance-form fm-theme fm-card" onSubmit={handleCreateAdvance}>
				<label>
					<span>Employee</span>
					<select
						value={selectedEmployeeCode}
						onChange={(event) => setEmployeeCode(event.target.value)}
						required
						disabled={status !== 'ready' || employees.length === 0}
					>
						{employees.length === 0 && <option value="">No employees available</option>}
						{employees.map((employee) => (
							<option key={employee.id} value={employee.id}>{employee.name} · {employee.id}</option>
						))}
					</select>
				</label>
				<label>
					<span>Date cash advance</span>
					<input
						type="date"
						value={advanceDate}
						onChange={(event) => setAdvanceDate(event.target.value)}
						required
					/>
				</label>
				<label>
					<span>Cash advance amount (PHP)</span>
					<input
						type="number"
						min="0.01"
						step="0.01"
						value={advanceAmount}
						onChange={(event) => setAdvanceAmount(event.target.value)}
						required
					/>
				</label>
				<button type="submit" disabled={isSaving || status !== 'ready' || !selectedBranchId || employees.length === 0}>
					{isSaving ? 'Saving…' : 'Save cash advance'}
				</button>
			</form>}

			{(isLoadingDirectory || status === 'loading') && (
				<p className="cash-advance-message" role="status">Loading {readOnly ? 'cash advance records' : 'employees and cash advance monitoring'}…</p>
			)}
			{error && <p className="cash-advance-message error" role="alert">{error}</p>}
			{message && <p className="cash-advance-message" role="status">{message}</p>}

			<div className="cash-advance-history-heading cash-advance-monitor-heading">
				<div>
					<h4>Cash advance repayment monitoring</h4>
					<p>{noWrites
						? 'Review each employee’s repayment schedule for the selected month.'
						: `Enter each ${periodWord}’s amount, then save that employee’s deduction schedule. Repayments stay editable after the balance is paid so mistakes can be corrected.`}</p>
				</div>
				<div className="cash-advance-monitor-filters">
					<label className="cash-advance-month-control">
						<span>Payment status</span>
						<select
							value={advanceStatusFilter}
							onChange={(event) => setAdvanceStatusFilter(event.target.value)}
						>
							<option value="unpaid">Unpaid</option>
							<option value="paid">Paid</option>
							<option value="all">All</option>
						</select>
					</label>
					<label className="cash-advance-month-control">
						<span>Monitoring month</span>
						<input
							type="month"
							value={selectedMonth}
							required
							disabled={isSaving || Boolean(savingAdvanceId)}
							onChange={(event) => {
								if (!event.target.value) return
								setSelectedMonth(event.target.value)
								setMessage('')
								setError('')
								setStatus('loading')
							}}
						/>
					</label>
				</div>
			</div>
			<div className="cash-advance-table-wrap" role="region" aria-label="Cash advance repayment monitoring" tabIndex="0">
				<table className="cash-advance-table cash-advance-monitor-table">
					<thead>
						<tr>
							<th>Employee name</th>
							<th>Date cash advance</th>
							<th>Cash advance amount</th>
							{payrollWeeks.map((week) => (
								<th key={week.startDate}>
									{week.label}
									<small>{formatDate(week.startDate)}–{formatDate(week.endDate)}</small>
								</th>
							))}
							<th>Total deducted</th>
							<th>Remaining balance</th>
							<th>Status</th>
							{!noWrites && <th>Action</th>}
						</tr>
					</thead>
					<tbody>
						{visibleAdvances.map((advance) => (
							<tr key={advance.id}>
								<td>
									<strong>{advance.employee_name}</strong>
									<span className="payroll-employee-id">{advance.employee_code}</span>
								</td>
								{editingAdvance?.id === advance.id ? (
									<>
										<td>
											<input
												className="cash-advance-week-input"
												type="date"
												value={editingAdvance.date}
												onChange={(event) => setEditingAdvance((current) => ({ ...current, date: event.target.value }))}
												aria-label={`Cash advance date for ${advance.employee_name}`}
												disabled={Boolean(savingAdvanceId)}
											/>
										</td>
										<td>
											<input
												className="cash-advance-week-input"
												type="number"
												min={Number(advance.amount_paid) > 0 ? Number(advance.amount_paid) : 0.01}
												step="0.01"
												value={editingAdvance.amount}
												onChange={(event) => setEditingAdvance((current) => ({ ...current, amount: event.target.value }))}
												aria-label={`Cash advance amount for ${advance.employee_name}`}
												disabled={Boolean(savingAdvanceId)}
											/>
										</td>
									</>
								) : (
									<>
										<td>{formatDate(advance.advance_date)}</td>
										<td>{formatCurrency(advance.advance_amount)}</td>
									</>
								)}
								{payrollWeeks.map((week) => {
									const key = getPaymentKey(advance.id, week.startDate)
									return (
										<td key={week.startDate}>
											<input
												className="cash-advance-week-input"
												type="number"
												min="0"
												step="0.01"
												value={weeklyDeductions[key] ?? ''}
												readOnly={noWrites}
												onChange={(event) => setWeeklyDeductions((current) => ({
													...current,
													[key]: event.target.value
												}))}
												aria-label={`${week.label} cash advance deduction for ${advance.employee_name}`}
												disabled={(noWrites && Number(advance.balance) <= 0) || Boolean(savingAdvanceId)}
											/>
										</td>
									)
								})}
								<td>{formatCurrency(advance.amount_paid)}</td>
								<td>{formatCurrency(advance.balance)}</td>
								<td>
									<span className={`cash-advance-status ${Number(advance.balance) <= 0 ? 'paid' : 'unpaid'}`}>
										{Number(advance.balance) <= 0 ? 'Paid' : 'Unpaid'}
									</span>
									<button
										type="button"
										className="cash-advance-form-button"
										onClick={() => downloadCaForm(advance)}
										disabled={Boolean(downloadingAdvanceId)}
										title="Download the Cash Advance Form (PDF)"
									>
										<Download size={14} aria-hidden="true" />
										{downloadingAdvanceId === advance.id ? 'Preparing…' : 'CA Form'}
									</button>
								</td>
								{!noWrites && <td>
									<div className="other-deduction-row-actions">
										{editingAdvance?.id === advance.id ? (
											<>
												<button
													type="button"
													className="other-deduction-action-button edit"
													aria-label={`Save cash advance changes for ${advance.employee_name}`}
													title="Save changes"
													onClick={saveAdvanceCorrection}
													disabled={Boolean(savingAdvanceId)}
												>
													<Check size={16} aria-hidden="true" />
												</button>
												<button
													type="button"
													className="other-deduction-action-button delete"
													aria-label="Cancel editing"
													title="Cancel"
													onClick={() => setEditingAdvance(null)}
													disabled={Boolean(savingAdvanceId)}
												>
													<X size={16} aria-hidden="true" />
												</button>
											</>
										) : (
											<>
												<button
													type="button"
													className="cash-advance-save-button"
													onClick={() => saveWeeklyDeductions(advance)}
													disabled={status !== 'ready' || isSaving || Boolean(savingAdvanceId)}
												>
													{savingAdvanceId === advance.id ? 'Saving…' : `Save ${periodWord}s`}
												</button>
												<button
													type="button"
													className="other-deduction-action-button edit"
													aria-label={`Edit cash advance for ${advance.employee_name}`}
													title="Edit cash advance date or amount"
													onClick={() => setEditingAdvance({
														id: advance.id,
														employeeName: advance.employee_name,
														date: advance.advance_date,
														amount: String(advance.advance_amount)
													})}
													disabled={status !== 'ready' || isSaving || Boolean(savingAdvanceId)}
												>
													<Pencil size={16} aria-hidden="true" />
												</button>
												<button
													type="button"
													className="other-deduction-action-button delete"
													aria-label={`Delete cash advance for ${advance.employee_name}`}
													title="Delete cash advance"
													onClick={() => deleteAdvance(advance)}
													disabled={status !== 'ready' || isSaving || Boolean(savingAdvanceId)}
												>
													<Trash2 size={16} aria-hidden="true" />
												</button>
											</>
										)}
									</div>
								</td>}
							</tr>
						))}
						{status === 'ready' && visibleAdvances.length === 0 && (
							<tr>
								<td className="employee-empty-state" colSpan={6 + payrollWeeks.length + (noWrites ? 0 : 1)}>
									{advances.length === 0
										? 'No cash advances have been recorded.'
										: `No ${advanceStatusFilter} cash advances found.`}
								</td>
							</tr>
						)}
					</tbody>
				</table>
			</div>
			<p className="cash-advance-month-note">
				Showing {getPayrollFrequencyLabel(payrollFrequency).toLowerCase()} deductions for {monthLabel}. {noWrites
					? 'Choose a different month to review another month’s repayments.'
					: 'Choose a different month to review or update another month’s repayments.'}
			</p>
		</section>
	)
}
