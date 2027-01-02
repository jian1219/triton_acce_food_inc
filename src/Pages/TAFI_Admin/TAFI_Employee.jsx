import { useCallback, useEffect, useMemo, useState } from 'react'
import FormModal from '../../components/FormModal'
import {
	UserPlus,
	ArrowLeft,
	Briefcase,
	Cake,
	Camera,
	ChevronRight,
	IdCard,
	Mail,
	MapPin,
	Pencil,
	Phone,
	Search,
	ShieldCheck,
	User,
	Users,
	Wallet
} from 'lucide-react'
import {
	createTafiAdminEmployee,
	listTafiAdminAttendance,
	listTafiAdminBranches,
	listTafiAdminEmployeeContributions,
	listTafiAdminEmployees,
	listTafiAdminFacialAttendanceProgress,
	getTafiAdminEmployeePhoto,
	saveTafiAdminEmployeePhoto,
	updateTafiAdminEmployeeDailyRate,
	updateTafiAdminEmployeeIdentity,
	updateTafiAdminEmployeeProfile,
	getGuestEmployeePhoto,
	listGuestEmployeePhotoThumbs,
	listTafiAdminEmployeePhotoThumbs,
	listGuestEmployeeAttendance,
	listGuestEmployeeBranches,
	listGuestEmployeeContributions,
	listGuestEmployees
} from '../../lib/supabase'
import {
	getAttendanceDayValue,
	getAttendanceRemark,
	getLocalDateKey
} from '../Branch_admin/branchAttendanceRecords'
import { recordLegend, statusCodeClassNames, statusCodes } from '../attendanceStatusDisplay'
import TafiEmployeeDocuments from './TAFI_Employee_Documents'
import { makePhotoThumb, useEmployeePhotoThumbs } from '../../lib/employeePhotoThumbs'
import { LIVE, useLiveRefresh } from '../../lib/liveUpdates'
import { formatShiftLabel, shiftDetailsFor } from '../../lib/attendanceShifts'
import { useViewOnly } from '../../lib/viewOnly'

// Temporary picture shown until an employee has an uploaded profile photo.
const EMPLOYEE_PLACEHOLDER_PHOTO = '/employee-placeholder.svg'

const today = new Date()
const todayDateKey = [
	today.getFullYear(),
	String(today.getMonth() + 1).padStart(2, '0'),
	String(today.getDate()).padStart(2, '0')
].join('-')
const currentMonthKey = todayDateKey.slice(0, 7)
const employmentStatusLabels = {
	active: 'Active',
	resign: 'Resign',
	awol: 'AWOL',
	terminated: 'Terminated',
	suspended: 'Suspended',
	inactive: 'Inactive'
}
// What the employee status date means for each status.
const employmentStatusDateLabels = {
	resign: 'Date resigned',
	awol: 'AWOL since',
	terminated: 'Date terminated',
	suspended: 'Suspended since',
	inactive: 'Inactive since'
}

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

const formatMonth = (monthKey) => {
	if (!monthKey) return ''
	return new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' })
		.format(new Date(`${monthKey}-01T12:00:00`))
}

function formatDate(value) {
	if (!value) return 'Not provided'
	const date = new Date(`${value}T00:00:00Z`)
	if (Number.isNaN(date.getTime())) return 'Not provided'
	return new Intl.DateTimeFormat('en-PH', {
		year: 'numeric',
		month: 'long',
		day: 'numeric',
		timeZone: 'UTC'
	}).format(date)
}

// "Terminated · Dec 4, 2026", or only the status when there is no date.
function employmentStatusTag(employee) {
	const label = employmentStatusLabels[employee.employment_status] ?? employee.employment_status
	if (employee.employment_status === 'active' || !employee.employment_status_date) return label
	const date = new Date(`${employee.employment_status_date}T00:00:00Z`)
	return `${label} · ${new Intl.DateTimeFormat('en-PH', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date)}`
}

function getAge(birthday) {
	if (!birthday) return 'Not provided'
	const birthDate = new Date(`${birthday}T00:00:00`)
	if (Number.isNaN(birthDate.getTime())) return 'Not provided'

	const today = new Date()
	let age = today.getFullYear() - birthDate.getFullYear()
	const birthdayHasPassed = today.getMonth() > birthDate.getMonth()
		|| (today.getMonth() === birthDate.getMonth() && today.getDate() >= birthDate.getDate())
	if (!birthdayHasPassed) age -= 1
	return `${age} years`
}

function formatDailyRate(value) {
	if (value === null || value === undefined || value === '') return 'Not set'
	return new Intl.NumberFormat('en-PH', {
		style: 'currency',
		currency: 'PHP'
	}).format(Number(value))
}

function getEmployeeProfile(employee) {
	return {
		address: employee.address ?? '',
		placeOfBirth: employee.place_of_birth ?? '',
		gender: employee.gender ?? '',
		civilStatus: employee.civil_status ?? '',
		birthday: employee.birthday ?? '',
		email: employee.email ?? '',
		phone: employee.phone ?? '',
		emergencyContactName: employee.emergency_contact_name ?? '',
		emergencyContactNumber: employee.emergency_contact_number ?? '',
		emergencyContactRelationship: employee.emergency_contact_relationship ?? '',
		hireDate: employee.hire_date ?? '',
		probationaryDate: employee.probationary_start_date ?? '',
		regularDate: employee.regular_start_date ?? '',
		tinNumber: employee.tin_number ?? '',
		sssNumber: employee.sss_number ?? '',
		pagibigNumber: employee.pagibig_number ?? '',
		philhealthNumber: employee.philhealth_number ?? '',
		employmentStatus: employee.employment_status ?? 'active',
		employmentStatusDate: employee.employment_status_date ?? '',
		employmentClassification: employee.employment_classification ?? ''
	}
}

function readPhotoAsBase64(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => {
			if (typeof reader.result !== 'string') {
				reject(new Error('Unable to read the selected photo.'))
				return
			}
			const separatorIndex = reader.result.indexOf(',')
			if (separatorIndex < 0) {
				reject(new Error('Unable to read the selected photo.'))
				return
			}
			resolve(reader.result.slice(separatorIndex + 1))
		}
		reader.onerror = () => reject(reader.error ?? new Error('Unable to read the selected photo.'))
		reader.readAsDataURL(file)
	})
}

const todayStatusLabels = {
	not_marked: 'Not marked',
	present: 'Present',
	present_late: 'Present (Late)',
	half_day: 'Half Day',
	absent: 'Absent',
	maternity_leave: 'Maternity Leave',
	paternity_leave: 'Paternity Leave',
	authorized_leave: 'Authorized Leave',
	birthday_leave: 'Birthday Leave',
	sick_leave: 'Sick Leave',
	emergency_leave: 'Emergency Leave',
	vl_with_pay: 'Leave with Pay',
	vl_without_pay: 'VL without Pay',
	day_off: 'Day Off'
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

const manilaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())

// Employee IDs are matched within their own branch.
const todayKey = (branchId, employeeCode) => `${branchId}|${employeeCode}`

// Today's status from the attendance record or, while that is still empty, from the face scans:
// the record is only written at time out, but whoever timed in is already present.
const todayLabelOf = (record) => {
	const status = record?.attendance_status ?? record?.status ?? 'not_marked'
	if (status === 'not_marked' && (record?.shift_1_in_at || record?.shift_2_in_at)) {
		return todayStatusLabels[Number(record.late_minutes ?? 0) > 0 ? 'present_late' : 'present']
	}
	return todayStatusLabels[status] ?? todayStatusLabels.not_marked
}

// Present is everyone who came in, so it includes the late ones; Late shows which of them were late.
const matchesTodayFilter = (tone, filter) => {
	if (filter === 'all') return true
	if (filter === 'present') return ['present', 'half', 'late'].includes(tone)
	if (filter === 'leave') return ['leave', 'off'].includes(tone)
	return tone === filter
}

