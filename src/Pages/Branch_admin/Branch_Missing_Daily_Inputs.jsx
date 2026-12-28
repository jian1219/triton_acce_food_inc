import { useEffect, useMemo, useState } from 'react'
import {
	AlertTriangle,
	ArrowUpRight,
	CalendarDays,
	Camera,
	CheckCircle2,
	Moon,
	Receipt,
	Wallet,
	WalletCards
} from 'lucide-react'
import { cx } from '../../components/ui'
import { useConfirm } from '../../lib/ConfirmationContext'
import {
	listBranchMissingDailyInputs,
	listTafiAdminBranches,
	listTafiAdminMissingDailyInputs,
	markBranchDateNoOperation
} from '../../lib/supabase'

// `key` is the name the database returns; `tab` is the Branch Admin page that fixes it.
const dailySections = [
	{
		key: 'Attendance',
		label: 'Attendance',
		help: 'Time in / time out of the staff',
		tab: 'Attendance monitoring',
		icon: CalendarDays
	},
	{
		key: 'Cash Receipts Journal',
		label: 'Sales',
		help: 'Cash Receipts Journal',
		tab: 'Cash Receipts Journal',
		icon: Receipt
	},
	{
		key: 'Deposit',
		label: 'Bank deposit',
		help: 'Deposit of the day\'s sales',
		tab: 'Deposit',
		icon: Wallet
	},
	{
		key: 'Cash Disbursement Journal',
		label: 'Expenses',
		help: 'Cash Disbursement Journal',
		tab: 'Cash Disbursement Journal',
		icon: WalletCards
	},
	{
		key: 'Order slips',
		label: 'Order slips',
		help: 'Photos of the day\'s order slips',
		tab: null,
		hint: 'Upload in the Branch Admin phone app → Slips',
		icon: Camera
	}
]

const sectionByKey = Object.fromEntries(dailySections.map((section) => [section.key, section]))

