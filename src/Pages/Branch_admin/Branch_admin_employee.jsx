import { useCallback, useEffect, useMemo, useState } from 'react'
import {
	ArrowLeft,
	Briefcase,
	Cake,
	ChevronRight,
	IdCard,
	Mail,
	MapPin,
	Phone,
	Search,
	ShieldCheck,
	User,
	Users
} from 'lucide-react'
import {
	getBranchAdminEmployeePhoto,
	listBranchAdminEmployeePhotoThumbs,
	listBranchAttendanceHistory
} from '../../lib/supabase'
import { getBranchEmployees } from './branchEmployees'
import { useEmployeePhotoThumbs } from '../../lib/employeePhotoThumbs'
import {
	getAttendanceDayValue,
	getAttendanceRemark,
	getLocalDateKey,
	hasEarnedMonthlyCredit
} from './branchAttendanceRecords'
import { recordLegend, statusCodeClassNames, statusCodes } from '../attendanceStatusDisplay'
import TafiEmployeeDocuments from '../TAFI_Admin/TAFI_Employee_Documents'

const currentDate = new Date()
const todayDateKey = getLocalDateKey(currentDate)
const currentMonthKey = todayDateKey.slice(0, 7)
const attendanceStatusDetails = {
	present: { label: '✓', description: 'Present', className: statusCodeClassNames[statusCodes.present] },
	present_late: { label: 'Late', description: 'Present (Late)', className: statusCodeClassNames[statusCodes.present_late] },
	half_day: { label: 'HD', description: 'Half day', className: statusCodeClassNames[statusCodes.half_day] },
	absent: { label: 'A', description: 'Absent', className: statusCodeClassNames[statusCodes.absent] },
	maternity_leave: { label: 'ML', description: 'Maternity leave', className: statusCodeClassNames[statusCodes.maternity_leave] },
	paternity_leave: { label: 'PL', description: 'Paternity leave', className: statusCodeClassNames[statusCodes.paternity_leave] },
	authorized_leave: { label: 'AL', description: 'Authorized leave', className: statusCodeClassNames[statusCodes.authorized_leave] },
	birthday_leave: { label: 'BL', description: 'Birthday leave', className: statusCodeClassNames[statusCodes.birthday_leave] },
	sick_leave: { label: 'SL', description: 'Sick leave', className: statusCodeClassNames[statusCodes.sick_leave] },
	emergency_leave: { label: 'EL', description: 'Emergency leave', className: statusCodeClassNames[statusCodes.emergency_leave] },
	vl_with_pay: { label: 'VLP', description: 'Vacation leave with pay', className: statusCodeClassNames[statusCodes.vl_with_pay] },
	vl_without_pay: { label: 'VLwP', description: 'Vacation leave without pay', className: statusCodeClassNames[statusCodes.vl_without_pay] },
	day_off: { label: 'DAY OFF', description: 'Day off', className: statusCodeClassNames[statusCodes.day_off] },
	not_marked: { label: '—', description: 'Not marked', className: '' }
}

const attendanceShiftDetails = [
	{ value: '9am-2pm | 6pm-9pm', label: '9am - 2pm | 6pm - 9pm' },
	{ value: '11am-4pm | 6pm-9pm', label: '11am - 4pm | 6pm - 9pm' },
	{ value: '1pm-9pm', label: '1pm - 9pm' }
]

const leaveAttendanceStatuses = new Set([
	'maternity_leave',
	'paternity_leave',
	'authorized_leave',
	'birthday_leave',
	'sick_leave',
	'emergency_leave',
	'vl_with_pay',
	'vl_without_pay'
])

const formatMonth = (monthKey) => {
	if (!monthKey) return ''
	return new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' })
		.format(new Date(`${monthKey}-01T12:00:00`))
}

const formatCurrency = (amount) => amount.toLocaleString('en-PH', {
	style: 'currency',
	currency: 'PHP',
	minimumFractionDigits: 2
})