// Headcounts are for people still working: a terminated, resigned, AWOL, suspended or inactive employee
// stays in the list (with a tag) but is not counted.
const isActiveEmployee = (employee) => (employee.employment_status ?? 'active') === 'active'

const statusFilters = [
	{ value: 'all', label: 'All' },
	{ value: 'present', label: 'Present' },
	{ value: 'late', label: 'Late' },
	{ value: 'absent', label: 'Absent' },
	{ value: 'leave', label: 'On leave' }
]

function StatusPill({ label }) {
	return <span className={`bei-status is-${statusTone(label)}`}>{label}</span>
}

function InfoCard({ icon: Icon, title, action, children, className = '' }) {
	return (
		<section className={`bei-card ${className}`}>
			<header className="bei-card-head">
				<span className="bei-card-icon"><Icon size={16} aria-hidden="true" /></span>
				<h4>{title}</h4>
				{action || null}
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

export default function TafiEmployee({ sessionToken, readOnly = false }) {
	const noWrites = useViewOnly() || readOnly
	const [branches, setBranches] = useState([])
	const [employees, setEmployees] = useState([])
	const [selectedBranchId, setSelectedBranchId] = useState('all')
	const [selectedEmployeeId, setSelectedEmployeeId] = useState(null)
	const [searchTerm, setSearchTerm] = useState('')
	const [positionFilter, setPositionFilter] = useState('All positions')
	const [employmentStatusFilter, setEmploymentStatusFilter] = useState('all')
	const [employeeSortOrder, setEmployeeSortOrder] = useState('asc')
	const [statusFilter, setStatusFilter] = useState('all')
	const [todayRecords, setTodayRecords] = useState(() => new Map())
	const [todayError, setTodayError] = useState('')
	const [todayReload, setTodayReload] = useState(0)
	const [isLoading, setIsLoading] = useState(true)
	const [errorMessage, setErrorMessage] = useState('')
	const [isAddFormOpen, setIsAddFormOpen] = useState(false)
	const [isSavingEmployee, setIsSavingEmployee] = useState(false)
	const [newEmployeeBranchId, setNewEmployeeBranchId] = useState('')
	const [newEmployeeCode, setNewEmployeeCode] = useState('')
	const [newEmployeeName, setNewEmployeeName] = useState('')
	const [newEmployeePosition, setNewEmployeePosition] = useState('')
	const [employeeFormError, setEmployeeFormError] = useState('')
	const [profileForm, setProfileForm] = useState(null)
	const [isEditingProfile, setIsEditingProfile] = useState(false)
	const [isSavingProfile, setIsSavingProfile] = useState(false)
	const [profileError, setProfileError] = useState('')
	const [profileMessage, setProfileMessage] = useState('')
	const [employeePhotoState, setEmployeePhotoState] = useState(null)
	const [isEmployeePhotoExpanded, setIsEmployeePhotoExpanded] = useState(false)
	// Faces in the employee list; reloads by itself when any photo changes.
	const loadPhotoThumbs = useCallback(
		() => (readOnly ? listGuestEmployeePhotoThumbs(sessionToken) : listTafiAdminEmployeePhotoThumbs(sessionToken)),
		[sessionToken, readOnly]
	)
	const photoThumbs = useEmployeePhotoThumbs(loadPhotoThumbs, 'employee_id', Boolean(sessionToken))
	const [identityForm, setIdentityForm] = useState(null)
	const [isEditingIdentity, setIsEditingIdentity] = useState(false)
	const [isSavingIdentity, setIsSavingIdentity] = useState(false)
	const [identityError, setIdentityError] = useState('')
	const [identityMessage, setIdentityMessage] = useState('')
	const [dailyRateInput, setDailyRateInput] = useState('')
	const [isEditingDailyRate, setIsEditingDailyRate] = useState(false)
	const [isSavingDailyRate, setIsSavingDailyRate] = useState(false)
	const [dailyRateError, setDailyRateError] = useState('')
	const [dailyRateMessage, setDailyRateMessage] = useState('')
	const [attendanceMonth, setAttendanceMonth] = useState(currentMonthKey)
	const [attendanceHistoryState, setAttendanceHistoryState] = useState(null)
	const [employeeContributionState, setEmployeeContributionState] = useState(null)

	useEffect(() => {
		let isCurrent = true

		const loadEmployees = async () => {
			setIsLoading(true)
			setErrorMessage('')
			const [branchesResult, employeesResult] = await Promise.all([
				readOnly ? listGuestEmployeeBranches(sessionToken) : listTafiAdminBranches(sessionToken),
				readOnly ? listGuestEmployees(sessionToken) : listTafiAdminEmployees(sessionToken)
			])

			if (!isCurrent) return
			if (branchesResult.error || employeesResult.error) {
				setErrorMessage(
					[branchesResult.error?.message, employeesResult.error?.message]
						.filter(Boolean)
						.join(' ')
				)
				setIsLoading(false)
				return
			}

			setBranches(branchesResult.data ?? [])
			setEmployees(employeesResult.data ?? [])
			setIsLoading(false)
		}

		loadEmployees()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, readOnly])

	// Today's time ins and attendance of every branch, asked per branch. Guests have no access to the
	// face scans, so they see the saved attendance only.
	useEffect(() => {
		if (!sessionToken || !branches.length) return undefined
		let isCurrent = true
		const loadToday = async () => {
			const date = manilaToday()
			const results = await Promise.all(branches.map(({ branch_id: branchId }) => (
				readOnly
					? listGuestEmployeeAttendance(sessionToken, branchId, date, date)
					: listTafiAdminFacialAttendanceProgress(sessionToken, branchId, date)
			)))
			if (!isCurrent) return
			setTodayRecords(new Map(results.flatMap(({ data }, index) => (data ?? []).map((record) => (
				[todayKey(branches[index].branch_id, record.employee_code), record]
			)))))
			setTodayError(results.find(({ error }) => error)?.error.message ?? '')
		}
		loadToday()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, readOnly, branches, todayReload])
	// Only the scans: loading the progress also touches employee_attendance, so listening to that
	// table here would make this screen reload itself forever.
	useLiveRefresh(sessionToken ? [LIVE.faceScans] : null, () => setTodayReload((count) => count + 1))
	const todayStatusOf = useCallback(
		(employee) => todayLabelOf(todayRecords.get(todayKey(employee.branch_id, employee.employee_code))),
		[todayRecords]
	)

	const selectedBranch = branches.find((branch) => branch.branch_id === selectedBranchId)
	const filteredEmployees = useMemo(
		() => selectedBranchId === 'all'
			? employees
			: employees.filter((employee) => employee.branch_id === selectedBranchId),
		[employees, selectedBranchId]
	)
	const positions = useMemo(
		() => [...new Set(filteredEmployees.map((employee) => employee.employee_position).filter(Boolean))]
			.sort((first, second) => first.localeCompare(second)),
		[filteredEmployees]
	)
	const employeeResults = useMemo(() => {
		const normalizedSearch = searchTerm.trim().toLowerCase()

		return filteredEmployees.filter((employee) => {
			const matchesSearch = `${employee.employee_name} ${employee.employee_code} ${employee.employee_position ?? ''}`
				.toLowerCase()
				.includes(normalizedSearch)
			const matchesStatus = matchesTodayFilter(statusTone(todayStatusOf(employee)), statusFilter)
			const matchesPosition = positionFilter === 'All positions'
				|| employee.employee_position === positionFilter
			const matchesEmploymentStatus = employmentStatusFilter === 'all'
				|| employee.employment_status === employmentStatusFilter
			return matchesSearch && matchesPosition && matchesEmploymentStatus && matchesStatus
		}).sort((first, second) => {
			const nameOrder = first.employee_name.localeCompare(
				second.employee_name,
				undefined,
				{ sensitivity: 'base' }
			)
			const order = employeeSortOrder === 'asc' ? 1 : -1
			return nameOrder === 0
				? first.employee_code.localeCompare(second.employee_code, undefined, { numeric: true }) * order
				: nameOrder * order
		})
	}, [filteredEmployees, searchTerm, positionFilter, employmentStatusFilter, employeeSortOrder, statusFilter, todayStatusOf])
	const activeEmployees = filteredEmployees.filter(isActiveEmployee)
	const notCounted = filteredEmployees.length - activeEmployees.length
	const todayCounts = Object.fromEntries(statusFilters.map(({ value }) => [
		value,
		activeEmployees.filter((employee) => matchesTodayFilter(statusTone(todayStatusOf(employee)), value)).length
	]))
	const selectedEmployee = filteredEmployees.find((employee) => employee.employee_id === selectedEmployeeId)
	const selectedEmployeeBranchId = selectedEmployee?.branch_id
	const selectedEmployeeCode = selectedEmployee?.employee_code

	useEffect(() => {
		let isCurrent = true

		const loadEmployeePhoto = async () => {
			if (!sessionToken || !selectedEmployee) return
			setEmployeePhotoState({
				sessionToken,
				employeeId: selectedEmployee.employee_id,
				imageUrl: '',
				isLoading: true,
				isSaving: false,
				error: '',
				message: ''
			})
			const { data, error } = readOnly
				? await getGuestEmployeePhoto(sessionToken, selectedEmployee.employee_id)
				: await getTafiAdminEmployeePhoto(sessionToken, selectedEmployee.employee_id)
			if (!isCurrent) return
			const photo = data?.[0]
			setEmployeePhotoState({
				sessionToken,
				employeeId: selectedEmployee.employee_id,
				imageUrl: photo ? `data:${photo.content_type};base64,${photo.photo_base64}` : '',
				isLoading: false,
				isSaving: false,
				error: error?.message ?? '',
				message: ''
			})
		}

		loadEmployeePhoto()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, selectedEmployee, readOnly])

	const uploadEmployeePhoto = async (event) => {
		const file = event.currentTarget.files?.[0]
		event.currentTarget.value = ''
		if (!file || !selectedEmployee) return

		const employeeId = selectedEmployee.employee_id
		const currentImageUrl = employeePhotoState?.employeeId === employeeId
			&& employeePhotoState?.sessionToken === sessionToken
			? employeePhotoState.imageUrl
			: ''
		const setPhotoFeedback = (error, message = '') => setEmployeePhotoState({
			sessionToken,
			employeeId,
			imageUrl: currentImageUrl,
			isLoading: false,
			isSaving: false,
			error,
			message
		})

		if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
			setPhotoFeedback('Choose a JPEG, PNG, or WebP image.')
			return
		}
		if (file.size > 2 * 1024 * 1024) {
			setPhotoFeedback('Photo must be no larger than 2 MB.')
			return
		}

		setEmployeePhotoState({
			sessionToken,
			employeeId,
			imageUrl: currentImageUrl,
			isLoading: false,
			isSaving: true,
			error: '',
			message: ''
		})
		let photoBase64
		try {
			photoBase64 = await readPhotoAsBase64(file)
		} catch (error) {
			setPhotoFeedback(error instanceof Error ? error.message : 'Unable to read the selected photo.')
			return
		}

		const thumbBase64 = await makePhotoThumb(file)
		const { error } = await saveTafiAdminEmployeePhoto(
			sessionToken,
			employeeId,
			file.type,
			photoBase64,
			thumbBase64
		)
		if (error) {
			setPhotoFeedback(error.message)
			return
		}

		setEmployeePhotoState({
			sessionToken,
			employeeId,
			imageUrl: `data:${file.type};base64,${photoBase64}`,
			isLoading: false,
			isSaving: false,
			error: '',
			message: 'Photo saved.'
		})
	}

	useEffect(() => {
		let isCurrent = true

		const loadAttendanceHistory = async () => {
			if (!sessionToken || !selectedEmployee) return
			const [year, month] = attendanceMonth.split('-').map(Number)
			const startDate = `${attendanceMonth}-01`
			const endDate = getLocalDateKey(new Date(year, month, 0))
			const { data, error } = readOnly
				? await listGuestEmployeeAttendance(
					sessionToken,
					selectedEmployee.branch_id,
					startDate,
					endDate
				)
				: await listTafiAdminAttendance(
					sessionToken,
					selectedEmployee.branch_id,
					startDate,
					endDate
				)
			if (!isCurrent) return
			setAttendanceHistoryState({
				sessionToken,
				employeeId: selectedEmployee.employee_id,
				month: attendanceMonth,
				records: data ?? [],
				error: error?.message ?? ''
			})
		}

		loadAttendanceHistory()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, selectedEmployee, attendanceMonth, readOnly])

	const hasCurrentAttendanceHistory = attendanceHistoryState?.sessionToken === sessionToken
		&& attendanceHistoryState?.employeeId === selectedEmployeeId
		&& attendanceHistoryState?.month === attendanceMonth
	const attendanceHistory = hasCurrentAttendanceHistory ? attendanceHistoryState.records : []
	const isLoadingAttendanceHistory = Boolean(selectedEmployee && !hasCurrentAttendanceHistory)
	const attendanceHistoryError = !sessionToken
		? 'Your login session is missing.'
		: hasCurrentAttendanceHistory ? attendanceHistoryState.error : ''

	useEffect(() => {
		let isCurrent = true

		const loadEmployeeContribution = async () => {
			if (!sessionToken || !selectedEmployeeId || !selectedEmployeeBranchId || !selectedEmployeeCode) return
			setEmployeeContributionState({
				sessionToken,
				employeeId: selectedEmployeeId,
				status: 'loading',
				contribution: null,
				error: ''
			})

			const { data, error } = readOnly
				? await listGuestEmployeeContributions(sessionToken, selectedEmployeeBranchId)
				: await listTafiAdminEmployeeContributions(sessionToken, selectedEmployeeBranchId)
			if (!isCurrent) return

			if (error) {
				setEmployeeContributionState({
					sessionToken,
					employeeId: selectedEmployeeId,
					status: 'error',
					contribution: null,
					error: error.message
				})
				return
			}

			const contribution = (data ?? []).find(
				(record) => record.employee_code === selectedEmployeeCode
			) ?? null
			setEmployeeContributionState({
				sessionToken,
				employeeId: selectedEmployeeId,
				status: 'ready',
				contribution,
				error: ''
			})
		}

		loadEmployeeContribution()
		return () => {
			isCurrent = false
		}
	}, [
		sessionToken,
		selectedEmployeeId,
		selectedEmployeeBranchId,
		selectedEmployeeCode,
		readOnly
	])

	const hasCurrentEmployeeContribution = employeeContributionState?.sessionToken === sessionToken
		&& employeeContributionState?.employeeId === selectedEmployeeId
	const employeeContribution = hasCurrentEmployeeContribution
		? employeeContributionState.contribution
		: null
	const isLoadingEmployeeContribution = Boolean(selectedEmployee && !hasCurrentEmployeeContribution)
		|| employeeContributionState?.status === 'loading'
	const employeeContributionError = hasCurrentEmployeeContribution
		&& employeeContributionState.status === 'error'
		? employeeContributionState.error
		: ''

	const selectBranch = (branchId) => {
		setSelectedBranchId(branchId)
		setSelectedEmployeeId(null)
		setSearchTerm('')
		setPositionFilter('All positions')
		setIsEditingDailyRate(false)
		setDailyRateError('')
		setDailyRateMessage('')
	}

	const addEmployee = async (event) => {
		event.preventDefault()
		setEmployeeFormError('')
		setIsSavingEmployee(true)

		const { error } = await createTafiAdminEmployee(sessionToken, {
			branchId: newEmployeeBranchId,
			employeeCode: newEmployeeCode.trim(),
			name: newEmployeeName.trim(),
			position: newEmployeePosition.trim()
		})
		if (error) {
			setEmployeeFormError(error.message)
			setIsSavingEmployee(false)
			return
		}

		const { data, error: refreshError } = await listTafiAdminEmployees(sessionToken)
		setIsSavingEmployee(false)
		if (refreshError) {
			setIsAddFormOpen(false)
			setErrorMessage(`Employee was added, but the list could not be refreshed: ${refreshError.message}`)
			return
		}

		setEmployees(data ?? [])
		setSelectedBranchId(newEmployeeBranchId)
		setSearchTerm('')
		setPositionFilter('All positions')
		setSelectedEmployeeId(null)
		setNewEmployeeBranchId('')
		setNewEmployeeCode('')
		setNewEmployeeName('')
		setNewEmployeePosition('')
		setIsAddFormOpen(false)
	}

	const updateProfileField = (field, value) => {
		setProfileForm((current) => ({ ...current, [field]: value }))
		setProfileError('')
		setProfileMessage('')
	}

	const saveEmployeeIdentity = async (event) => {
		event.preventDefault()
		if (!identityForm || !selectedEmployee) return

		const employeeCode = identityForm.employeeCode.trim()
		const name = identityForm.name.trim()
		const position = identityForm.position.trim()
		if (!employeeCode || !name || !position) {
			setIdentityError('Employee ID, name, and position are required.')
			return
		}

		setIsSavingIdentity(true)
		setIdentityError('')
		setIdentityMessage('')
		const { error } = await updateTafiAdminEmployeeIdentity(
			sessionToken,
			selectedEmployee.employee_id,
			{ employeeCode, name, position }
		)
		setIsSavingIdentity(false)
		if (error) {
			setIdentityError(error.message)
			return
		}

		setEmployees((current) => current.map((employee) =>
			employee.employee_id === selectedEmployee.employee_id
				? {
					...employee,
					employee_code: employeeCode,
					employee_name: name,
					employee_position: position
				}
				: employee
		))
		setIdentityForm({ employeeCode, name, position })
		setIsEditingIdentity(false)
		setIdentityMessage('Employee information updated.')
	}

	const saveEmployeeProfile = async (event) => {
		event.preventDefault()
		if (!profileForm || !selectedEmployee) return
		if (profileForm.birthday && profileForm.birthday > todayDateKey) {
			setProfileError('Birthday cannot be in the future.')
			return
		}
		if (profileForm.hireDate && profileForm.hireDate > todayDateKey) {
			setProfileError('Date hired cannot be in the future.')
			return
		}
		if (profileForm.probationaryDate && profileForm.probationaryDate > todayDateKey) {
			setProfileError('Probationary start date cannot be in the future.')
			return
		}
		if (profileForm.regularDate && profileForm.regularDate > todayDateKey) {
			setProfileError('Regular start date cannot be in the future.')
			return
		}
		if (profileForm.employmentStatusDate && profileForm.employmentStatusDate > todayDateKey) {
			setProfileError('Employee status date cannot be in the future.')
			return
		}
		if (profileForm.hireDate && profileForm.probationaryDate
			&& profileForm.probationaryDate < profileForm.hireDate) {
			setProfileError('Probationary start date cannot be before the trainee hire date.')
			return
		}
		const previousStageDate = profileForm.probationaryDate || profileForm.hireDate
		if (previousStageDate && profileForm.regularDate
			&& profileForm.regularDate < previousStageDate) {
			setProfileError('Regular start date cannot be before the probationary or hire date.')
			return
		}

		setIsSavingProfile(true)
		setProfileError('')
		setProfileMessage('')
		const { error } = await updateTafiAdminEmployeeProfile(
			sessionToken,
			selectedEmployee.employee_id,
			profileForm
		)
		setIsSavingProfile(false)
		if (error) {
			setProfileError(error.message)
			return
		}

		const normalizedProfile = {
			address: profileForm.address.trim() || null,
			place_of_birth: profileForm.placeOfBirth.trim() || null,
			gender: profileForm.gender || null,
			civil_status: profileForm.civilStatus || null,
			birthday: profileForm.birthday || null,
			email: profileForm.email.trim() || null,
			phone: profileForm.phone.trim() || null,
			emergency_contact_name: profileForm.emergencyContactName.trim() || null,
			emergency_contact_number: profileForm.emergencyContactNumber.trim() || null,
			emergency_contact_relationship: profileForm.emergencyContactRelationship || null,
			hire_date: profileForm.hireDate || null,
			probationary_start_date: profileForm.probationaryDate || null,
			regular_start_date: profileForm.regularDate || null,
			tin_number: profileForm.tinNumber.trim() || null,
			sss_number: profileForm.sssNumber.trim() || null,
			pagibig_number: profileForm.pagibigNumber.trim() || null,
			philhealth_number: profileForm.philhealthNumber.trim() || null,
			employment_status: profileForm.employmentStatus,
			employment_status_date: profileForm.employmentStatusDate || null,
			employment_classification: profileForm.employmentClassification
		}
		setEmployees((current) => current.map((employee) =>
			employee.employee_id === selectedEmployee.employee_id
				? { ...employee, ...normalizedProfile }
				: employee
		))
		setIsEditingProfile(false)
		setProfileMessage('Employee profile saved.')
	}

	const saveEmployeeDailyRate = async (event) => {
		event.preventDefault()
		if (!selectedEmployee) return

		const dailyRate = Number(dailyRateInput)
		if (!dailyRateInput.trim() || !Number.isFinite(dailyRate) || dailyRate < 0) {
			setDailyRateError('Enter a valid daily rate of zero or more.')
			return
		}

		setIsSavingDailyRate(true)
		setDailyRateError('')
		setDailyRateMessage('')
		const { error } = await updateTafiAdminEmployeeDailyRate(
			sessionToken,
			selectedEmployee.employee_id,
			dailyRate
		)
		setIsSavingDailyRate(false)
		if (error) {
			setDailyRateError(error.message)
			return
		}

		setEmployees((current) => current.map((employee) =>
			employee.employee_id === selectedEmployee.employee_id
				? { ...employee, daily_rate: dailyRate }
				: employee
		))
		setIsEditingDailyRate(false)
		setDailyRateMessage('Daily rate updated.')
	}

	const [attendanceYear, attendanceMonthNumber] = attendanceMonth.split('-').map(Number)
	const attendanceDaysInMonth = new Date(attendanceYear, attendanceMonthNumber, 0).getDate()
	const firstWeekday = new Date(attendanceYear, attendanceMonthNumber - 1, 1).getDay()
	const recordsByDate = new Map(
		attendanceHistory
			.filter((record) =>
				record.employee_code === selectedEmployee?.employee_code
				&& record.attendance_date?.startsWith(`${attendanceMonth}-`)
			)
			.map((record) => [record.attendance_date, record])
	)
	const monthlyStatuses = [...recordsByDate.values()].map((record) => record.status)
	const monthlyAttendance = {
		present: monthlyStatuses.reduce((total, status) => total + getAttendanceDayValue(status), 0),
		late: monthlyStatuses.filter((status) => status === 'present_late').length,
		absent: monthlyStatuses.filter((status) => status === 'absent').length,
		leave: monthlyStatuses.filter((status) => attendanceStatusDetails[status]?.className === 'v').length
	}
	const monthlyShiftCounts = shiftDetailsFor([...recordsByDate.values()]).map((shift) => ({
		...shift,
		total: [...recordsByDate.values()].filter((record) =>
			record.shift === shift.value && ['present', 'present_late', 'half_day'].includes(record.status)
		).length
	}))
	const attendanceRate = Math.round((monthlyAttendance.present / attendanceDaysInMonth) * 100)
	const attendanceRemark = getAttendanceRemark(attendanceRate)
	const attendanceStat = (value) => (isLoadingAttendanceHistory ? '…' : attendanceHistoryError ? '—' : value)
	const currentEmployeePhoto = employeePhotoState?.sessionToken === sessionToken
		&& employeePhotoState?.employeeId === selectedEmployee?.employee_id
		? employeePhotoState
		: null
	const tafiHeadOfficeBranch = branches.find((branch) => branch.branch_name === 'TAFI - HO')

	useEffect(() => {
		if (!isEmployeePhotoExpanded) return undefined
		const closeOnEscape = (event) => {
			if (event.key === 'Escape') setIsEmployeePhotoExpanded(false)
		}
		document.addEventListener('keydown', closeOnEscape)
		return () => document.removeEventListener('keydown', closeOnEscape)
	}, [isEmployeePhotoExpanded])

	return (
		<div className="tafi-employee-view">
			<div className="tafi-branch-sidebar">
			<section className="tafi-branch-panel" aria-labelledby="tafi-branch-heading">
				<div className="tafi-employee-section-heading">
					<h2 id="tafi-branch-heading">Branches</h2>
					<p>Select a branch to view its employees.</p>
				</div>
				<div className="tafi-branch-list">
					<button
						type="button"
						className={`tafi-branch-option${selectedBranchId === 'all' ? ' active' : ''}`}
						aria-pressed={selectedBranchId === 'all'}
						onClick={() => selectBranch('all')}
					>
						<span>All branches</span>
						<span className="tafi-branch-count">{employees.filter(isActiveEmployee).length}</span>
					</button>
					{branches.filter((branch) => branch.branch_name !== 'TAFI - HO').map((branch) => {
						const branchEmployeeCount = employees.filter((employee) => employee.branch_id === branch.branch_id && isActiveEmployee(employee)).length
						return (
							<button
								key={branch.branch_id}
								type="button"
								className={`tafi-branch-option${selectedBranchId === branch.branch_id ? ' active' : ''}`}
								aria-pressed={selectedBranchId === branch.branch_id}
								onClick={() => selectBranch(branch.branch_id)}
							>
								<span>{branch.branch_name}</span>
								<span className="tafi-branch-count">{branchEmployeeCount}</span>
							</button>
						)
					})}
				</div>
			</section>
			{tafiHeadOfficeBranch && (
				<section className="tafi-branch-panel" aria-labelledby="tafi-head-office-heading">
					<div className="tafi-employee-section-heading">
						<h2 id="tafi-head-office-heading">TAFI</h2>
					</div>
					<div className="tafi-branch-list">
						<button
							type="button"
							className={`tafi-branch-option${selectedBranchId === tafiHeadOfficeBranch.branch_id ? ' active' : ''}`}
							aria-pressed={selectedBranchId === tafiHeadOfficeBranch.branch_id}
							onClick={() => selectBranch(tafiHeadOfficeBranch.branch_id)}
						>
							<span>TAFI</span>
							<span className="tafi-branch-count">
								{employees.filter((employee) => employee.branch_id === tafiHeadOfficeBranch.branch_id && isActiveEmployee(employee)).length}
							</span>
						</button>
					</div>
				</section>
			)}
			</div>

			<section className="tafi-employee-results" aria-labelledby="tafi-employee-heading">
				{selectedEmployee ? (
					<section className="bei">
						<header className="bei-profile-hero">
							<button type="button" className="bei-back" onClick={() => {
								setSelectedEmployeeId(null)
								setIsEditingProfile(false)
								setIsEditingIdentity(false)
								setIsEditingDailyRate(false)
								setDailyRateError('')
								setDailyRateMessage('')
							}}>
								<ArrowLeft size={15} aria-hidden="true" /> All employees
							</button>
							<div className="bei-profile-main">
								<div className="bei-profile-photo">
									{currentEmployeePhoto?.imageUrl ? (
										<button
											type="button"
											className="bei-profile-avatar is-photo"
											aria-label={`View larger profile photo of ${selectedEmployee.employee_name}`}
											onClick={() => setIsEmployeePhotoExpanded(true)}
										>
											<img src={currentEmployeePhoto.imageUrl} alt="" />
										</button>
									) : (
										<span className={`bei-profile-avatar ${photoThumbs[selectedEmployee.employee_id] ? 'is-face' : 'is-placeholder'}`}><img src={photoThumbs[selectedEmployee.employee_id]?.url ?? EMPLOYEE_PLACEHOLDER_PHOTO} alt="" /></span>
									)}
									{!noWrites && (
										<label className="bei-photo-upload">
											<input
												type="file"
												accept="image/jpeg,image/png,image/webp"
												aria-label={`Upload profile photo for ${selectedEmployee.employee_name}`}
												disabled={!sessionToken || currentEmployeePhoto?.isSaving}
												onChange={uploadEmployeePhoto}
											/>
											<Camera size={13} aria-hidden="true" /> {currentEmployeePhoto?.isSaving ? 'Uploading…' : 'Change photo'}
										</label>
									)}
								</div>
								<div className="bei-profile-identity">
									<p className="bei-eyebrow">Employee profile · {selectedEmployee.branch_name === 'TAFI - HO' ? 'TAFI' : selectedEmployee.branch_name}</p>
									<h3>{selectedEmployee.employee_name}</h3>
									<div className="bei-chips">
										<span className="bei-chip"><IdCard size={13} aria-hidden="true" /> {selectedEmployee.employee_code}</span>
										<span className="bei-chip"><Briefcase size={13} aria-hidden="true" /> {selectedEmployee.employee_position || 'No position'}</span>
										{selectedEmployee.employment_classification && (
											<span className="bei-chip is-gold"><ShieldCheck size={13} aria-hidden="true" /> {selectedEmployee.employment_classification}</span>
										)}
										<span className={`bei-chip is-employment-${selectedEmployee.employment_status}`}>
											{employmentStatusTag(selectedEmployee)}
										</span>
										{!noWrites && !isEditingIdentity && (
											<button
												type="button"
												className="bei-chip is-action"
												onClick={() => {
													setIdentityForm({
														employeeCode: selectedEmployee.employee_code,
														name: selectedEmployee.employee_name,
														position: selectedEmployee.employee_position
													})
													setIdentityError('')
													setIdentityMessage('')
													setIsEditingIdentity(true)
												}}
											>
												<Pencil size={13} aria-hidden="true" /> Edit name, ID or position
											</button>
										)}
									</div>
									{currentEmployeePhoto?.error && (
										<span className="bei-photo-error" role="alert">{currentEmployeePhoto.error}</span>
									)}
									{currentEmployeePhoto?.message && (
										<span className="bei-photo-message" role="status">{currentEmployeePhoto.message}</span>
									)}
								</div>
								<div className="bei-today">
									<span>Today</span>
									<StatusPill label={todayStatusOf(selectedEmployee)} />
								</div>
							</div>
						</header>
						{isEmployeePhotoExpanded && currentEmployeePhoto?.imageUrl && (
							<div
								className="employee-photo-lightbox"
								role="dialog"
								aria-modal="true"
								aria-label={`${selectedEmployee.employee_name} profile photo`}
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
									<img src={currentEmployeePhoto.imageUrl} alt={`${selectedEmployee.employee_name} profile`} />
								</div>
							</div>
						)}

						{!noWrites && isEditingIdentity && (
							<InfoCard icon={IdCard} title="Edit name, employee ID and position" className="is-ids">
								<form className="employee-personal-form fm-theme" onSubmit={saveEmployeeIdentity}>
									<label>
										<span>Employee ID</span>
										<input
											required
											value={identityForm.employeeCode}
											onChange={(event) => setIdentityForm((current) => ({
												...current,
												employeeCode: event.target.value
											}))}
											autoComplete="off"
										/>
									</label>
									<label>
										<span>Employee name</span>
										<input
											required
											value={identityForm.name}
											onChange={(event) => setIdentityForm((current) => ({
												...current,
												name: event.target.value
											}))}
										/>
									</label>
									<label>
										<span>Position</span>
										<input
											required
											value={identityForm.position}
											onChange={(event) => setIdentityForm((current) => ({
												...current,
												position: event.target.value
											}))}
										/>
									</label>
									<div className="employee-personal-actions">
										{identityError && <p className="add-employee-error" role="alert">{identityError}</p>}
										<button
											type="button"
											className="employee-profile-cancel"
											disabled={isSavingIdentity}
											onClick={() => {
												setIdentityForm(null)
												setIdentityError('')
												setIsEditingIdentity(false)
											}}
										>
											Cancel
										</button>
										<button type="submit" className="add-employee-submit" disabled={isSavingIdentity}>
											{isSavingIdentity ? 'Saving…' : 'Save employee information'}
										</button>
									</div>
								</form>
							</InfoCard>
						)}
						{identityMessage && <p className="employee-personal-saved" role="status">{identityMessage}</p>}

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
								<strong>{formatDailyRate(selectedEmployee.daily_rate)}</strong>
								<small>basic pay per day</small>
							</div>
						</div>

						{!noWrites && isEditingProfile ? (
							<InfoCard icon={User} title="Edit personal and employment information" className="is-personal">
							<form className="employee-personal-form fm-theme" onSubmit={saveEmployeeProfile}>
								<label className="employee-personal-address">
									<span>Address</span>
									<textarea
										rows="2"
										value={profileForm.address}
										onChange={(event) => updateProfileField('address', event.target.value)}
									/>
								</label>
								<label>
									<span>Place of birth</span>
									<input
										value={profileForm.placeOfBirth}
										onChange={(event) => updateProfileField('placeOfBirth', event.target.value)}
									/>
								</label>
								<label>
									<span>Gender</span>
									<select
										value={profileForm.gender}
										onChange={(event) => updateProfileField('gender', event.target.value)}
									>
										<option value="">Not specified</option>
										<option value="Female">Female</option>
										<option value="Male">Male</option>
										<option value="Other">Other</option>
										<option value="Prefer not to say">Prefer not to say</option>
									</select>
								</label>
								<label>
									<span>Civil status</span>
									<select
										value={profileForm.civilStatus}
										onChange={(event) => updateProfileField('civilStatus', event.target.value)}
									>
										<option value="">Not specified</option>
										<option value="Single">Single</option>
										<option value="Married">Married</option>
										<option value="Widowed">Widowed</option>
										<option value="Separated">Separated</option>
									</select>
								</label>
								<label>
									<span>Birthday</span>
									<input
										type="date"
										max={todayDateKey}
										value={profileForm.birthday}
										onChange={(event) => updateProfileField('birthday', event.target.value)}
									/>
								</label>
								<div className="employee-personal-value">
									<span>Age</span>
									<strong>{getAge(profileForm.birthday)}</strong>
								</div>
								<label>
									<span>Email</span>
									<input
										type="email"
										value={profileForm.email}
										onChange={(event) => updateProfileField('email', event.target.value)}
									/>
								</label>
								<label>
									<span>Phone</span>
									<input
										type="tel"
										value={profileForm.phone}
										onChange={(event) => updateProfileField('phone', event.target.value)}
									/>
								</label>
								<label>
									<span>TIN</span>
									<input
										value={profileForm.tinNumber}
										onChange={(event) => updateProfileField('tinNumber', event.target.value)}
										autoComplete="off"
									/>
								</label>
								<label>
									<span>SSS number</span>
									<input
										value={profileForm.sssNumber}
										onChange={(event) => updateProfileField('sssNumber', event.target.value)}
										autoComplete="off"
									/>
								</label>
								<label>
									<span>Pag-IBIG number</span>
									<input
										value={profileForm.pagibigNumber}
										onChange={(event) => updateProfileField('pagibigNumber', event.target.value)}
										autoComplete="off"
									/>
								</label>
								<label>
									<span>PhilHealth number</span>
									<input
										value={profileForm.philhealthNumber}
										onChange={(event) => updateProfileField('philhealthNumber', event.target.value)}
										autoComplete="off"
									/>
								</label>
								<label>
									<span>Employee status</span>
									<select
										value={profileForm.employmentStatus}
										onChange={(event) => updateProfileField('employmentStatus', event.target.value)}
										required
									>
										<option value="active">Active</option>
										<option value="resign">Resign</option>
										<option value="awol">AWOL</option>
										<option value="terminated">Terminated</option>
										<option value="suspended">Suspended</option>
										{profileForm.employmentStatus === 'inactive' && (
											<option value="inactive">Inactive (legacy)</option>
										)}
									</select>
								</label>
								<label>
									<span>{employmentStatusDateLabels[profileForm.employmentStatus] ?? 'Employee status effective date'}</span>
									<input
										type="date"
										max={todayDateKey}
										value={profileForm.employmentStatusDate}
										onChange={(event) => updateProfileField('employmentStatusDate', event.target.value)}
									/>
								</label>
								<label>
									<span>Employment classification</span>
									<select
										value={profileForm.employmentClassification}
										onChange={(event) => updateProfileField('employmentClassification', event.target.value)}
										required
									>
										<option value="">Select employment classification</option>
										<option value="Regular">Regular</option>
										<option value="Probationary">Probationary</option>
										<option value="Trainee">Trainee</option>
										<option value="OnCall">OnCall</option>
									</select>
								</label>
								<fieldset className="employee-emergency-contact-box">
									<legend>Emergency contact</legend>
									<label>
										<span>Contact name</span>
										<input
											value={profileForm.emergencyContactName}
											onChange={(event) => updateProfileField('emergencyContactName', event.target.value)}
											autoComplete="off"
										/>
									</label>
									<label>
										<span>Contact number</span>
										<input
											type="tel"
											value={profileForm.emergencyContactNumber}
											onChange={(event) => updateProfileField('emergencyContactNumber', event.target.value)}
											autoComplete="off"
										/>
									</label>
									<label>
										<span>Relationship</span>
										<select
											value={profileForm.emergencyContactRelationship}
											onChange={(event) => updateProfileField('emergencyContactRelationship', event.target.value)}
										>
											<option value="">Select relationship</option>
											<option value="Parents">Parents</option>
											<option value="Guardian">Guardian</option>
											<option value="Sibling">Sibling</option>
											<option value="Child">Child</option>
											<option value="Relatives">Relatives</option>
											<option value="Spouse">Spouse</option>
										</select>
									</label>
								</fieldset>
								<div className="employee-employment-history-form">
									<div>
										<h5>Employment record</h5>
										<p>Enter the effective date for each employment stage.</p>
									</div>
									<label>
										<span>Trainee / date hired</span>
										<input
											type="date"
											max={todayDateKey}
											value={profileForm.hireDate}
											onChange={(event) => updateProfileField('hireDate', event.target.value)}
										/>
									</label>
									<label>
										<span>Probationary start date</span>
										<input
											type="date"
											max={todayDateKey}
											min={profileForm.hireDate || undefined}
											value={profileForm.probationaryDate}
											onChange={(event) => updateProfileField('probationaryDate', event.target.value)}
										/>
									</label>
									<label>
										<span>Regular start date</span>
										<input
											type="date"
											max={todayDateKey}
											min={profileForm.probationaryDate || profileForm.hireDate || undefined}
											value={profileForm.regularDate}
											onChange={(event) => updateProfileField('regularDate', event.target.value)}
										/>
									</label>
								</div>
								<div className="employee-personal-actions">
									{profileError && <p className="add-employee-error" role="alert">{profileError}</p>}
									<button
										type="button"
										className="employee-profile-cancel"
										disabled={isSavingProfile}
										onClick={() => {
											setProfileForm(getEmployeeProfile(selectedEmployee))
											setProfileError('')
											setIsEditingProfile(false)
										}}
									>
										Cancel
									</button>
									<button type="submit" className="add-employee-submit" disabled={isSavingProfile}>
										{isSavingProfile ? 'Saving…' : 'Save employee information'}
									</button>
								</div>
							</form>
							</InfoCard>
						) : (
							<>
							{profileMessage && <p className="employee-personal-saved" role="status">{profileMessage}</p>}
							<div className="bei-columns">
								<div className="bei-column">
									<InfoCard
										icon={User}
										title="Personal information"
										className="is-personal"
										action={!noWrites && (
											<button
												type="button"
												className="bei-card-action"
												onClick={() => {
													setProfileForm(getEmployeeProfile(selectedEmployee))
													setProfileError('')
													setProfileMessage('')
													setIsEditingProfile(true)
												}}
											>
												<Pencil size={13} aria-hidden="true" /> Edit information
											</button>
										)}
									>
										<dl className="bei-fields">
											<InfoField label="Address" icon={MapPin} value={selectedEmployee.address} wide />
											<InfoField label="Birthday" icon={Cake} value={selectedEmployee.birthday ? formatDate(selectedEmployee.birthday) : ''} />
											<InfoField label="Age" value={selectedEmployee.birthday ? `${getAge(selectedEmployee.birthday)} years old` : ''} />
											<InfoField label="Place of birth" value={selectedEmployee.place_of_birth} />
											<InfoField label="Gender" value={selectedEmployee.gender} />
											<InfoField label="Civil status" value={selectedEmployee.civil_status} />
											<InfoField label="Phone" icon={Phone} value={selectedEmployee.phone} />
											<InfoField label="Email" icon={Mail} value={selectedEmployee.email} wide />
										</dl>
									</InfoCard>
									<InfoCard icon={IdCard} title="Government IDs" className="is-ids">
										<dl className="bei-fields is-ids">
											<InfoField label="TIN" value={selectedEmployee.tin_number} />
											<InfoField label="SSS" value={selectedEmployee.sss_number} />
											<InfoField label="Pag-IBIG" value={selectedEmployee.pagibig_number} />
											<InfoField label="PhilHealth" value={selectedEmployee.philhealth_number} />
										</dl>
									</InfoCard>
									<InfoCard icon={Wallet} title="Weekly contributions" className="is-contrib">
										{isLoadingEmployeeContribution ? (
											<p className="employee-detail-empty" role="status">Loading weekly contributions…</p>
										) : employeeContributionError ? (
											<p className="employee-detail-empty error" role="alert">
												Could not load weekly contributions: {employeeContributionError}
											</p>
										) : employeeContribution ? (
											<dl className="employee-profile-fields">
												<div className="employee-profile-field">
													<dt>SSS / week</dt>
													<dd>{formatDailyRate(employeeContribution.sss)}</dd>
												</div>
												<div className="employee-profile-field">
													<dt>PhilHealth / week</dt>
													<dd>{formatDailyRate(employeeContribution.philhealth)}</dd>
												</div>
												<div className="employee-profile-field">
													<dt>Pag-IBIG / week</dt>
													<dd>{formatDailyRate(employeeContribution.pagibig)}</dd>
												</div>
											</dl>
										) : (
											<p className="employee-detail-empty">
												No weekly contributions have been saved for this employee.
											</p>
										)}
									</InfoCard>
								</div>
								<div className="bei-column">
									<InfoCard icon={Briefcase} title="Employment" className="is-employment">
										<dl className="bei-fields">
											<InfoField label="Branch" value={selectedEmployee.branch_name === 'TAFI - HO' ? 'TAFI' : selectedEmployee.branch_name} />
											<InfoField label="Position" value={selectedEmployee.employee_position} />
											<InfoField label="Employment type" value={selectedEmployee.employment_classification} />
											<InfoField
												label="Employee status"
												value={`${employmentStatusLabels[selectedEmployee.employment_status] ?? selectedEmployee.employment_status}${isActiveEmployee(selectedEmployee) && selectedEmployee.employment_status_date ? ` · since ${formatDate(selectedEmployee.employment_status_date)}` : ''}`}
											/>
											{!isActiveEmployee(selectedEmployee) && (
												<InfoField
													label={employmentStatusDateLabels[selectedEmployee.employment_status] ?? 'Status date'}
													value={selectedEmployee.employment_status_date ? formatDate(selectedEmployee.employment_status_date) : ''}
												/>
											)}
										</dl>
										<ol className="bei-timeline" aria-label="Employment record">
											{[
												{ label: 'Trainee / hired', date: selectedEmployee.hire_date },
												{ label: 'Probationary', date: selectedEmployee.probationary_start_date },
												{ label: 'Regular', date: selectedEmployee.regular_start_date }
											].map((step) => (
												<li key={step.label} className={step.date ? 'is-done' : ''}>
													<span className="bei-timeline-dot" aria-hidden="true" />
													<div>
														<strong>{step.label}</strong>
														<small>{step.date ? formatDate(step.date) : 'Not yet'}</small>
													</div>
												</li>
											))}
										</ol>
									</InfoCard>
									<InfoCard icon={Phone} title="Emergency contact" className="is-emergency">
										<dl className="bei-fields">
											<InfoField label="Contact name" value={selectedEmployee.emergency_contact_name} wide />
											<InfoField label="Contact number" icon={Phone} value={selectedEmployee.emergency_contact_number} />
											<InfoField label="Relationship" value={selectedEmployee.emergency_contact_relationship} />
										</dl>
									</InfoCard>
									<InfoCard
										icon={Wallet}
										title="Payroll"
										className="is-payroll"
										action={!noWrites && !isEditingDailyRate && (
											<button
												type="button"
												className="bei-card-action"
												onClick={() => {
													setDailyRateInput(selectedEmployee.daily_rate == null
														? ''
														: String(selectedEmployee.daily_rate))
													setDailyRateError('')
													setDailyRateMessage('')
													setIsEditingDailyRate(true)
												}}
											>
												<Pencil size={13} aria-hidden="true" /> Edit daily rate
											</button>
										)}
									>
										{!noWrites && isEditingDailyRate ? (
										<form className="daily-rate-form fm-theme" onSubmit={saveEmployeeDailyRate}>
											<label htmlFor="tafi-employee-daily-rate">Daily rate</label>
											<div className="daily-rate-input-row">
												<span>₱</span>
												<input
													id="tafi-employee-daily-rate"
													type="number"
													min="0"
													step="0.01"
													required
													value={dailyRateInput}
													onChange={(event) => setDailyRateInput(event.target.value)}
													placeholder="0.00"
												/>
												<button type="submit" className="add-employee-submit" disabled={isSavingDailyRate}>
													{isSavingDailyRate ? 'Saving…' : 'Save rate'}
												</button>
												<button
													type="button"
													className="employee-profile-cancel"
													disabled={isSavingDailyRate}
													onClick={() => {
														setDailyRateInput(String(selectedEmployee.daily_rate ?? ''))
														setDailyRateError('')
														setIsEditingDailyRate(false)
													}}
												>
													Cancel
												</button>
											</div>
											{dailyRateError && <p className="add-employee-error" role="alert">{dailyRateError}</p>}
										</form>
										) : (
											<dl className="bei-fields">
												<InfoField label="Current daily rate" value={formatDailyRate(selectedEmployee.daily_rate)} wide />
											</dl>
										)}
										{dailyRateMessage && <p className="employee-personal-saved" role="status">{dailyRateMessage}</p>}
									</InfoCard>
								</div>
							</div>
							</>
						)}

						<div className="bei-section">
							<TafiEmployeeDocuments
								sessionToken={sessionToken}
								employeeId={selectedEmployee.employee_id}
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
											{selectedEmployee.branch_name !== 'TAFI - HO' && (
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
											)}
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
														const shiftLabel = formatShiftLabel(record?.shift)
														const displayedShiftLabel = selectedEmployee.branch_name !== 'TAFI - HO'
															&& ['present', 'present_late', 'half_day'].includes(status)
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
				) : (
					<>
						<section className="bei">
							<header className="bei-hero">
								<div className="bei-hero-text">
									<p className="bei-eyebrow">{selectedBranch?.branch_name === 'TAFI - HO' ? 'TAFI' : selectedBranch?.branch_name ?? 'All branches'}</p>
									<h3 id="tafi-employee-heading">Employee Information</h3>
									<p>{selectedBranchId === 'all' ? 'Every branch roster' : 'Branch roster'} and today’s attendance. Click an employee to see the full profile.</p>
									{!noWrites && (
										<button
											type="button"
											className="add-employee-button"
											disabled={isLoading || !branches.length || isSavingEmployee}
											onClick={() => {
												setEmployeeFormError('')
												setNewEmployeeBranchId(selectedBranchId === 'all' ? '' : selectedBranchId)
												setIsAddFormOpen(true)
											}}
										>
											{isSavingEmployee ? 'Saving…' : '+ Add employee'}
										</button>
									)}
								</div>
								<div className="bei-hero-stats is-five">
									<div className="bei-hero-stat is-total">
										<Users size={16} aria-hidden="true" />
										<strong>{activeEmployees.length}</strong>
										<span>Employees</span>
									</div>
									<div className="bei-hero-stat is-present"><strong>{todayCounts.present}</strong><span>Present</span></div>
									<div className="bei-hero-stat is-late"><strong>{todayCounts.late}</strong><span>Late</span></div>
									<div className="bei-hero-stat is-absent"><strong>{todayCounts.absent}</strong><span>Absent</span></div>
									<div className="bei-hero-stat is-leave"><strong>{todayCounts.leave}</strong><span>Leave / off</span></div>
								</div>
							</header>

							{isLoading && <p className="contribution-message" role="status">Loading employees from the database…</p>}
							{errorMessage && <p className="contribution-message error" role="alert">{errorMessage}</p>}
							{todayError && <p className="contribution-message error" role="alert">Today’s attendance could not be loaded: {todayError}</p>}
							{!noWrites && isAddFormOpen && (
								<FormModal
									title="Add employee"
									subtitle="Create the employee record. More details can be added on their profile afterwards."
									icon={UserPlus}
									busy={isSavingEmployee}
									onClose={() => setIsAddFormOpen(false)}
								>
								<form className="add-employee-form tafi-employee-create-form" onSubmit={addEmployee}>
									{employeeFormError && <p className="add-employee-error" role="alert">{employeeFormError}</p>}
									<label>
										<span>Employee ID</span>
										<input
											required
											value={newEmployeeCode}
											onChange={(event) => setNewEmployeeCode(event.target.value)}
											placeholder="Enter employee ID"
										/>
									</label>
									<label>
										<span>Full name</span>
										<input
											required
											value={newEmployeeName}
											onChange={(event) => setNewEmployeeName(event.target.value)}
											placeholder="Enter employee name"
										/>
									</label>
									<label>
										<span>Position</span>
										<input
											required
											value={newEmployeePosition}
											onChange={(event) => setNewEmployeePosition(event.target.value)}
											placeholder="Enter job position"
										/>
									</label>
									<label>
										<span>Branch</span>
										<select
											required
											value={newEmployeeBranchId}
											onChange={(event) => setNewEmployeeBranchId(event.target.value)}
										>
											<option value="">Select a branch</option>
											{branches.map((branch) => (
												<option key={branch.branch_id} value={branch.branch_id}>
													{branch.branch_name}
												</option>
											))}
										</select>
									</label>
									<div className="fm-actions">
										<button type="button" onClick={() => setIsAddFormOpen(false)} disabled={isSavingEmployee}>Cancel</button>
										<button type="submit" className="add-employee-submit" disabled={isSavingEmployee}>
											{isSavingEmployee ? 'Saving…' : 'Save employee'}
										</button>
									</div>
								</form>
								</FormModal>
							)}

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
								<label className="bei-select">
									<span>Status</span>
									<select value={employmentStatusFilter} onChange={(event) => setEmploymentStatusFilter(event.target.value)}>
										<option value="all">All statuses</option>
										<option value="active">Active</option>
										<option value="resign">Resign</option>
										<option value="awol">AWOL</option>
										<option value="terminated">Terminated</option>
										<option value="suspended">Suspended</option>
										<option value="inactive">Inactive (legacy)</option>
									</select>
								</label>
								<label className="bei-select">
									<span>Sort</span>
									<select value={employeeSortOrder} onChange={(event) => setEmployeeSortOrder(event.target.value)}>
										<option value="asc">Name A–Z</option>
										<option value="desc">Name Z–A</option>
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
												{todayCounts[filter.value]}
											</span>
										</button>
									))}
								</div>
							</div>

							{!isLoading && !errorMessage && (employeeResults.length === 0 ? (
								<p className="bei-empty">
									{filteredEmployees.length
										? 'No employees match your search or selected filters.'
										: branches.length
											? 'There are no employees for this branch.'
											: 'No branches have been created yet.'}
								</p>
							) : (
								<ul className="bei-grid is-cards">
									{employeeResults.map((employee) => (
										<li key={employee.employee_id}>
											<button
												type="button"
												className={`bei-employee-card is-tone-${statusTone(todayStatusOf(employee))}`}
												aria-label={`View details for ${employee.employee_name}`}
												onClick={() => {
													setSelectedEmployeeId(employee.employee_id)
													setProfileForm(getEmployeeProfile(employee))
													setIsEditingProfile(false)
													setProfileError('')
													setProfileMessage('')
													setIsEditingIdentity(false)
													setIdentityError('')
													setIdentityMessage('')
													setIsEditingDailyRate(false)
													setDailyRateError('')
													setDailyRateMessage('')
												}}
											>
												<span className="bei-card-top">
													<span className={`bei-avatar ${photoThumbs[employee.employee_id] ? 'is-face' : 'is-placeholder'}`}>
														<img src={photoThumbs[employee.employee_id]?.url ?? EMPLOYEE_PLACEHOLDER_PHOTO} alt="" />
														<i className="bei-avatar-dot" aria-hidden="true" />
													</span>
													<StatusPill label={todayStatusOf(employee)} />
												</span>
												<span className="bei-employee-text">
													<strong title={employee.employee_name}>{employee.employee_name}</strong>
													<span>{employee.employee_position || 'No position'}</span>
												</span>
												<span className="bei-employee-tags">
													<span>{employee.employee_code}</span>
													{employee.employment_classification && <span className="is-class">{employee.employment_classification}</span>}
													{selectedBranchId === 'all' && employee.branch_name && (
														<span className="is-branch">{employee.branch_name === 'TAFI - HO' ? 'TAFI' : employee.branch_name}</span>
													)}
													{employee.employment_status && employee.employment_status !== 'active' && (
														<span className="is-warning">{employmentStatusTag(employee)}</span>
													)}
												</span>
												<span className="bei-employee-foot">
													View profile
													<ChevronRight size={16} aria-hidden="true" className="bei-employee-arrow" />
												</span>
											</button>
										</li>
									))}
								</ul>
							))}
							<p className="bei-count">Showing {employeeResults.length} of {filteredEmployees.length} employee records{notCounted > 0 && ` · ${notCounted} no longer active, not counted above`}</p>
						</section>
					</>
				)}
			</section>
		</div>
	)
}
