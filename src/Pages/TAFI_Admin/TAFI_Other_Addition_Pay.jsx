import { useShownTab } from '../../lib/hiddenSections'
import { useEffect, useMemo, useState } from 'react'
import { mergeOvertimeHours } from '../../lib/faceOvertime'
import { LIVE, useLiveRefresh } from '../../lib/liveUpdates'
import { useConfirm } from '../../lib/ConfirmationContext'
import { Pencil, Trash2 } from 'lucide-react'
import {
	deleteTafiAdminHolidayPay,
	deleteTafiAdminOvertimeHours,
	listTafiAdminBranches,
	listTafiAdminBranchPayrollSettings,
	listTafiAdminEmployees,
	listTafiAdminHolidayPay,
	listTafiAdminHolidayPayRules,
	listTafiAdminOvertimeHistory,
	listTafiAdminPayrollAdditions,
	saveTafiAdminHolidayPay,
	saveTafiAdminOvertimeHours,
	saveTafiAdminPayrollAddition
} from '../../lib/supabase'
import { getLocalDateKey } from '../Branch_admin/branchAttendanceRecords'
import {
	getPayrollFrequencyLabel,
	getPayrollPeriodDates,
	getPayrollPeriodsForFrequency,
	normalizePayrollFrequency
} from '../../lib/payrollPeriods'

const additionTypes = [
	{ key: 'holiday_regular_pay', label: 'Holiday Regular Pay' },
	{ key: 'overtime_pay', label: 'Overtime Pay' },
	{ key: 'special_nonworking_holiday', label: 'Special Non-working Holiday' }
]
const employeeClassifications = ['Regular', 'Probationary', 'Trainee', 'OnCall']
const defaultHolidayClassifications = ['Regular', 'Probationary']

const now = new Date()
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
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
const formatWeekdayDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
	month: 'short',
	day: 'numeric',
	year: 'numeric',
	weekday: 'long'
})
const getPayrollWeeks = (monthKey, frequency) => getPayrollPeriodsForFrequency(monthKey, frequency)
const getAdditionKey = (branchId, employeeCode, periodStart, additionType) =>
	`${branchId}:${employeeCode}:${periodStart}:${additionType}`
const getOvertimeKey = (branchId, employeeCode, date) => `${branchId}:${employeeCode}:${date}`