const getAge = (birthday) => {
	if (!birthday) return '—'
	const birthDate = new Date(`${birthday}T00:00:00`)
	let age = currentDate.getFullYear() - birthDate.getFullYear()
	const birthdayHasPassed = currentDate.getMonth() > birthDate.getMonth()
		|| (currentDate.getMonth() === birthDate.getMonth() && currentDate.getDate() >= birthDate.getDate())
	if (!birthdayHasPassed) age -= 1
	return age
}

const getEmployeeProfile = (employee) => ({
	address: employee.address,
	placeOfBirth: employee.placeOfBirth,
	gender: employee.gender,
	civilStatus: employee.civilStatus,
	birthday: employee.birthday,
	email: employee.email,
	phone: employee.phone,
	emergencyContactName: employee.emergencyContactName,
	emergencyContactNumber: employee.emergencyContactNumber,
	emergencyContactRelationship: employee.emergencyContactRelationship,
	hireDate: employee.hireDate ?? '',
	probationaryDate: employee.probationaryDate ?? '',
	regularDate: employee.regularDate ?? '',
	tinNumber: employee.tinNumber,
	sssNumber: employee.sssNumber,
	pagibigNumber: employee.pagibigNumber,
	philhealthNumber: employee.philhealthNumber,
	employmentClassification: employee.employmentClassification
})

const formatBirthday = (birthday) => {
	if (!birthday) return 'Not provided'
	return new Intl.DateTimeFormat('en-PH', {
		year: 'numeric',
		month: 'long',
		day: 'numeric'
	}).format(new Date(`${birthday}T00:00:00`))
}

const calculateEarnedCredit = (employeeId, attendanceHistory) => {
	const presentDatesByMonth = new Map()

	attendanceHistory.forEach((record) => {
		if (
			record.employee_code !== employeeId
			|| !['present', 'present_late'].includes(record.status)
			|| typeof record.attendance_date !== 'string'
		) return

		const date = record.attendance_date
		const month = date.slice(0, 7)
		if (!presentDatesByMonth.has(month)) presentDatesByMonth.set(month, new Set())
		presentDatesByMonth.get(month).add(date)
	})

	const qualifyingMonths = [...presentDatesByMonth.entries()].filter(([month, dates]) =>
		hasEarnedMonthlyCredit(dates.size, month)
	).length
	return qualifyingMonths * 1.25
}


const statusTone = (label) => {
	const value = String(label ?? '').toLowerCase()
	if (value === 'present') return 'present'
	if (value.includes('late')) return 'late'
	if (value.includes('half')) return 'half'
	if (value === 'absent') return 'absent'
	if (value === 'day off') return 'off'
	if (value.includes('leave') || value.includes('vl ')) return 'leave'
	return 'none'
}

const statusFilters = [
	{ value: 'all', label: 'All' },
	{ value: 'present', label: 'Present' },
	{ value: 'late', label: 'Late' },
	{ value: 'absent', label: 'Absent' },
	{ value: 'leave', label: 'On leave' },
	{ value: 'none', label: 'Not marked' }
]

const avatarPalettes = ['is-amber', 'is-teal', 'is-rose', 'is-indigo', 'is-emerald', 'is-slate']

const getInitials = (name) => String(name ?? '')
	.split(/\s+/)
	.filter(Boolean)
	.slice(0, 2)
	.map((part) => part.charAt(0).toUpperCase())
	.join('') || '?'

const getAvatarPalette = (id) => {
	const hash = [...String(id ?? '')].reduce((total, character) => total + character.charCodeAt(0), 0)
	return avatarPalettes[hash % avatarPalettes.length]
}

function StatusPill({ label }) {
	return <span className={`bei-status is-${statusTone(label)}`}>{label}</span>
}

function InfoCard({ icon: Icon, title, children, className = '' }) {
	return (
		<section className={`bei-card ${className}`}>
			<header className="bei-card-head">
				<span className="bei-card-icon"><Icon size={16} aria-hidden="true" /></span>
				<h4>{title}</h4>
			</header>
			{children}
		</section>
	)
}