function getManilaDateKey(date) {
	const parts = new Intl.DateTimeFormat('en', {
		timeZone: 'Asia/Manila',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(date)
	const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
	return `${values.year}-${values.month}-${values.day}`
}

function shiftDate(dateKey, dayOffset) {
	const date = new Date(`${dateKey}T00:00:00Z`)
	date.setUTCDate(date.getUTCDate() + dayOffset)
	return date.toISOString().slice(0, 10)
}

function formatDate(dateKey, options = { dateStyle: 'medium' }) {
	return new Intl.DateTimeFormat(undefined, {
		timeZone: 'Asia/Manila',
		...options
	}).format(new Date(`${dateKey}T12:00:00Z`))
}

function daysAgo(dateKey) {
	const today = getManilaDateKey(new Date())
	const days = Math.round((new Date(`${today}T00:00:00Z`) - new Date(`${dateKey}T00:00:00Z`)) / 86400000)
	if (days === 1) return 'Yesterday'
	return `${days} days ago`
}

function getLastThirtyCompletedDays() {
	const yesterday = shiftDate(getManilaDateKey(new Date()), -1)
	return {
		startDate: shiftDate(yesterday, -29),
		endDate: yesterday
	}
}

export default function BranchMissingDailyInputs({
	sessionToken,
	isTafiAdmin = false,
	onNavigate,
	onCountChange
}) {
	const confirm = useConfirm()
	const [dateRange] = useState(getLastThirtyCompletedDays)
	const [alerts, setAlerts] = useState([])
	const [branches, setBranches] = useState([])
	const [selectedBranchId, setSelectedBranchId] = useState('')
	const [isLoadingBranches, setIsLoadingBranches] = useState(isTafiAdmin)
	const [branchError, setBranchError] = useState('')
	const [isLoading, setIsLoading] = useState(true)
	const [loadingError, setLoadingError] = useState('')
	const [actionError, setActionError] = useState('')
	const [actionNotice, setActionNotice] = useState('')
	const [savingDate, setSavingDate] = useState('')
	const [sectionFilter, setSectionFilter] = useState('')

	useEffect(() => {
		if (!isTafiAdmin) return undefined

		let isCurrent = true
		const loadBranches = async () => {
			setIsLoadingBranches(true)
			setBranchError('')
			if (!sessionToken) {
				setBranches([])
				setSelectedBranchId('')
				setBranchError('TAFI Admin session is unavailable. Please sign in again.')
				setIsLoadingBranches(false)
				return
			}

			const { data, error } = await listTafiAdminBranches(sessionToken)
			if (!isCurrent) return
			setIsLoadingBranches(false)
			if (error) {
				setBranches([])
				setSelectedBranchId('')
				setBranchError(error.message)
				return
			}

			const branchList = (data ?? []).filter((branch) => (
				String(branch.branch_name ?? '').trim() !== 'TAFI - HO'
			))
			setBranches(branchList)
			setSelectedBranchId((current) => (
				branchList.some((branch) => branch.branch_id === current)
					? current
					: branchList[0]?.branch_id ?? ''
			))
		}

		void loadBranches()
		return () => {
			isCurrent = false
		}
	}, [isTafiAdmin, sessionToken])

	useEffect(() => {
		let isCurrent = true

		const loadAlerts = async () => {
			setIsLoading(true)
			setLoadingError('')
			if (!sessionToken) {
				setAlerts([])
				setLoadingError(`${isTafiAdmin ? 'TAFI Admin' : 'Branch Admin'} session is unavailable. Please sign in again.`)
				setIsLoading(false)
				return
			}

			const { data, error } = isTafiAdmin
				? await listTafiAdminMissingDailyInputs(sessionToken, dateRange.startDate, dateRange.endDate)
				: await listBranchMissingDailyInputs(sessionToken, dateRange.startDate, dateRange.endDate)
			if (!isCurrent) return

			setIsLoading(false)
			if (error) {
				setAlerts([])
				setLoadingError(error.message)
				return
			}

			setAlerts(data ?? [])
		}

		void loadAlerts()
		return () => {
			isCurrent = false
		}
	}, [dateRange, isTafiAdmin, sessionToken])

	const branchAlerts = useMemo(() => (
		isTafiAdmin ? alerts.filter((alert) => alert.branch_id === selectedBranchId) : alerts
	), [alerts, isTafiAdmin, selectedBranchId])
	const sectionCounts = useMemo(() => {
		const counts = Object.fromEntries(dailySections.map((section) => [section.key, 0]))
		branchAlerts.forEach((alert) => {
			(alert.missing_inputs ?? []).forEach((key) => {
				counts[key] = (counts[key] ?? 0) + 1
			})
		})
		return counts
	}, [branchAlerts])
	const displayedAlerts = sectionFilter
		? branchAlerts.filter((alert) => (alert.missing_inputs ?? []).includes(sectionFilter))
		: branchAlerts
	const isChecking = isLoading || (isTafiAdmin && isLoadingBranches)
	const hasError = Boolean(loadingError || branchError)
	const dayCount = branchAlerts.length
	const isAllDone = !isChecking && !hasError && dayCount === 0

	useEffect(() => {
		onCountChange?.(isChecking || hasError ? null : dayCount)
	}, [dayCount, hasError, isChecking, onCountChange])

	const handleMarkNoOperation = async (alert) => {
		const confirmed = await confirm({
			title: 'Mark this day as closed?',
			message: `Only do this if the branch had NO operation on ${formatDate(alert.report_date, { dateStyle: 'full' })} (closed, holiday, etc.). If the branch was open, enter the missing records instead.`,
			confirmLabel: 'Yes, branch was closed'
		})
		if (!confirmed) return

		setSavingDate(alert.report_date)
		setActionError('')
		setActionNotice('')
		const { error } = await markBranchDateNoOperation(sessionToken, alert.report_date)
		setSavingDate('')
		if (error) {
			setActionError(error.message)
			return
		}

		setAlerts((current) => current.filter((entry) => (
			entry.branch_id !== alert.branch_id || entry.report_date !== alert.report_date
		)))
		setActionNotice(`${formatDate(alert.report_date)} is marked as closed / no operation.`)
	}

	return (
		<section
			id="branch-daily-check"
			data-part="branch-overview#daily"
			className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
			aria-labelledby="branch-missing-daily-inputs-heading"
		>
			<div
				className={cx(
					'flex flex-col gap-4 border-b px-5 py-5 sm:flex-row sm:items-center sm:px-6',
					isChecking || hasError
						? 'border-slate-200 bg-slate-50'
						: isAllDone
							? 'border-emerald-200 bg-emerald-50'
							: 'border-amber-200 bg-amber-50'
				)}
			>
				<span
					className={cx(
						'grid size-12 shrink-0 place-items-center rounded-xl',
						isChecking || hasError
							? 'bg-slate-200 text-slate-500'
							: isAllDone
								? 'bg-emerald-600 text-white'
								: 'bg-amber-500 text-white'
					)}
				>
					{isAllDone
						? <CheckCircle2 className="size-6" aria-hidden="true" />
						: <AlertTriangle className="size-6" aria-hidden="true" />}
				</span>
				<div className="min-w-0 flex-1">
					<p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Daily check · please read</p>
					<h2 id="branch-missing-daily-inputs-heading" className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
						{isChecking
							? 'Checking your daily records…'
							: hasError
								? 'The daily check could not load'
								: isAllDone
									? 'All caught up. Every day is complete.'
									: `${dayCount} ${dayCount === 1 ? 'day is' : 'days are'} missing records`}
					</h2>
					<p className="mt-1 text-sm text-slate-600">
						{isAllDone
							? `Attendance, sales, deposit, expenses and order slips are recorded for the last 30 days, through ${formatDate(dateRange.endDate)}.`
							: `Every day the branch is open needs Attendance, Sales, a Bank deposit, Expenses and Order slip photos (order slips are checked from Dec 20, 2026). These are the days from ${formatDate(dateRange.startDate)} to ${formatDate(dateRange.endDate)} that still have something missing.`}
					</p>
				</div>
			</div>

			<div className="space-y-5 px-5 py-5 sm:px-6">
				{isTafiAdmin && (
					<label className="block max-w-xs text-sm">
						<span className="mb-1 block font-medium text-slate-700">Branch</span>
						<select
							className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
							value={selectedBranchId}
							onChange={(event) => setSelectedBranchId(event.target.value)}
							disabled={isLoadingBranches || branches.length === 0 || Boolean(branchError)}
						>
							{isLoadingBranches && <option value="">Loading branches…</option>}
							{!isLoadingBranches && branches.length === 0 && <option value="">No branches available</option>}
							{branches.map((branch) => (
								<option key={branch.branch_id} value={branch.branch_id}>{branch.branch_name}</option>
							))}
						</select>
					</label>
				)}

				{branchError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{branchError}</p>}
				{loadingError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{loadingError}</p>}
				{actionError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{actionError}</p>}
				{actionNotice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{actionNotice}</p>}

				{!hasError && (
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
						{dailySections.map((section) => {
							const Icon = section.icon
							const count = sectionCounts[section.key] ?? 0
							const isSelected = sectionFilter === section.key
							return (
								<div
									key={section.key}
									className={cx(
										'flex flex-col rounded-xl border p-4 transition',
										isSelected ? 'border-amber-400 ring-2 ring-amber-200' : 'border-slate-200',
										!isChecking && count === 0 ? 'bg-emerald-50/50' : 'bg-white'
									)}
								>
									<div className="flex items-start gap-3">
										<span
											className={cx(
												'grid size-9 shrink-0 place-items-center rounded-lg',
												!isChecking && count === 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
											)}
										>
											<Icon className="size-[18px]" aria-hidden="true" />
										</span>
										<div className="min-w-0 flex-1">
											<p className="text-sm font-semibold text-slate-900">{section.label}</p>
											<p className="truncate text-xs text-slate-500">{section.help}</p>
										</div>
									</div>
									<p className="mt-3 text-sm">
										{isChecking ? (
											<span className="text-slate-400">Checking…</span>
										) : count === 0 ? (
											<span className="inline-flex items-center gap-1 font-medium text-emerald-700">
												<CheckCircle2 className="size-4" aria-hidden="true" /> Complete
											</span>
										) : (
											<span className="font-semibold text-amber-700">
												Missing on {count} {count === 1 ? 'day' : 'days'}
											</span>
										)}
									</p>
									{!isChecking && count > 0 && (
										<div className="mt-3 flex flex-wrap gap-2">
											<button
												type="button"
												onClick={() => setSectionFilter(isSelected ? '' : section.key)}
												className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
											>
												{isSelected ? 'Show all days' : 'Show the days'}
											</button>
											{section.hint && (
												<p className="w-full text-xs font-medium text-slate-600">{section.hint}</p>
											)}
											{onNavigate && section.tab && (
												<button
													type="button"
													onClick={() => onNavigate(section.tab)}
													className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700"
												>
													Enter now <ArrowUpRight className="size-3.5" aria-hidden="true" />
												</button>
											)}
										</div>
									)}
								</div>
							)
						})}
					</div>
				)}

				{!isChecking && !hasError && isTafiAdmin && branches.length === 0 && (
					<p className="text-sm text-slate-500">No branches are available.</p>
				)}

				{!isChecking && !hasError && displayedAlerts.length > 0 && (
					<div>
						<div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
							<h3 className="text-sm font-semibold text-slate-900">
								{sectionFilter
									? `Days missing ${sectionByKey[sectionFilter]?.label ?? sectionFilter}`
									: 'Days to complete'}
								<span className="ml-2 font-normal text-slate-500">newest first</span>
							</h3>
							{sectionFilter && (
								<button
									type="button"
									onClick={() => setSectionFilter('')}
									className="text-xs font-medium text-amber-700 hover:underline"
								>
									Show all days
								</button>
							)}
						</div>
						<ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
							{displayedAlerts.map((alert) => (
								<li
									key={`${alert.branch_id}-${alert.report_date}`}
									className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center"
								>
									<div className="w-44 shrink-0">
										<p className="text-sm font-semibold text-slate-900">
											{formatDate(alert.report_date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
										</p>
										<p className="text-xs text-slate-500">{daysAgo(alert.report_date)}</p>
									</div>
									<div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
										<span className="text-xs font-medium text-slate-500">Missing:</span>
										{(alert.missing_inputs ?? []).map((key) => {
											const section = sectionByKey[key]
											const label = section?.label ?? key
											return onNavigate && section?.tab ? (
												<button
													key={key}
													type="button"
													onClick={() => onNavigate(section.tab)}
													title={`Open ${section.help}`}
													className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-200"
												>
													{label} <ArrowUpRight className="size-3" aria-hidden="true" />
												</button>
											) : (
												<span key={key} title={section?.hint} className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
													{label}
												</span>
											)
										})}
									</div>
									{!isTafiAdmin && (
										<button
											type="button"
											className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 md:self-auto"
											aria-label={`Mark ${formatDate(alert.report_date)} as closed with no operation`}
											disabled={Boolean(savingDate)}
											onClick={() => handleMarkNoOperation(alert)}
										>
											<Moon className="size-3.5" aria-hidden="true" />
											{savingDate === alert.report_date ? 'Saving…' : 'Branch was closed'}
										</button>
									)}
								</li>
							))}
						</ul>
						{!isTafiAdmin && (
							<p className="mt-2 text-xs text-slate-500">
								Use <strong>Branch was closed</strong> only for days with no operation. If the branch was open, tap a missing item to enter it. Order slip photos are uploaded from the Branch Admin phone app.
							</p>
						)}
					</div>
				)}
			</div>
		</section>
	)
}
