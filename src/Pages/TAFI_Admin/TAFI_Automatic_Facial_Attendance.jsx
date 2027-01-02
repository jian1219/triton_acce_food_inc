import { useEffect, useState } from 'react'
import { CheckCircle2, LoaderCircle, Pencil, Send, Trash2 } from 'lucide-react'
import ChangeShiftModal from '../Super_Admin/Change_Shift_Modal'
import { FaceOvertimeTimes } from '../../components/FaceOvertime'
import { TafiTimeRequests } from '../../components/AttendanceTimeRequests'
import { useFaceOvertime } from '../../lib/faceOvertime'
import { useConfirm } from '../../lib/ConfirmationContext'
import {
	createTafiAdminFacialEnrollmentRequest,
	deleteTafiAdminFaceTemplate,
	listTafiAdminBranches,
	listTafiAdminFaceOvertime,
	listTafiAdminFacialAttendanceProgress,
	listTafiAdminFaceEnrollmentEmployees,
	listTafiAdminFaceEnrollments
} from '../../lib/supabase'

const attendanceStatusLabels = {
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

const nextFacialScanLabels = {
	IN_SHIFT_1: 'Next: IN for shift 1',
	OUT_SHIFT_1: 'Next: OUT for shift 1',
	IN_SHIFT_2: 'Next: IN for shift 2',
	OUT_SHIFT_2: 'Next: OUT for shift 2',
	COMPLETE: 'All required scans complete',
	INVALID: 'Invalid sequence — admin review required',
	SELECT_SHIFT: 'Shift not selected'
}

function getManilaDateKey() {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: 'Asia/Manila',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(new Date())
	const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
	return `${values.year}-${values.month}-${values.day}`
}

function formatManilaTime(value) {
	if (!value) return '—'
	const date = new Date(value)
	if (Number.isNaN(date.getTime())) return '—'
	return new Intl.DateTimeFormat('en-PH', {
		timeZone: 'Asia/Manila',
		hour: 'numeric',
		minute: '2-digit'
	}).format(date)
}

// role: 'super_admin' in the Control Center, where shifts can be changed.
export default function TafiAutomaticFacialAttendance({ sessionToken, role }) {
	const confirm = useConfirm()
	const [branches, setBranches] = useState([])
	const [selectedBranchId, setSelectedBranchId] = useState('')
	const [employees, setEmployees] = useState([])
	const [enrollments, setEnrollments] = useState([])
	const [attendanceProgress, setAttendanceProgress] = useState([])
	const [selectedEmployeeCode, setSelectedEmployeeCode] = useState('')
	const [attendanceDate, setAttendanceDate] = useState(getManilaDateKey)
	const [hasEmployeeConsent, setHasEmployeeConsent] = useState(false)
	const [isLoadingBranches, setIsLoadingBranches] = useState(true)
	const [isLoadingBranchData, setIsLoadingBranchData] = useState(false)
	const [isLoadingAttendance, setIsLoadingAttendance] = useState(true)
	const [isRequestingEnrollment, setIsRequestingEnrollment] = useState(false)
	const [deletingEmployeeCode, setDeletingEmployeeCode] = useState('')
	const [errorMessage, setErrorMessage] = useState('')
	const [attendanceError, setAttendanceError] = useState('')
	const canChangeShift = role === 'super_admin'
	const [changingShift, setChangingShift] = useState(null) // the employee's row
	const [shiftMessage, setShiftMessage] = useState('')
	const [refreshCount, setRefreshCount] = useState(0)
	const [statusMessage, setStatusMessage] = useState('')

	useEffect(() => {
		const timerId = window.setInterval(() => {
			setAttendanceDate(getManilaDateKey())
		}, 60_000)
		return () => window.clearInterval(timerId)
	}, [])

	useEffect(() => {
		let isCurrent = true
		const loadBranches = async () => {
			setIsLoadingBranches(true)
			setErrorMessage('')
			const { data, error } = await listTafiAdminBranches(sessionToken)
			if (!isCurrent) return
			setIsLoadingBranches(false)
			if (error) {
				setErrorMessage(error.message)
				return
			}

			const nextBranches = data ?? []
			setBranches(nextBranches)
			setSelectedBranchId((current) => (
				nextBranches.some((branch) => branch.branch_id === current)
					? current
					: nextBranches[0]?.branch_id ?? ''
			))
		}

		void loadBranches()
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	useEffect(() => {
		if (!sessionToken || !selectedBranchId) return undefined

		let isCurrent = true
		const loadBranchEnrollments = async () => {
			setIsLoadingBranchData(true)
			setErrorMessage('')
			setStatusMessage('')
			const [employeeResult, enrollmentResult] = await Promise.all([
				listTafiAdminFaceEnrollmentEmployees(sessionToken, selectedBranchId),
				listTafiAdminFaceEnrollments(sessionToken, selectedBranchId)
			])
			if (!isCurrent) return
			setIsLoadingBranchData(false)
			const error = employeeResult.error ?? enrollmentResult.error
			if (error) {
				setErrorMessage(error.message)
				setEmployees([])
				setEnrollments([])
				return
			}

			const nextEmployees = employeeResult.data ?? []
			setEmployees(nextEmployees)
			setEnrollments(enrollmentResult.data ?? [])
			setSelectedEmployeeCode((current) => (
				nextEmployees.some((employee) => employee.employee_code === current)
					? current
					: nextEmployees[0]?.employee_code ?? ''
			))
			setHasEmployeeConsent(false)
		}

		void loadBranchEnrollments()
		return () => {
			isCurrent = false
		}
	}, [selectedBranchId, sessionToken])

	useEffect(() => {
		if (!sessionToken || !selectedBranchId) return undefined

		let isCurrent = true
		let isRefreshing = false
		let hasLoaded = false
		const refreshAttendance = async () => {
			if (isRefreshing) return
			isRefreshing = true
			if (!hasLoaded) setIsLoadingAttendance(true)
			const { data, error } = await listTafiAdminFacialAttendanceProgress(
				sessionToken,
				selectedBranchId,
				attendanceDate
			)
			if (!isCurrent) return

			if (error) {
				setAttendanceError(error.message)
			} else {
				setAttendanceError('')
				setAttendanceProgress(data ?? [])
			}
			setIsLoadingAttendance(false)
			hasLoaded = true
			isRefreshing = false
		}

		void refreshAttendance()
		const timerId = window.setInterval(refreshAttendance, 30_000)
		window.addEventListener('focus', refreshAttendance)
		return () => {
			isCurrent = false
			window.clearInterval(timerId)
			window.removeEventListener('focus', refreshAttendance)
		}
	}, [attendanceDate, selectedBranchId, sessionToken, refreshCount])

	const { rows: overtimeRows } = useFaceOvertime(
		() => listTafiAdminFaceOvertime(sessionToken, selectedBranchId, attendanceDate, attendanceDate),
		sessionToken && selectedBranchId ? `${sessionToken}:${selectedBranchId}:${attendanceDate}` : ''
	)
	const selectedBranch = branches.find((branch) => branch.branch_id === selectedBranchId)
	const selectedEmployee = employees.find(
		(employee) => employee.employee_code === selectedEmployeeCode
	)
	const selectedProfileCount = Number(selectedEmployee?.profile_count) || 0

	const requestTabletEnrollment = async () => {
		if (!selectedBranchId || !selectedEmployeeCode || !hasEmployeeConsent) return

		setIsRequestingEnrollment(true)
		setErrorMessage('')
		setStatusMessage('')
		const { data, error } = await createTafiAdminFacialEnrollmentRequest(
			sessionToken,
			selectedBranchId,
			selectedEmployeeCode,
			true
		)
		setIsRequestingEnrollment(false)
		if (error) {
			setErrorMessage(error.message)
			return
		}
		if (!data) {
			setErrorMessage('The tablet enrollment request was not confirmed.')
			return
		}

		setHasEmployeeConsent(false)
		const profileDescription = selectedProfileCount === 0
			? 'primary appearance profile'
			: 'alternate appearance profile'
		setStatusMessage(
			`Request sent to ${selectedBranch?.branch_name ?? 'the branch'} tablet for ${profileDescription} enrollment. Complete capture on the attendance tablet.`
		)
	}

	const removeEnrollment = async (enrollment) => {
		const accepted = await confirm({
			title: 'Remove this face enrollment?',
			message: `Remove all stored face profiles for ${enrollment.employee_name} at ${selectedBranch?.branch_name ?? 'this branch'}? Attendance records will not be changed.`,
			confirmLabel: 'Remove enrollment'
		})
		if (!accepted) return

		setDeletingEmployeeCode(enrollment.employee_code)
		setErrorMessage('')
		setStatusMessage('')
		const { data, error } = await deleteTafiAdminFaceTemplate(
			sessionToken,
			selectedBranchId,
			enrollment.employee_code
		)
		setDeletingEmployeeCode('')
		if (error) {
			setErrorMessage(error.message)
			return
		}
		if (data !== true) {
			setErrorMessage('The face enrollment was not confirmed as removed.')
			return
		}

		setEnrollments((current) => current.filter(
			(item) => item.employee_code !== enrollment.employee_code
		))
		setEmployees((current) => current.map((employee) => (
			employee.employee_code === enrollment.employee_code
				? { ...employee, profile_count: 0 }
				: employee
		)))
		setStatusMessage(`Face enrollment removed for ${enrollment.employee_name}. Attendance history was kept.`)
	}

	return (
		<section className="branch-face-attendance">
			{changingShift && (
				<ChangeShiftModal
					employee={{ branchId: selectedBranchId, code: changingShift.employee_code, name: changingShift.employee_name ?? changingShift.employee_code }}
					date={attendanceDate}
					dateLabel={`Today · ${selectedBranch?.branch_name ?? ''}`}
					onClose={() => setChangingShift(null)}
					onSaved={(message) => {
						setChangingShift(null)
						setShiftMessage(message)
						setRefreshCount((count) => count + 1)
					}}
				/>
			)}
			<header className="branch-face-header">
				<div>
					<p className="branch-face-eyebrow">Employee management</p>
					<h2>Automatic Facial Attendance</h2>
					<p>View today’s attendance and manage face enrollment for a branch. Enrollment requests are completed on that branch’s attendance tablet.</p>
				</div>
				<label className="branch-face-date tafi-face-branch-selector">
					<span>Branch</span>
					<select
						value={selectedBranchId}
						disabled={isLoadingBranches || !branches.length}
						onChange={(event) => {
							setSelectedBranchId(event.target.value)
							setHasEmployeeConsent(false)
						}}
					>
						<option value="">
							{isLoadingBranches ? 'Loading branches…' : 'Select a branch'}
						</option>
						{branches.map((branch) => (
							<option key={branch.branch_id} value={branch.branch_id}>
								{branch.branch_name}
							</option>
						))}
					</select>
				</label>
			</header>

			{errorMessage && (
				<p className="branch-face-message error" role="alert">{errorMessage}</p>
			)}
			{statusMessage && (
				<p className="branch-face-message success" role="status">{statusMessage}</p>
			)}

			<TafiTimeRequests sessionToken={sessionToken} onChanged={() => setRefreshCount((count) => count + 1)} />

			<section data-part="tafi-faces#today" className="branch-face-card branch-face-record-card">
				<div className="branch-face-today-list">
					<h4>Today’s attendance</h4>
					{shiftMessage && <p className="branch-face-message success" role="status">{shiftMessage}</p>}
					{attendanceError && (
						<p className="branch-face-message error" role="alert">{attendanceError}</p>
					)}
					{!selectedBranchId ? (
						<p>{isLoadingBranches ? 'Loading branches…' : 'Select a branch to view attendance.'}</p>
					) : isLoadingAttendance ? (
						<p role="status">Loading attendance…</p>
					) : attendanceError ? null : attendanceProgress.length === 0 ? (
						<p>No active employees found for this branch.</p>
					) : (
						<div className="branch-face-today-table-wrap">
							<table className="branch-face-today-table" aria-label="Daily shift attendance and scan times">
								<thead>
									<tr>
										<th scope="col">Employee</th>
										<th scope="col">Shift</th>
										<th scope="col">Shift 1 IN</th>
										<th scope="col">Shift 1 OUT</th>
										<th scope="col">Shift 2 IN</th>
										<th scope="col">Shift 2 OUT</th>
										<th scope="col">Overtime</th>
										<th scope="col">Attendance</th>
									</tr>
								</thead>
								<tbody>
									{attendanceProgress.map((progress) => {
										const isInvalid = progress.is_invalid === true
										const isRecorded = progress.attendance_status !== 'not_marked' && !isInvalid
										return (
											<tr key={progress.employee_code}>
												<td>
													<strong>{progress.employee_name ?? progress.employee_code}</strong>
													<small>{progress.employee_code}</small>
												</td>
												<td>
													{progress.shift ?? '—'}
													{canChangeShift && (
														<button data-write
															type="button"
															className="mt-1.5 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50"
															aria-label={`Change shift of ${progress.employee_name ?? progress.employee_code}`}
															onClick={() => {
																setShiftMessage('')
																setChangingShift(progress)
															}}
														>
															<Pencil size={13} aria-hidden="true" /> Change
														</button>
													)}
												</td>
												<td>{formatManilaTime(progress.shift_1_in_at)}</td>
												<td>{formatManilaTime(progress.shift_1_out_at)}</td>
												<td>{formatManilaTime(progress.shift_2_in_at)}</td>
												<td>{formatManilaTime(progress.shift_2_out_at)}</td>
												<td><FaceOvertimeTimes rows={overtimeRows.filter((row) => row.employee_code === progress.employee_code)} /></td>
												<td>
													<span className={`branch-face-status${isInvalid ? ' invalid' : isRecorded ? ' marked' : ''}`}>
														{isInvalid
															? 'Invalid'
															: attendanceStatusLabels[progress.attendance_status] ?? 'Not marked'}
													</span>
													{progress.scans_required > 0 && (
														<small className="branch-face-table-progress">
															{progress.scans_completed}/{progress.scans_required} scans ·{' '}
															{nextFacialScanLabels[progress.next_action] ?? ''}
														</small>
													)}
													{progress.late_minutes > 0 && (
														<small className="branch-face-table-progress">
															Total late: {progress.late_minutes} minutes
														</small>
													)}
												</td>
											</tr>
										)
									})}
								</tbody>
							</table>
						</div>
					)}
				</div>
			</section>

			<section data-part="tafi-faces#enroll" className="branch-face-card branch-face-enrollment-card">
				<div className="branch-face-card-heading">
					<div className="branch-face-card-icon"><CheckCircle2 size={19} /></div>
					<div>
						<h3>Enroll employee appearance on tablet</h3>
						<p>Verify the employee’s identity and consent, then request five guided face positions from the selected branch’s attendance tablet. Only face templates are stored; camera images are not saved.</p>
					</div>
				</div>

				{isLoadingBranches || isLoadingBranchData ? (
					<p className="branch-face-enrolled-list" role="status">Loading branch enrollment data…</p>
				) : selectedBranchId ? (
					<>
						<div data-write className="branch-face-enroll-controls">
							<label className="branch-face-field">
								<span>Employee</span>
								<select
									value={selectedEmployeeCode}
									onChange={(event) => {
										setSelectedEmployeeCode(event.target.value)
										setHasEmployeeConsent(false)
									}}
									disabled={!employees.length || isRequestingEnrollment}
								>
									<option value="">Select an employee</option>
									{employees.map((employee) => (
										<option key={employee.employee_id} value={employee.employee_code}>
											{employee.employee_name} · {employee.employee_code}
											{Number(employee.profile_count) > 0
												? ` (${employee.profile_count}/2 appearance profiles)`
												: ''}
										</option>
									))}
								</select>
							</label>
							<label className="branch-face-consent">
								<input
									type="checkbox"
									checked={hasEmployeeConsent}
									onChange={(event) => setHasEmployeeConsent(event.target.checked)}
									disabled={!selectedEmployee || isRequestingEnrollment}
								/>
								<span>I verified this employee’s identity and they agreed to capture or update their face appearance profile.</span>
							</label>
							<button
								type="button"
								className="branch-face-primary-button"
								onClick={requestTabletEnrollment}
								disabled={!selectedEmployeeCode || !hasEmployeeConsent || isRequestingEnrollment}
							>
								{isRequestingEnrollment
									? <LoaderCircle size={17} className="spin" />
									: <Send size={17} />}
								{isRequestingEnrollment
									? 'Sending request…'
									: selectedProfileCount === 0
										? 'Enroll primary appearance on tablet'
										: selectedProfileCount === 1
											? 'Add alternate appearance on tablet'
											: 'Update alternate appearance on tablet'}
							</button>
						</div>

						<div className="branch-face-enrolled-list">
							<h4>Enrolled employees <span>{enrollments.length}</span></h4>
							{!employees.length ? (
								<p>No active employees are listed for this branch.</p>
							) : enrollments.length === 0 ? (
								<p>No employees have enrolled a face template yet.</p>
							) : enrollments.map((enrollment) => (
								<div className="branch-face-employee-row" key={enrollment.employee_code}>
									<span className="branch-face-avatar">
										{enrollment.employee_name?.charAt(0) ?? '?'}
									</span>
									<div>
										<strong>{enrollment.employee_name}</strong>
										<small>{enrollment.employee_code}</small>
									</div>
									<span className="branch-face-enrolled-date">
										{Number(enrollment.profile_count) || 1} of 2 appearance profiles · Updated{' '}
										{new Date(enrollment.enrolled_at).toLocaleDateString()}
									</span>
									<button data-write
										type="button"
										className="branch-face-delete-button"
										aria-label={`Remove face enrollment for ${enrollment.employee_name}`}
										disabled={Boolean(deletingEmployeeCode)}
										onClick={() => removeEnrollment(enrollment)}
									>
										{deletingEmployeeCode === enrollment.employee_code
											? <LoaderCircle size={16} className="spin" />
											: <Trash2 size={16} />}
									</button>
								</div>
							))}
						</div>
					</>
				) : (
					<p className="branch-face-enrolled-list">Select a branch to manage face enrollments.</p>
				)}
				<p className="branch-face-privacy-note">
					Face templates are sensitive biometric data. Enroll only with the employee’s permission. Removing an enrollment deletes the templates but does not delete attendance history.
				</p>
			</section>
		</section>
	)
}