function InfoField({ label, value, icon: Icon, wide = false }) {
	const isEmpty = !value || value === 'Not provided' || value === 'Not specified' || value === '—'
	return (
		<div className={`bei-field${wide ? ' is-wide' : ''}`}>
			<dt>{Icon && <Icon size={13} aria-hidden="true" />}{label}</dt>
			<dd className={isEmpty ? 'is-empty' : ''}>{isEmpty ? 'Not provided' : value}</dd>
		</div>
	)
}

export default function BranchAdminEmployee({ branchName = 'Bansasi Branch', branchAdmin, readOnly = false }) {
	const [employees, setEmployees] = useState([])
	const [isLoading, setIsLoading] = useState(Boolean(branchAdmin?.session_token))
	const [attendanceHistoryState, setAttendanceHistoryState] = useState(null)
	const [searchTerm, setSearchTerm] = useState('')
	const [positionFilter, setPositionFilter] = useState('All positions')
	const [statusFilter, setStatusFilter] = useState('all')
	const [formError, setFormError] = useState('')
	const [selectedEmployeeId, setSelectedEmployeeId] = useState(null)
	const [attendanceMonth, setAttendanceMonth] = useState(currentMonthKey)
	const [employeePhotoState, setEmployeePhotoState] = useState(null)
	const [isEmployeePhotoExpanded, setIsEmployeePhotoExpanded] = useState(false)
	const sessionToken = branchAdmin?.session_token

	useEffect(() => {
		let isCurrent = true

		const loadEmployees = async () => {
			const { employees: loadedEmployees, error } = await getBranchEmployees(sessionToken)
			if (!isCurrent) return
			if (error) setFormError(error.message)
			else setEmployees(loadedEmployees)
			setIsLoading(false)
		}

		if (sessionToken) loadEmployees()

		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	useEffect(() => {
		let isCurrent = true

		const loadAttendanceHistory = async () => {
			const { data, error } = await listBranchAttendanceHistory(sessionToken)
			if (!isCurrent) return
			setAttendanceHistoryState({
				sessionToken,
				employeeId: selectedEmployeeId,
				records: data ?? [],
				error: error?.message ?? ''
			})
		}

		if (sessionToken) loadAttendanceHistory()

		return () => {
			isCurrent = false
		}
	}, [sessionToken, selectedEmployeeId])

	const hasCurrentAttendanceHistory = attendanceHistoryState?.sessionToken === sessionToken
		&& attendanceHistoryState?.employeeId === selectedEmployeeId
	const attendanceHistory = hasCurrentAttendanceHistory ? attendanceHistoryState.records : []
	const isLoadingAttendanceHistory = Boolean(sessionToken && !hasCurrentAttendanceHistory)
	const attendanceHistoryError = !sessionToken
		? 'Your login session is missing.'
		: hasCurrentAttendanceHistory ? attendanceHistoryState.error : ''

	const selectedEmployee = employees.find((employee) => employee.id === selectedEmployeeId)
	// Faces in the employee list (by employee code); reloads by itself when any photo changes.
	const loadPhotoThumbs = useCallback(() => listBranchAdminEmployeePhotoThumbs(sessionToken), [sessionToken])
	const photoThumbs = useEmployeePhotoThumbs(loadPhotoThumbs, 'employee_code', Boolean(sessionToken))
	const selectedPhotoVersion = selectedEmployee ? photoThumbs[selectedEmployee.id]?.updatedAt : null

	useEffect(() => {
		let isCurrent = true

		const loadEmployeePhoto = async () => {
			if (!sessionToken || !selectedEmployee) return
			setEmployeePhotoState({
				sessionToken,
				employeeId: selectedEmployee.id,
				imageUrl: '',
				error: ''
			})
			const { data, error } = await getBranchAdminEmployeePhoto(sessionToken, selectedEmployee.id)
			if (!isCurrent) return
			const photo = data?.[0]
			setEmployeePhotoState({
				sessionToken,
				employeeId: selectedEmployee.id,
				imageUrl: photo ? `data:${photo.content_type};base64,${photo.photo_base64}` : '',
				error: error?.message ?? ''
			})
		}

		loadEmployeePhoto()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, selectedEmployee, selectedPhotoVersion])

	const currentEmployeePhoto = employeePhotoState?.sessionToken === sessionToken
		&& employeePhotoState?.employeeId === selectedEmployee?.id
		? employeePhotoState
		: null

	useEffect(() => {
		if (!isEmployeePhotoExpanded) return undefined
		const closeOnEscape = (event) => {
			if (event.key === 'Escape') setIsEmployeePhotoExpanded(false)
		}
		document.addEventListener('keydown', closeOnEscape)
		return () => document.removeEventListener('keydown', closeOnEscape)
	}, [isEmployeePhotoExpanded])

	const positions = [...new Set(employees.map((employee) => employee.position))]
	const filteredEmployees = useMemo(() => {
		const normalizedSearch = searchTerm.trim().toLowerCase()

		return employees.filter((employee) => {
			const matchesSearch = `${employee.name} ${employee.id} ${employee.position}`
				.toLowerCase()
				.includes(normalizedSearch)
			const matchesPosition = positionFilter === 'All positions' || employee.position === positionFilter
			const tone = statusTone(employee.todayStatus)
			const matchesStatus = statusFilter === 'all'
				|| tone === statusFilter
				|| (statusFilter === 'present' && tone === 'half')
				|| (statusFilter === 'leave' && tone === 'off')
			return matchesSearch && matchesPosition && matchesStatus
		})
	}, [employees, searchTerm, positionFilter, statusFilter])

	const todayCounts = employees.reduce((counts, employee) => {
		const tone = statusTone(employee.todayStatus)
		if (tone === 'present' || tone === 'half') counts.present += 1
		else if (tone === 'late') counts.late += 1
		else if (tone === 'absent') counts.absent += 1
		else if (tone === 'leave' || tone === 'off') counts.leave += 1
		else counts.none += 1
		return counts
	}, { present: 0, late: 0, absent: 0, leave: 0, none: 0 })

	if (selectedEmployee) {
		const hasDailyRate = Number.isFinite(selectedEmployee.dailyRate)
		const currentProfile = getEmployeeProfile(selectedEmployee)
		const earnedCredit = selectedEmployee.employmentClassification === 'Regular'
			? calculateEarnedCredit(selectedEmployee.id, attendanceHistory)
			: null
		const recordsByDate = new Map(
			attendanceHistory
				.filter((record) =>
					record.employee_code === selectedEmployee.id
					&& record.attendance_date?.startsWith(`${attendanceMonth}-`)
				)
				.map((record) => [record.attendance_date, record])
		)
		const [attendanceYear, attendanceMonthNumber] = attendanceMonth.split('-').map(Number)
		const attendanceDaysInMonth = new Date(attendanceYear, attendanceMonthNumber, 0).getDate()
		const firstWeekday = new Date(attendanceYear, attendanceMonthNumber - 1, 1).getDay()
		const monthlyStatuses = [...recordsByDate.values()].map((record) => record.status)
		const monthlyAttendance = {
			present: monthlyStatuses.reduce((total, status) => total + getAttendanceDayValue(status), 0),
			late: monthlyStatuses.filter((status) => status === 'present_late').length,
			absent: monthlyStatuses.filter((status) => status === 'absent').length,
			leave: monthlyStatuses.filter((status) => leaveAttendanceStatuses.has(status)).length
		}
		const monthlyShiftCounts = attendanceShiftDetails.map((shift) => ({
			...shift,
			total: [...recordsByDate.values()].filter((record) =>
				record.shift === shift.value
				&& ['present', 'present_late', 'half_day'].includes(record.status)
			).length
		}))
		const attendanceRate = Math.round((monthlyAttendance.present / attendanceDaysInMonth) * 100)
		const attendanceRemark = getAttendanceRemark(attendanceRate)

		const attendanceStat = (value) => (isLoadingAttendanceHistory ? '…' : attendanceHistoryError ? '—' : value)
		const timeline = [
			{ label: 'Trainee / hired', date: currentProfile.hireDate },
			{ label: 'Probationary', date: currentProfile.probationaryDate },
			{ label: 'Regular', date: currentProfile.regularDate }
		]

		return (
			<section className="bei">
				<header className="bei-profile-hero">
					<button type="button" className="bei-back" onClick={() => setSelectedEmployeeId(null)}>
						<ArrowLeft size={15} aria-hidden="true" /> All employees
					</button>
					<div className="bei-profile-main">
						{currentEmployeePhoto?.imageUrl ? (
							<button
								type="button"
								className="bei-profile-avatar is-photo"
								aria-label={`View larger profile photo of ${selectedEmployee.name}`}
								onClick={() => setIsEmployeePhotoExpanded(true)}
							>
								<img src={currentEmployeePhoto.imageUrl} alt="" />
							</button>
						) : (
							photoThumbs[selectedEmployee.id]
								? <span className="bei-profile-avatar is-face"><img src={photoThumbs[selectedEmployee.id].url} alt="" /></span>
								: <span className={`bei-profile-avatar ${getAvatarPalette(selectedEmployee.id)}`}>{getInitials(selectedEmployee.name)}</span>
						)}
						<div className="bei-profile-identity">
							<p className="bei-eyebrow">Employee profile · {branchName}</p>
							<h3>{selectedEmployee.name}</h3>
							<div className="bei-chips">
								<span className="bei-chip"><IdCard size={13} aria-hidden="true" /> {selectedEmployee.id}</span>
								<span className="bei-chip"><Briefcase size={13} aria-hidden="true" /> {selectedEmployee.position || 'No position'}</span>
								{currentProfile.employmentClassification && (
									<span className="bei-chip is-gold"><ShieldCheck size={13} aria-hidden="true" /> {currentProfile.employmentClassification}</span>
								)}
							</div>
							{currentEmployeePhoto?.error && (
								<span className="bei-photo-error" role="alert">{currentEmployeePhoto.error}</span>
							)}
						</div>
						<div className="bei-today">
							<span>Today</span>
							<StatusPill label={selectedEmployee.todayStatus} />
						</div>
					</div>
				</header>
				{isEmployeePhotoExpanded && currentEmployeePhoto?.imageUrl && (
					<div
						className="employee-photo-lightbox"
						role="dialog"
						aria-modal="true"
						aria-label={`${selectedEmployee.name} profile photo`}
					>
						<div className="employee-photo-lightbox-frame">
							<button
								type="button"
								className="employee-photo-lightbox-close"
								aria-label="Close enlarged photo"
								onClick={() => setIsEmployeePhotoExpanded(false)}
							>
								×
							</button>
							<img src={currentEmployeePhoto.imageUrl} alt={`${selectedEmployee.name} profile`} />
						</div>
					</div>
				)}

				<div className="bei-stats" aria-label={`${formatMonth(attendanceMonth)} summary`}>
					<div className="bei-stat is-present">
						<span>Present days</span>
						<strong>{attendanceStat(monthlyAttendance.present)}</strong>
						<small>{formatMonth(attendanceMonth)}</small>
					</div>
					<div className="bei-stat is-late">
						<span>Late</span>
						<strong>{attendanceStat(monthlyAttendance.late)}</strong>
						<small>days this month</small>
					</div>
					<div className="bei-stat is-absent">
						<span>Absent</span>
						<strong>{attendanceStat(monthlyAttendance.absent)}</strong>
						<small>days this month</small>
					</div>
					<div className="bei-stat is-rate">
						<span>Attendance rate</span>
						<strong>{attendanceStat(`${attendanceRate}%`)}</strong>
						<small>{attendanceStat(attendanceRemark)}</small>
					</div>
					<div className="bei-stat is-pay">
						<span>Daily rate</span>
						<strong>{hasDailyRate ? formatCurrency(selectedEmployee.dailyRate) : 'Not set'}</strong>
						<small>basic pay per day</small>
					</div>
				</div>

				<div className="bei-columns">
					<div className="bei-column">
						<InfoCard icon={User} title="Personal information" className="is-personal">
							<dl className="bei-fields">
								<InfoField label="Address" icon={MapPin} value={currentProfile.address} wide />
								<InfoField label="Birthday" icon={Cake} value={currentProfile.birthday ? formatBirthday(currentProfile.birthday) : ''} />
								<InfoField label="Age" value={currentProfile.birthday ? `${getAge(currentProfile.birthday)} years old` : ''} />
								<InfoField label="Place of birth" value={currentProfile.placeOfBirth} />
								<InfoField label="Gender" value={currentProfile.gender} />
								<InfoField label="Civil status" value={currentProfile.civilStatus} />
								<InfoField label="Phone" icon={Phone} value={currentProfile.phone} />
								<InfoField label="Email" icon={Mail} value={currentProfile.email} wide />
							</dl>
						</InfoCard>
						<InfoCard icon={IdCard} title="Government IDs" className="is-ids">
							<dl className="bei-fields is-ids">
								<InfoField label="TIN" value={currentProfile.tinNumber} />
								<InfoField label="SSS" value={currentProfile.sssNumber} />
								<InfoField label="Pag-IBIG" value={currentProfile.pagibigNumber} />
								<InfoField label="PhilHealth" value={currentProfile.philhealthNumber} />
							</dl>
						</InfoCard>
					</div>
					<div className="bei-column">
						<InfoCard icon={Briefcase} title="Employment" className="is-employment">
							<dl className="bei-fields">
								<InfoField label="Position" value={selectedEmployee.position} />
								<InfoField label="Employment status" value={currentProfile.employmentClassification} />
							</dl>
							<ol className="bei-timeline" aria-label="Employment record">
								{timeline.map((step) => (
									<li key={step.label} className={step.date ? 'is-done' : ''}>
										<span className="bei-timeline-dot" aria-hidden="true" />
										<div>
											<strong>{step.label}</strong>
											<small>{step.date ? formatBirthday(step.date) : 'Not yet'}</small>
										</div>
									</li>
								))}
							</ol>
							{selectedEmployee.employmentClassification === 'Regular' && (
								<div className="bei-credit">
									<div>
										<span>Earned leave credit</span>
										<strong>
											{isLoadingAttendanceHistory
												? 'Loading…'
												: attendanceHistoryError
													? 'Unavailable'
													: `${earnedCredit.toFixed(2)} days`}
										</strong>
									</div>
									<p>
										{attendanceHistoryError
											? `Could not load earned credit: ${attendanceHistoryError}`
											: 'Earn 1.25 days with 26 present days in a month, or 24 in February.'}
									</p>
								</div>
							)}
						</InfoCard>
						<InfoCard icon={Phone} title="Emergency contact" className="is-emergency">
							<dl className="bei-fields">
								<InfoField label="Contact name" value={currentProfile.emergencyContactName} wide />
								<InfoField label="Contact number" icon={Phone} value={currentProfile.emergencyContactNumber} />
								<InfoField label="Relationship" value={currentProfile.emergencyContactRelationship} />
							</dl>
						</InfoCard>
					</div>
				</div>

				<div className="bei-section">
					<TafiEmployeeDocuments
						sessionToken={sessionToken}
						branchEmployeeCode={selectedEmployee.id}
						readOnly={readOnly}
					/>
				</div>

				<div className="bei-section">
					<div className="employee-detail-columns">
						<section className="employee-detail-panel branch-employee-attendance-record">
							<div className="employee-detail-panel-heading">
								<div>
									<h4>Attendance record</h4>
									<p>{formatMonth(attendanceMonth)} · Monthly day-by-day record</p>
								</div>
								<label className="employee-attendance-month-filter">
									<span>Month</span>
									<input
										type="month"
										value={attendanceMonth}
										onChange={(event) => setAttendanceMonth(event.target.value || currentMonthKey)}
									/>
								</label>
							</div>
							<div className="employee-attendance-legend">
								{recordLegend.map(({ className, label }) => (
									<span key={className}><i className={className} /> {label}</span>
								))}
							</div>
							{isLoadingAttendanceHistory ? (
								<p className="employee-detail-empty" role="status">Loading attendance records…</p>
							) : attendanceHistoryError ? (
								<p className="employee-detail-empty error" role="alert">
									Could not load attendance records: {attendanceHistoryError}
								</p>
							) : (
								<>
									<div className="employee-shift-month-record">
										<div className="employee-shift-month-heading">
											<h5>Shift month record</h5>
											<span>{formatMonth(attendanceMonth)}</span>
										</div>
										<div className="employee-shift-month-grid">
											{monthlyShiftCounts.map((shift) => (
												<div className="employee-shift-month-card" key={shift.value}>
													<span>{shift.label}</span>
													<strong>{shift.total}</strong>
													<small>{shift.total === 1 ? 'shift' : 'shifts'}</small>
												</div>
											))}
										</div>
									</div>
									<div className="employee-attendance-summary">
										<span>Total present <strong>{monthlyAttendance.present}</strong></span>
										<span>Late <strong>{monthlyAttendance.late}</strong></span>
										<span>Absent <strong>{monthlyAttendance.absent}</strong></span>
										<span>Leave <strong>{monthlyAttendance.leave}</strong></span>
										<span>Attendance rate <strong>{attendanceRate}%</strong></span>
										<span>Remarks <strong>{attendanceRemark}</strong></span>
									</div>
									{recordsByDate.size === 0 ? (
										<p className="employee-detail-empty">No attendance records for {formatMonth(attendanceMonth)}.</p>
									) : (
										<div className="employee-attendance-calendar" aria-label={`${formatMonth(attendanceMonth)} attendance calendar`}>
											{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
												<span className="employee-attendance-weekday" key={day}>{day}</span>
											))}
											{Array.from({ length: firstWeekday }, (_, index) => (
												<span className="employee-attendance-calendar-spacer" key={`spacer-${index}`} />
											))}
											{Array.from({ length: attendanceDaysInMonth }, (_, index) => {
												const day = index + 1
												const dateKey = `${attendanceMonth}-${String(day).padStart(2, '0')}`
												const record = recordsByDate.get(dateKey)
												const status = record?.status
												const statusDetail = attendanceStatusDetails[status] ?? null
												const className = statusDetail?.className
													? ` ${statusDetail.className}`
													: status ? '' : ' no-record'
												const lateMinutes = status === 'present_late'
													? Number(record.late_minutes) || 0
													: null
												const shiftLabel = attendanceShiftDetails.find(
													(shift) => shift.value === record?.shift
												)?.label
												const displayedShiftLabel = ['present', 'present_late', 'half_day'].includes(status)
													? shiftLabel
													: ''

												return (
													<div
														className={`employee-attendance-day${className}${dateKey === todayDateKey ? ' is-today' : ''}${dateKey > todayDateKey ? ' is-future' : ''}${(firstWeekday + index) % 7 === 0 ? ' is-sunday' : ''}`}
														key={dateKey}
														title={`${dateKey}: ${statusDetail?.description ?? (status ? 'Not marked' : 'No record')}${lateMinutes === null ? '' : `, ${lateMinutes} minutes late`}${displayedShiftLabel ? `, ${displayedShiftLabel}` : ''}`}
													>
														<strong>{day}</strong>
														<span>{lateMinutes === null
															? statusDetail?.label ?? (status ? 'Not marked' : '—')
															: `${lateMinutes} min late`}</span>
														{displayedShiftLabel && (
															<span className="employee-attendance-day-shift">{displayedShiftLabel}</span>
														)}
													</div>
												)
											})}
										</div>
									)}
								</>
							)}
						</section>

					</div>
				</div>
			</section>
		)
	}

	return (
		<section className="bei">
			<header className="bei-hero">
				<div className="bei-hero-text">
					<p className="bei-eyebrow">{branchName}</p>
					<h3>Employee Information</h3>
					<p>Branch roster and today’s attendance. Click an employee to see the full profile.</p>
				</div>
				<div className="bei-hero-stats">
					<div className="bei-hero-stat is-total">
						<Users size={16} aria-hidden="true" />
						<strong>{employees.length}</strong>
						<span>Employees</span>
					</div>
					<div className="bei-hero-stat is-present"><strong>{todayCounts.present}</strong><span>Present</span></div>
					<div className="bei-hero-stat is-late"><strong>{todayCounts.late}</strong><span>Late</span></div>
					<div className="bei-hero-stat is-absent"><strong>{todayCounts.absent}</strong><span>Absent</span></div>
					<div className="bei-hero-stat is-leave"><strong>{todayCounts.leave}</strong><span>Leave / off</span></div>
					<div className="bei-hero-stat is-none"><strong>{todayCounts.none}</strong><span>Not marked</span></div>
				</div>
			</header>

			{isLoading && <p className="contribution-message" role="status">Loading employees from the database…</p>}
			{!sessionToken && <p className="contribution-message error" role="alert">Your login session is missing. Sign out and sign in again after applying the Supabase SQL.</p>}
			{!isLoading && formError && <p className="contribution-message error" role="alert">{formError}</p>}

			<div className="bei-toolbar">
				<label className="bei-search">
					<Search size={16} aria-hidden="true" />
					<input
						type="search"
						placeholder="Search name, employee ID, or position"
						aria-label="Search employees"
						value={searchTerm}
						onChange={(event) => setSearchTerm(event.target.value)}
					/>
				</label>
				<label className="bei-select">
					<span>Position</span>
					<select value={positionFilter} onChange={(event) => setPositionFilter(event.target.value)}>
						<option>All positions</option>
						{positions.map((position) => <option key={position}>{position}</option>)}
					</select>
				</label>
				<div className="bei-filter-chips" role="group" aria-label="Filter by today’s attendance">
					{statusFilters.map((filter) => (
						<button
							key={filter.value}
							type="button"
							className={statusFilter === filter.value ? 'is-active' : ''}
							aria-pressed={statusFilter === filter.value}
							onClick={() => setStatusFilter(filter.value)}
						>
							{filter.label}
							<span className="bei-chip-count">
								{filter.value === 'all' ? employees.length : todayCounts[filter.value] ?? 0}
							</span>
						</button>
					))}
				</div>
			</div>

			{!isLoading && filteredEmployees.length === 0 ? (
				<p className="bei-empty">
					{employees.length === 0 ? 'No employees yet. Add an employee to get started.' : 'No employees match your search.'}
				</p>
			) : (
				<ul className="bei-grid is-cards">
					{filteredEmployees.map((employee) => (
						<li key={employee.id}>
							<button
								type="button"
								className={`bei-employee-card is-tone-${statusTone(employee.todayStatus)}`}
								onClick={() => setSelectedEmployeeId(employee.id)}
								aria-label={`View details for ${employee.name}`}
							>
								<span className="bei-card-top">
									<span className={`bei-avatar ${photoThumbs[employee.id] ? 'is-face' : getAvatarPalette(employee.id)}`}>
										{photoThumbs[employee.id] ? <img src={photoThumbs[employee.id].url} alt="" /> : getInitials(employee.name)}
										<i className="bei-avatar-dot" aria-hidden="true" />
									</span>
									<StatusPill label={employee.todayStatus} />
								</span>
								<span className="bei-employee-text">
									<strong title={employee.name}>{employee.name}</strong>
									<span>{employee.position || 'No position'}</span>
								</span>
								<span className="bei-employee-tags">
									<span>{employee.id}</span>
									{employee.employmentClassification && <span className="is-class">{employee.employmentClassification}</span>}
								</span>
								<span className="bei-employee-foot">
									View profile
									<ChevronRight size={16} aria-hidden="true" className="bei-employee-arrow" />
								</span>
							</button>
						</li>
					))}
				</ul>
			)}
			<p className="bei-count">Showing {filteredEmployees.length} of {employees.length} employees</p>
		</section>
	)
}