export default function TafiOtherAdditionPay({ sessionToken }) {
  const confirm = useConfirm()
	const [branches, setBranches] = useState([])
	const [branchFrequencies, setBranchFrequencies] = useState({})
	const [employees, setEmployees] = useState([])
	const [selectedBranchId, setSelectedBranchId] = useState('')
	const [employeeCode, setEmployeeCode] = useState('')
	const [additions, setAdditions] = useState([])
	const [overtimeEntries, setOvertimeEntries] = useState([])
	const [holidayEntries, setHolidayEntries] = useState([])
	const [holidayRules, setHolidayRules] = useState([])
	const [amounts, setAmounts] = useState({})
	const [overtimeHours, setOvertimeHours] = useState({})
	const [holidayDrafts, setHolidayDrafts] = useState({})
	const [selectedMonth, setSelectedMonth] = useState(currentMonth)
	const [weekIndex, setWeekIndex] = useState(0)
	const [activeType, setActiveType] = useShownTab('tafi-additions', useState(additionTypes[0].key))
	const [holidayDate, setHolidayDate] = useState(() => getPayrollWeeks(currentMonth)[0]?.startDate ?? '')
	const [directoryStatus, setDirectoryStatus] = useState('loading')
	const [loadStatus, setLoadStatus] = useState('loading')
	const [isSaving, setIsSaving] = useState(false)
	const [deletingHolidayId, setDeletingHolidayId] = useState('')
	const [editingOvertimeKey, setEditingOvertimeKey] = useState('')
	const [reloadVersion, setReloadVersion] = useState(0)
	const [error, setError] = useState('')
	const [message, setMessage] = useState('')

	const payrollFrequency = normalizePayrollFrequency(branchFrequencies[selectedBranchId])
	const payrollWeeks = useMemo(
		() => getPayrollWeeks(selectedMonth, payrollFrequency),
		[selectedMonth, payrollFrequency]
	)
	const selectedWeek = payrollWeeks[weekIndex] ?? payrollWeeks[0]
	const selectedType = additionTypes.find((type) => type.key === activeType) ?? additionTypes[0]
	const selectedBranch = branches.find((branch) => branch.branch_id === selectedBranchId)
	const branchEmployees = useMemo(() => employees
		.filter((employee) => employee.branch_id === selectedBranchId && employee.employment_status === 'active')
		.map((employee) => ({
			code: employee.employee_code,
			name: employee.employee_name,
			classification: employee.employment_classification,
			dailyRate: Number(employee.daily_rate)
		})), [employees, selectedBranchId])
	const selectedEmployee = branchEmployees.find((employee) => employee.code === employeeCode)
	const isHolidayPayType = ['holiday_regular_pay', 'special_nonworking_holiday'].includes(activeType)
	const holidayDraftKey = `${selectedBranchId}:${activeType}:${holidayDate}`
	const savedHolidayRule = holidayRules.find((rule) =>
		rule.addition_type === activeType && rule.holiday_date === holidayDate
	)
	const holidayPercentage = holidayDrafts[holidayDraftKey]?.percentage
		?? (savedHolidayRule ? String(savedHolidayRule.percentage) : '100')
	const holidayClassifications = holidayDrafts[holidayDraftKey]?.classifications
		?? savedHolidayRule?.eligible_classifications
		?? defaultHolidayClassifications
	const eligibleHolidayEmployees = branchEmployees.filter((employee) =>
		holidayClassifications.includes(employee.classification)
	)
	const visibleHolidayEntries = holidayEntries.filter((entry) => entry.addition_type === activeType)
	const visibleAdditions = additions.filter((addition) => addition.addition_type === activeType)
	const visibleAmountKey = selectedWeek
		? getAdditionKey(selectedBranchId, employeeCode, selectedWeek.startDate, activeType)
		: ''
	const selectedMonthLabel = new Date(`${selectedMonth}-01T12:00:00`).toLocaleDateString(undefined, {
		month: 'long',
		year: 'numeric'
	})
	const estimatedHolidayTotal = eligibleHolidayEmployees.reduce((total, employee) =>
		total + Math.round((employee.dailyRate * Number(holidayPercentage) / 100) * 100) / 100, 0)
	const selectedWeekOvertime = getPayrollPeriodDates(selectedWeek).map((day) => ({
		...day,
		hours: overtimeHours[getOvertimeKey(selectedBranchId, employeeCode, day.date)] ?? ''
	}))
	const totalOvertimeHours = selectedWeekOvertime.reduce(
		(total, day) => total + (Number(day.hours) || 0),
		0
	)
	const overtimePay = selectedEmployee
		? Math.round((selectedEmployee.dailyRate / 8 * totalOvertimeHours) * 100) / 100
		: 0
	const overtimeHistoryGroups = overtimeEntries.reduce((groups, entry) => {
		const week = payrollWeeks.find((candidate) =>
			entry.overtime_date >= candidate.startDate && entry.overtime_date <= candidate.endDate
		)
		if (!week) return groups

		const key = `${entry.employee_code}:${week.startDate}`
		let group = groups.find((item) => item.key === key)
		if (!group) {
			group = {
				key,
				employeeName: entry.employee_name,
				employeeCode: entry.employee_code,
				week,
				entries: []
			}
			groups.push(group)
		}
		group.entries.push(entry)
		return groups
	}, []).map((group) => ({
		...group,
		entries: group.entries.sort((first, second) => first.overtime_date.localeCompare(second.overtime_date)),
		totalHours: group.entries.reduce((total, entry) => total + Number(entry.hours), 0)
	})).sort((first, second) =>
		second.week.startDate.localeCompare(first.week.startDate)
		|| first.employeeName.localeCompare(second.employeeName)
	)

	useEffect(() => {
		let isCurrent = true

		const loadDirectory = async () => {
			setDirectoryStatus('loading')
			if (!sessionToken) {
				setError('Your TAFI Admin session is missing. Sign in again to manage payroll additions.')
				setDirectoryStatus('error')
				setLoadStatus('error')
				return
			}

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
				setLoadStatus('error')
				return
			}

			const loadedBranches = branchesResult.data ?? []
			const loadedEmployees = employeesResult.data ?? []
			const defaultBranchId = loadedBranches[0]?.branch_id ?? ''
			setBranches(loadedBranches)
			setBranchFrequencies(Object.fromEntries(
				(settingsResult.data ?? []).map((setting) => [setting.branch_id, setting.payroll_frequency])
			))
			setEmployees(loadedEmployees)
			setSelectedBranchId(defaultBranchId)
			setEmployeeCode(loadedEmployees.find((employee) =>
				employee.branch_id === defaultBranchId && employee.employment_status === 'active'
			)?.employee_code ?? '')
			setDirectoryStatus('ready')
		}

		loadDirectory()
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	useEffect(() => {
		let isCurrent = true

		const loadMonthData = async () => {
			if (directoryStatus !== 'ready' || !selectedBranchId) {
				if (directoryStatus === 'ready' && !selectedBranchId) setLoadStatus('ready')
				return
			}

			const [year, month] = selectedMonth.split('-').map(Number)
			const periodStart = getLocalDateKey(new Date(year, month - 1, 1))
			const periodEnd = getLocalDateKey(new Date(year, month, 0))
			setLoadStatus('loading')
			setError('')
			if (activeType === 'overtime_pay') {
				const { data, error: loadError } = await listTafiAdminOvertimeHistory(
					sessionToken,
					selectedBranchId,
					periodStart,
					periodEnd
				)
				if (!isCurrent) return
				if (loadError) {
					setError(loadError.message)
					setLoadStatus('error')
					return
				}

				const loadedOvertime = data ?? []
				setOvertimeEntries(loadedOvertime)
				setOvertimeHours(Object.fromEntries(loadedOvertime.map((entry) => [
					getOvertimeKey(selectedBranchId, entry.employee_code, entry.overtime_date),
					String(entry.hours)
				])))
			} else if (['holiday_regular_pay', 'special_nonworking_holiday'].includes(activeType)) {
				const [holidayResult, holidayRuleResult] = await Promise.all([
					listTafiAdminHolidayPay(sessionToken, selectedBranchId, periodStart, periodEnd),
					listTafiAdminHolidayPayRules(sessionToken, selectedBranchId, periodStart, periodEnd)
				])
				if (!isCurrent) return
				const loadError = holidayResult.error ?? holidayRuleResult.error
				if (loadError) {
					setError(loadError.message)
					setLoadStatus('error')
					return
				}

				setHolidayEntries(holidayResult.data ?? [])
				setHolidayRules(holidayRuleResult.data ?? [])
			} else {
				const { data, error: loadError } = await listTafiAdminPayrollAdditions(
					sessionToken,
					selectedBranchId,
					periodStart,
					periodEnd
				)
				if (!isCurrent) return
				if (loadError) {
					setError(loadError.message)
					setLoadStatus('error')
					return
				}

				const loadedAdditions = data ?? []
				setAdditions(loadedAdditions)
				setAmounts(Object.fromEntries(loadedAdditions.map((addition) => [
					getAdditionKey(selectedBranchId, addition.employee_code, addition.period_start, addition.addition_type),
					String(addition.amount)
				])))
			}
			setLoadStatus('ready')
		}

		loadMonthData()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, selectedBranchId, selectedMonth, directoryStatus, reloadVersion, activeType])

	// Overtime from the face attendance adds hours by itself: show them without losing typed hours.
	useLiveRefresh(activeType === 'overtime_pay' && loadStatus === 'ready' && !isSaving ? [LIVE.overtime] : [], async () => {
		const [year, month] = selectedMonth.split('-').map(Number)
		const { data, error: loadError } = await listTafiAdminOvertimeHistory(
			sessionToken,
			selectedBranchId,
			getLocalDateKey(new Date(year, month - 1, 1)),
			getLocalDateKey(new Date(year, month, 0))
		)
		if (loadError) return
		const toHoursMap = (entries) => Object.fromEntries(entries.map((entry) => [
			getOvertimeKey(selectedBranchId, entry.employee_code, entry.overtime_date), String(entry.hours)
		]))
		setOvertimeHours((current) => mergeOvertimeHours(current, toHoursMap(overtimeEntries), toHoursMap(data ?? [])))
		setOvertimeEntries(data ?? [])
	})

	const saveAddition = async (event) => {
		event.preventDefault()
		setError('')
		setMessage('')
		const rawAmount = amounts[visibleAmountKey] ?? ''
		const amount = Number(rawAmount)
		if (!selectedBranchId || !employeeCode || !selectedWeek || rawAmount.trim() === ''
			|| !Number.isFinite(amount) || amount < 0) {
			setError('Choose an employee and payroll period, then enter an amount of zero or more.')
			return
		}

		setIsSaving(true)
		const { error: saveError } = await saveTafiAdminPayrollAddition(sessionToken, selectedBranchId, {
			employeeCode,
			periodStart: selectedWeek.startDate,
			periodEnd: selectedWeek.endDate,
			additionType: activeType,
			amount
		})
		setIsSaving(false)
		if (saveError) {
			setError(saveError.message)
			return
		}
		setMessage(`${selectedType.label} saved and included in the selected period’s payroll.`)
		setReloadVersion((version) => version + 1)
	}

	const saveOvertime = async (event) => {
		event.preventDefault()
		setError('')
		setMessage('')
		if (!selectedBranchId || !employeeCode || !selectedWeek || selectedWeekOvertime.length === 0) {
			setError('Choose an employee and payroll period before entering overtime hours.')
			return
		}
		const dailyHours = selectedWeekOvertime.map((day) => ({
			date: day.date,
			hours: day.hours.trim() === '' ? 0 : Number(day.hours)
		}))
		if (dailyHours.some((day) => !Number.isFinite(day.hours) || day.hours < 0 || day.hours > 24)) {
			setError('Enter valid overtime hours between 0 and 24 for each day.')
			return
		}

		setIsSaving(true)
		const { error: saveError } = await saveTafiAdminOvertimeHours(sessionToken, selectedBranchId, {
			employeeCode,
			periodStart: selectedWeek.startDate,
			periodEnd: selectedWeek.endDate,
			dailyHours
		})
		setIsSaving(false)
		if (saveError) {
			setError(saveError.message)
			return
		}
		setMessage(`${editingOvertimeKey ? 'Updated' : 'Saved'} ${totalOvertimeHours.toFixed(2)} overtime hours. ${formatCurrency(overtimePay)} will be included in the selected period’s payroll.`)
		setEditingOvertimeKey('')
		setReloadVersion((version) => version + 1)
	}

	const startEditingOvertime = (group) => {
		if (isSaving) return
		setEmployeeCode(group.employeeCode)
		setWeekIndex(group.week.index)
		setOvertimeHours((current) => ({
			...current,
			...Object.fromEntries(group.entries.map((entry) => [
				getOvertimeKey(selectedBranchId, group.employeeCode, entry.overtime_date),
				String(entry.hours)
			]))
		}))
		setEditingOvertimeKey(group.key)
		setError('')
		setMessage(`Editing overtime hours for ${group.employeeName}. Change the hours (enter 0 to remove a day), then save.`)
		window.scrollTo({ top: 0, behavior: 'smooth' })
	}

	const deleteOvertime = async (group) => {
		if (isSaving) return
		const periodLabel = `${formatDate(group.week.startDate)}–${formatDate(group.week.endDate)}`
		if (!await confirm({
			title: 'Delete these overtime hours?',
			message: `Delete all ${group.totalHours.toFixed(2)} overtime hours for ${group.employeeName} during ${periodLabel}? Their overtime pay for that period is removed from payroll.`,
			confirmLabel: 'Delete'
		})) return

		setError('')
		setMessage('')
		setIsSaving(true)
		const { error: deleteError } = await deleteTafiAdminOvertimeHours(sessionToken, selectedBranchId, {
			employeeCode: group.employeeCode,
			periodStart: group.week.startDate,
			periodEnd: group.week.endDate
		})
		setIsSaving(false)
		if (deleteError) {
			setError(deleteError.message)
			return
		}
		setOvertimeHours((current) => {
			const next = { ...current }
			group.entries.forEach((entry) => {
				delete next[getOvertimeKey(selectedBranchId, group.employeeCode, entry.overtime_date)]
			})
			return next
		})
		setEditingOvertimeKey((current) => current === group.key ? '' : current)
		setMessage(`Overtime hours for ${group.employeeName} during ${periodLabel} were deleted.`)
		setReloadVersion((version) => version + 1)
	}

	const saveHoliday = async (event) => {
		event.preventDefault()
		setError('')
		setMessage('')
		const percentage = Number(holidayPercentage)
		if (!selectedBranchId || !selectedWeek || !holidayDate
			|| holidayDate < selectedWeek.startDate || holidayDate > selectedWeek.endDate
			|| !Number.isFinite(percentage) || percentage < 0 || percentage > 1000) {
			setError('Choose a holiday date within the selected period and enter a percentage from 0 to 1000.')
			return
		}
		if (holidayClassifications.length === 0 || eligibleHolidayEmployees.length === 0) {
			setError('Select at least one classification with active employees for this holiday.')
			return
		}

		setIsSaving(true)
		const { error: saveError } = await saveTafiAdminHolidayPay(sessionToken, selectedBranchId, {
			periodStart: selectedWeek.startDate,
			periodEnd: selectedWeek.endDate,
			holidayDate,
			additionType: activeType,
			percentage,
			eligibleClassifications: holidayClassifications
		})
		setIsSaving(false)
		if (saveError) {
			setError(saveError.message)
			return
		}
		setHolidayDrafts((current) => {
			const next = { ...current }
			delete next[holidayDraftKey]
			return next
		})
		setMessage(activeType === 'special_nonworking_holiday'
			? `${selectedType.label} saved. Only employees marked Present or Present (Late) on the holiday date receive this pay.`
			: `${selectedType.label} saved for all active employees in the selected classifications.`)
		setReloadVersion((version) => version + 1)
	}

	const editHolidayPay = (entry) => {
		if (!isHolidayPayType || isSaving || deletingHolidayId) return
		const week = payrollWeeks.find((candidate) =>
			entry.holiday_date >= candidate.startDate && entry.holiday_date <= candidate.endDate
		)
		const rule = holidayRules.find((candidate) =>
			candidate.addition_type === activeType
				&& candidate.holiday_date === entry.holiday_date
		)
		if (!week || !rule) {
			setError('Could not load the saved holiday settings. Refresh the page and try again.')
			return
		}

		setError('')
		setWeekIndex(week.index)
		setHolidayDate(entry.holiday_date)
		setHolidayDrafts((current) => ({
			...current,
			[`${selectedBranchId}:${activeType}:${entry.holiday_date}`]: {
				percentage: String(rule.percentage),
				classifications: rule.eligible_classifications
			}
		}))
		setMessage(activeType === 'special_nonworking_holiday'
			? `Editing Special Non-working Holiday for ${formatDate(entry.holiday_date)}. Saving updates qualifying employees marked Present or Present (Late).`
			: `Editing Holiday Regular Pay for ${formatDate(entry.holiday_date)}. Saving updates pay for all employees in the selected classifications.`)
	}

	const deleteHolidayPay = async (entry) => {
		if (!isHolidayPayType || isSaving || deletingHolidayId) return
		const holidayPayType = additionTypes.find((type) => type.key === entry.addition_type)
		if (!holidayPayType) return
		if (!await confirm({
			title: 'Delete this holiday pay entry?',
			message: `Delete ${entry.employee_name}’s ${holidayPayType.label} of ${formatCurrency(Number(entry.amount))} for ${formatDate(entry.holiday_date)}? This cannot be undone.`,
			confirmLabel: 'Delete'
		})) return

		setError('')
		setMessage('')
		setDeletingHolidayId(entry.id)
		const { error: deleteError } = await deleteTafiAdminHolidayPay(sessionToken, entry.id)
		setDeletingHolidayId('')
		if (deleteError) {
			setError(deleteError.message)
			return
		}
		setMessage(`${entry.employee_name}’s ${holidayPayType.label} was deleted.`)
		setReloadVersion((version) => version + 1)
	}

	return (
		<section className="branch-other-deduction-page tafi-other-addition-page">
			<header className="branch-other-deduction-header tafi-other-addition-header">
				<div>
					<p className="employee-info-eyebrow">TAFI Admin</p>
					<h3>Other Addition Pay</h3>
					<p className="employee-info-description">
						Add holiday and overtime earnings to the selected branch’s payroll. This branch uses {getPayrollFrequencyLabel(payrollFrequency).toLowerCase()} payroll periods.
					</p>
				</div>
				<label className="tafi-attendance-branch-select">
					<span>Branch</span>
					<select
						value={selectedBranchId}
						onChange={(event) => {
							const branchId = event.target.value
							setSelectedBranchId(branchId)
							setWeekIndex(0)
							setEditingOvertimeKey('')
							setLoadStatus('loading')
							setEmployeeCode(employees.find((employee) =>
								employee.branch_id === branchId && employee.employment_status === 'active'
							)?.employee_code ?? '')
							setError('')
							setMessage('')
						}}
						disabled={directoryStatus !== 'ready' || branches.length === 0 || isSaving}
					>
						{branches.length === 0 && <option value="">No branches available</option>}
						{branches.map((branch) => (
							<option key={branch.branch_id} value={branch.branch_id}>{branch.branch_name}</option>
						))}
					</select>
				</label>
			</header>

			<div className="other-deduction-tabs" role="tablist" aria-label="Payroll addition type">
				{additionTypes.map((type) => (
					<button
						data-part={`tafi-additions#${type.key}`}
						key={type.key}
						type="button"
						role="tab"
						aria-selected={activeType === type.key}
						className={activeType === type.key ? 'active' : ''}
						onClick={() => {
							setActiveType(type.key)
							setLoadStatus('loading')
							if (['holiday_regular_pay', 'special_nonworking_holiday'].includes(type.key)) {
								setHolidayDate(selectedWeek?.startDate ?? '')
							}
							setError('')
							setMessage('')
						}}
					>
						{type.label}
					</button>
				))}
			</div>

			{directoryStatus === 'loading' && (
				<p className="other-deduction-message" role="status">Loading branches and employees…</p>
			)}
			{loadStatus === 'loading' && directoryStatus === 'ready' && (
				<p className="other-deduction-message" role="status">Loading payroll addition records…</p>
			)}
			{error && <p className="other-deduction-message error" role="alert">{error}</p>}
			{message && <p className="other-deduction-message" role="status">{message}</p>}

			<section data-write className="other-deduction-panel">
				<h4>{activeType === 'overtime_pay'
					? 'Enter daily overtime hours'
					: isHolidayPayType ? `Enter ${selectedType.label} percentage` : `Enter ${selectedType.label}`}</h4>
				<p className="other-deduction-help">
					{activeType === 'overtime_pay'
						? 'Enter hours worked each day. Overtime pay is calculated as daily rate ÷ 8 × total overtime hours.'
						: isHolidayPayType
							? `Choose the holiday date, percentage of daily rate, and eligible employee classifications.${activeType === 'special_nonworking_holiday' ? ' Only employees marked Present or Present (Late) on the holiday date receive pay.' : ''}`
							: 'Enter an amount to add to the selected employee’s payroll for this week.'}
				</p>
				<form
					className="other-deduction-form fm-theme fm-card"
					onSubmit={activeType === 'overtime_pay' ? saveOvertime : isHolidayPayType ? saveHoliday : saveAddition}
				>
					{!isHolidayPayType && (
						<label>
							<span>Employee</span>
							<select
								value={employeeCode}
								onChange={(event) => setEmployeeCode(event.target.value)}
								required
								disabled={loadStatus !== 'ready' || branchEmployees.length === 0 || isSaving}
							>
								{branchEmployees.length === 0 && <option value="">No active employees available</option>}
								{branchEmployees.map((employee) => (
									<option key={employee.code} value={employee.code}>{employee.name} · {employee.code}</option>
								))}
							</select>
						</label>
					)}
					<label>
						<span>Payroll period</span>
						<select
							value={weekIndex}
							onChange={(event) => {
								const nextWeek = payrollWeeks[Number(event.target.value)]
								setWeekIndex(Number(event.target.value))
								if (isHolidayPayType) setHolidayDate(nextWeek?.startDate ?? '')
							}}
							disabled={isSaving}
						>
							{payrollWeeks.map((week) => (
								<option key={week.startDate} value={week.index}>
									{week.label} · {formatDate(week.startDate)}–{formatDate(week.endDate)}
								</option>
							))}
						</select>
					</label>
					{isHolidayPayType ? (
						<>
							<label>
								<span>Holiday date</span>
								<input
									type="date"
									min={selectedWeek?.startDate}
									max={selectedWeek?.endDate}
									value={holidayDate}
									onChange={(event) => setHolidayDate(event.target.value)}
									required
								/>
							</label>
							<label>
								<span>Percentage of daily rate</span>
								<input
									type="number"
									min="0"
									max="1000"
									step="0.01"
									value={holidayPercentage}
									onChange={(event) => setHolidayDrafts((current) => ({
										...current,
										[holidayDraftKey]: {
											...current[holidayDraftKey],
											percentage: event.target.value
										}
									}))}
									required
								/>
							</label>
							<fieldset className="holiday-pay-eligibility">
								<legend>Eligible employee classifications</legend>
								<div className="holiday-pay-eligibility-options">
									{employeeClassifications.map((classification) => (
										<label key={classification}>
											<input
												type="checkbox"
												checked={holidayClassifications.includes(classification)}
												onChange={(event) => setHolidayDrafts((current) => {
													const classifications = current[holidayDraftKey]?.classifications
														?? savedHolidayRule?.eligible_classifications
														?? defaultHolidayClassifications
													return {
														...current,
														[holidayDraftKey]: {
															...current[holidayDraftKey],
															classifications: event.target.checked
																? [...classifications, classification]
																: classifications.filter((item) => item !== classification)
														}
													}
												})}
											/>
											{classification}
										</label>
									))}
								</div>
							</fieldset>
							<div className="holiday-pay-actions">
								<button
									type="submit"
									disabled={isSaving || loadStatus !== 'ready'
										|| eligibleHolidayEmployees.length === 0 || holidayClassifications.length === 0}
								>
									{isSaving ? 'Saving…' : `Save ${selectedType.label}`}
								</button>
								<div className="holiday-pay-summary">
									<strong>{eligibleHolidayEmployees.length}</strong>
									<span>{activeType === 'special_nonworking_holiday'
										? 'active employees in selected classifications; only those marked Present or Present (Late) qualify'
										: 'active employees in selected classifications'}</span>
									<strong>{formatCurrency(estimatedHolidayTotal)}</strong>
									<span>estimated total at {holidayPercentage || 0}% of daily rate before attendance is applied</span>
								</div>
							</div>
						</>
					) : activeType === 'overtime_pay' ? (
						<div className="overtime-hours-entry">
							{selectedWeekOvertime.map((day) => (
								<label key={day.date} className="overtime-hours-day">
									<span>{day.label} · {formatDate(day.date)}</span>
									<input
										type="number"
										min="0"
										max="24"
										step="0.25"
										value={day.hours}
										onChange={(event) => setOvertimeHours((current) => ({
											...current,
											[getOvertimeKey(selectedBranchId, employeeCode, day.date)]: event.target.value
										}))}
										disabled={loadStatus !== 'ready' || isSaving}
										placeholder="Hours"
									/>
								</label>
							))}
							<div className="overtime-hours-total">
								<span>Total hours</span><strong>{totalOvertimeHours.toFixed(2)}</strong>
								<span>Calculated overtime pay</span><strong>{formatCurrency(overtimePay)}</strong>
								{selectedEmployee && (
									<small>Daily rate {formatCurrency(selectedEmployee.dailyRate)} ÷ 8 × {totalOvertimeHours.toFixed(2)} hours</small>
								)}
							</div>
							<button type="submit" disabled={isSaving || loadStatus !== 'ready' || branchEmployees.length === 0}>
								{isSaving ? 'Saving…' : editingOvertimeKey ? 'Update overtime hours' : 'Save overtime hours'}
							</button>
							{editingOvertimeKey && (
								<button
									type="button"
									className="other-deduction-full-payment"
									disabled={isSaving}
									onClick={() => {
										setEditingOvertimeKey('')
										setMessage('')
									}}
								>
									Cancel edit
								</button>
							)}
						</div>
					) : (
						<>
							<label>
								<span>{selectedType.label} (PHP)</span>
								<input
									type="number"
									min="0"
									step="0.01"
									value={amounts[visibleAmountKey] ?? ''}
									onChange={(event) => setAmounts((current) => ({
										...current,
										[visibleAmountKey]: event.target.value
									}))}
									required
								/>
							</label>
							<button type="submit" disabled={isSaving || loadStatus !== 'ready' || branchEmployees.length === 0}>
								{isSaving ? 'Saving…' : `Save ${selectedType.label}`}
							</button>
						</>
					)}
				</form>
			</section>

			<div className="other-deduction-history-heading other-addition-history-heading">
				<div>
					<h4>{selectedType.label} history</h4>
					<p>Showing entries for {selectedMonthLabel}{selectedBranch ? ` · ${selectedBranch.branch_name}` : ''}.</p>
				</div>
				<label className="cash-advance-month-control">
					<span>Payroll month</span>
					<input
						type="month"
						value={selectedMonth}
						disabled={isSaving}
						onChange={(event) => {
							if (!event.target.value) return
							const nextWeeks = getPayrollWeeks(event.target.value, payrollFrequency)
							setSelectedMonth(event.target.value)
							setWeekIndex(0)
							setLoadStatus('loading')
							if (isHolidayPayType) setHolidayDate(nextWeeks[0]?.startDate ?? '')
							setMessage('')
							setError('')
						}}
					/>
				</label>
			</div>

			{isHolidayPayType ? (
				<div className="other-deduction-table-wrap" role="region" aria-label={`${selectedType.label} history`} tabIndex="0">
					<table className="other-deduction-table">
						<thead>
							<tr>
								<th>Employee</th><th>Holiday date</th><th>Percentage</th><th>Daily rate</th><th>Added pay</th><th data-write>Actions</th>
							</tr>
						</thead>
						<tbody>
							{visibleHolidayEntries.map((entry) => (
								<tr key={entry.id}>
									<td><strong>{entry.employee_name}</strong><span>{entry.employee_code}</span></td>
									<td>{formatDate(entry.holiday_date)}</td>
									<td>{Number(entry.percentage).toFixed(2)}%</td>
									<td>{formatCurrency(entry.daily_rate)}</td>
									<td>{formatCurrency(entry.amount)}</td>
									{isHolidayPayType ? (
										<td data-write>
											<div className="holiday-pay-row-actions">
												<button
													type="button"
													className="holiday-pay-edit-button"
													aria-label={`Edit ${selectedType.label} settings for ${formatDate(entry.holiday_date)}`}
													disabled={isSaving || Boolean(deletingHolidayId)}
													onClick={() => editHolidayPay(entry)}
												>
													<Pencil size={15} aria-hidden="true" />
												</button>
												<button
													type="button"
													className="holiday-pay-delete-button"
													aria-label={`${deletingHolidayId === entry.id ? 'Deleting' : 'Delete'} ${entry.employee_name}’s ${selectedType.label}`}
													title={deletingHolidayId === entry.id ? 'Deleting holiday pay' : 'Delete holiday pay'}
													disabled={isSaving || Boolean(deletingHolidayId)}
													onClick={() => deleteHolidayPay(entry)}
												>
													<Trash2 size={15} aria-hidden="true" />
												</button>
											</div>
										</td>
									) : null}
								</tr>
							))}
							{loadStatus === 'ready' && visibleHolidayEntries.length === 0 && (
								<tr><td className="employee-empty-state" colSpan="6">No {selectedType.label.toLowerCase()} entries for this month.</td></tr>
							)}
						</tbody>
					</table>
				</div>
			) : activeType === 'overtime_pay' ? (
				<div className="other-deduction-table-wrap" role="region" aria-label="Overtime hours history" tabIndex="0">
					<table className="other-deduction-table">
						<thead>
							<tr><th>Employee</th><th>Payroll period</th><th>Daily overtime hours</th><th>Total hours</th><th data-write>Actions</th></tr>
						</thead>
						<tbody>
							{overtimeHistoryGroups.map((group) => (
								<tr key={group.key}>
									<td><strong>{group.employeeName}</strong><span>{group.employeeCode}</span></td>
									<td>{formatWeekdayDate(group.week.startDate)} to {formatWeekdayDate(group.week.endDate)}</td>
									<td className="overtime-history-days">
										{group.entries.map((entry) => (
											<span key={entry.id}>
												{formatWeekdayDate(entry.overtime_date)}: {Number(entry.hours).toFixed(2)} hours
											</span>
										))}
									</td>
									<td>{group.totalHours.toFixed(2)} hours</td>
									<td data-write>
										<div className="overtime-history-row-actions">
											<button
												type="button"
												className="overtime-history-edit-button"
												onClick={() => startEditingOvertime(group)}
												disabled={isSaving || loadStatus !== 'ready'}
												aria-label={`Edit overtime hours for ${group.employeeName}`}
												title="Edit overtime hours"
											>
												<Pencil size={14} aria-hidden="true" />
											</button>
											<button
												type="button"
												className="overtime-history-delete-button"
												onClick={() => deleteOvertime(group)}
												disabled={isSaving || loadStatus !== 'ready'}
												aria-label={`Delete overtime hours for ${group.employeeName}`}
												title="Delete overtime hours"
											>
												<Trash2 size={14} aria-hidden="true" />
											</button>
										</div>
									</td>
								</tr>
							))}
							{loadStatus === 'ready' && overtimeHistoryGroups.length === 0 && (
								<tr><td className="employee-empty-state" colSpan="5">No overtime hours have been entered for this month.</td></tr>
							)}
						</tbody>
					</table>
				</div>
			) : (
				<div className="other-deduction-table-wrap" role="region" aria-label={`${selectedType.label} history`} tabIndex="0">
					<table className="other-deduction-table">
						<thead>
							<tr><th>Employee</th><th>Payroll period</th><th>Added amount</th><th>Last updated</th></tr>
						</thead>
						<tbody>
							{visibleAdditions.map((addition) => (
								<tr key={addition.id}>
									<td><strong>{addition.employee_name}</strong><span>{addition.employee_code}</span></td>
									<td>{formatDate(addition.period_start)}–{formatDate(addition.period_end)}</td>
									<td>{formatCurrency(addition.amount)}</td>
									<td>{formatDate(addition.updated_at.slice(0, 10))}</td>
								</tr>
							))}
							{loadStatus === 'ready' && visibleAdditions.length === 0 && (
								<tr><td className="employee-empty-state" colSpan="4">No {selectedType.label.toLowerCase()} entries for this month.</td></tr>
							)}
						</tbody>
					</table>
				</div>
			)}
		</section>
	)
}