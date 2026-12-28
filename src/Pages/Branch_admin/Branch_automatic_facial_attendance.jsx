import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, CameraOff, CheckCircle2, Eye, EyeOff, LoaderCircle, LogOut, ScanFace, Trash2 } from 'lucide-react'
import {
  cancelBranchFacialEnrollmentRequest,
  claimBranchFacialEnrollmentRequest,
  deleteBranchFacialPunch,
  getBranchAttendanceMode,
  getBranchManualAttendanceEnabled,
  getBranchAttendancePeriodControl,
  listBranchAttendance,
  listBranchEmployeeShifts,
  listBranchFacialAttendanceProgress,
  listBranchFaceEnrollments,
  listBranchFaceTemplates,
  markBranchFacialAttendance,
  saveBranchFaceTemplateForTabletRequest,
  setBranchAttendanceMode,
  setBranchEmployeeShift
} from '../../lib/supabase'
import { useConfirm } from '../../lib/ConfirmationContext'
import {
  combineFaceEmbeddings,
  findFaceMatch,
  loadLocalFaceRecognizer,
  readFaceBoundingBox,
  readFaceCaptureSample,
  readFaceEmbedding
} from '../../lib/localFaceRecognition'
import { getBranchEmployees } from './branchEmployees'
import { isSingleShift, shiftChoices, useBranchShifts } from '../../lib/attendanceShifts'
import { clockLabel, useAttendanceScanRules } from '../../lib/attendanceScanRules'

const FACE_CENTER_MAX_YAW = 0.18
const FACE_SIDE_MIN_YAW = 0.2
const FACE_SIDE_MAX_YAW = 0.7
const FACE_CAPTURE_TIMEOUT_MS = 10_000

const nextFacialScanLabels = {
  IN_SHIFT_1: 'Next: IN for shift 1',
  OUT_SHIFT_1: 'Next: OUT for shift 1',
  IN_SHIFT_2: 'Next: IN for shift 2',
  OUT_SHIFT_2: 'Next: OUT for shift 2',
  COMPLETE: 'All required scans complete',
  INVALID: 'Invalid sequence — admin review required',
  SELECT_SHIFT: 'Shift not selected'
}

// lastOut: the last time out of the day (Super Admin > Shift schedules > Scan time rules), '11:30 PM'.
function getNextFacialScanLabel(progress, lastOut) {
  if (isSingleShift(progress?.shift) && progress.next_action === 'OUT_SHIFT_1') {
    return `Next: OUT by ${lastOut}`
  }
  if (progress?.shift && progress.next_action === 'OUT_SHIFT_2') {
    return `Next: OUT for shift 2 by ${lastOut}`
  }
  return nextFacialScanLabels[progress?.next_action] ?? ''
}

const facialScanResultMessages = {
  scan_in_recorded: 'IN scan recorded.',
  scan_in_recorded_late: 'Late IN scan recorded.',
  half_day: 'OUT scan recorded. Half Day attendance recorded.',
  present: 'OUT scan recorded. Present attendance recorded.',
  present_late: 'OUT scan recorded. Present (Late) attendance recorded.',
  invalid: 'This attendance day is invalid and needs TAFI Admin review.',
  already_recorded: 'Attendance is already complete for today.'
}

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

function getFaceOverlayViewBox(sourceWidth, sourceHeight, frameWidth, frameHeight) {
  if (!sourceWidth || !sourceHeight || !frameWidth || !frameHeight) {
    return `0 0 ${sourceWidth || 1} ${sourceHeight || 1}`
  }

  const sourceAspect = sourceWidth / sourceHeight
  const frameAspect = frameWidth / frameHeight
  if (frameAspect > sourceAspect) {
    const visibleHeight = sourceWidth / frameAspect
    return `0 ${(sourceHeight - visibleHeight) / 2} ${sourceWidth} ${visibleHeight}`
  }

  const visibleWidth = sourceHeight * frameAspect
  return `${(sourceWidth - visibleWidth) / 2} 0 ${visibleWidth} ${sourceHeight}`
}

export default function BranchAutomaticFacialAttendance({
  branchAdmin,
  tabletLayout = false,
  onTabletLogout
}) {
  const confirm = useConfirm()
  const sessionToken = branchAdmin?.session_token
  const { codes: shiftCodes } = useBranchShifts({ sessionToken })
  const scanRules = useAttendanceScanRules()
  const lastOutLabel = clockLabel(scanRules.last_out_until)
  const isTafiHeadOffice = branchAdmin?.branch_name?.trim().toLowerCase() === 'tafi - ho'
  const [attendanceDate, setAttendanceDate] = useState(getManilaDateKey)
  const todayLabel = new Intl.DateTimeFormat(undefined, {
    timeZone: 'Asia/Manila',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  }).format(new Date(`${attendanceDate}T00:00:00+08:00`))
  const isViewingPastDate = !tabletLayout && attendanceDate < getManilaDateKey()
  const videoRef = useRef(null)
  const cameraFrameRef = useRef(null)
  const streamRef = useRef(null)
  const humanRef = useRef(null)
  const [liveFaceOverlay, setLiveFaceOverlay] = useState(null)
  const [employees, setEmployees] = useState([])
  const [templates, setTemplates] = useState([])
  const [attendanceRecords, setAttendanceRecords] = useState([])
  const [facialAttendanceProgress, setFacialAttendanceProgress] = useState([])
  const [assignedShifts, setAssignedShifts] = useState(() => new Map())
  const [savingShiftCode, setSavingShiftCode] = useState('')
  const [attendanceMode, setAttendanceMode] = useState(null)
  const [manualAttendanceEnabled, setManualAttendanceEnabled] = useState(true)
  const [isAttendancePeriodLocked, setIsAttendancePeriodLocked] = useState(false)
  const [isLoading, setIsLoading] = useState(Boolean(sessionToken))
  const [isLoadingModel, setIsLoadingModel] = useState(false)
  const [isCameraReady, setIsCameraReady] = useState(false)
  const [isTodayAttendanceVisible, setIsTodayAttendanceVisible] = useState(false)
  const [isSavingMode, setIsSavingMode] = useState(false)
  const [isEnrolling, setIsEnrolling] = useState(false)
  const [isCancellingTabletEnrollment, setIsCancellingTabletEnrollment] = useState(false)
  const [deletingPunchKey, setDeletingPunchKey] = useState('')
  const [tabletEnrollmentRequest, setTabletEnrollmentRequest] = useState(null)
  const [isScanning, setIsScanning] = useState(false)
  const tabletEnrollmentRequestId = tabletEnrollmentRequest?.request_id
  const [errorMessage, setErrorMessage] = useState(() => sessionToken
    ? ''
    : 'Your Branch Admin session is missing. Please sign in again.')
  const [statusMessage, setStatusMessage] = useState('')

  const employeeByCode = useMemo(
    () => new Map(employees.map((employee) => [employee.id, employee])),
    [employees]
  )
  const attendanceStatusByEmployee = useMemo(
    () => new Map(attendanceRecords.map((record) => [record.employee_code, record.status])),
    [attendanceRecords]
  )
  const facialProgressByEmployee = useMemo(
    () => new Map(facialAttendanceProgress.map((progress) => [progress.employee_code, progress])),
    [facialAttendanceProgress]
  )
  const deleteFacialPunch = async (employee, punchNumber, punchLabel) => {
    if (!sessionToken || !isTafiHeadOffice || tabletLayout || attendanceDate !== getManilaDateKey()) return

    const accepted = await confirm({
      title: 'Delete this punch and later punches?',
      message: `Delete ${employee.name}'s ${punchLabel} and all later facial punches for today? Attendance will be recalculated. This cannot be undone.`,
      confirmLabel: 'Delete punches'
    })
    if (!accepted) return

    setDeletingPunchKey(`${employee.id}:${punchNumber}`)
    setErrorMessage('')
    setStatusMessage('')
    let deletionSucceeded = false
    try {
      const { data, error } = await deleteBranchFacialPunch(
        sessionToken,
        attendanceDate,
        employee.id,
        punchNumber
      )
      if (error) throw error
      if (data !== true) throw new Error('The attendance service did not confirm the punch deletion.')
      deletionSucceeded = true

      const [progressResult, attendanceResult] = await Promise.all([
        listBranchFacialAttendanceProgress(sessionToken, attendanceDate),
        listBranchAttendance(sessionToken, attendanceDate, attendanceDate)
      ])
      if (progressResult.error) {
        throw new Error(`Shift progress could not refresh: ${progressResult.error.message}`)
      }
      if (attendanceResult.error) {
        throw new Error(`Daily attendance could not refresh: ${attendanceResult.error.message}`)
      }

      setFacialAttendanceProgress(progressResult.data ?? [])
      setAttendanceRecords(attendanceResult.data ?? [])
      setStatusMessage(`${employee.name}'s selected and later punches were deleted. Attendance was recalculated.`)
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unknown error.'
      setErrorMessage(deletionSucceeded
        ? `The punch deletion succeeded, but the latest attendance could not be refreshed: ${detail}`
        : detail)
    } finally {
      setDeletingPunchKey('')
    }
  }
  const saveAssignedShift = async (employee, shift) => {
    if (!sessionToken || tabletLayout) return
    setSavingShiftCode(employee.id)
    setErrorMessage('')
    setStatusMessage('')
    const { error } = await setBranchEmployeeShift(sessionToken, employee.id, shift)
    if (error) {
      setErrorMessage(`${employee.name}'s shift was not saved: ${error.message}`)
    } else {
      setAssignedShifts((current) => new Map(current).set(employee.id, shift || null))
      setStatusMessage(shift
        ? `${employee.name} is assigned to ${shift}. Late minutes count from this shift's start.`
        : `${employee.name} has no assigned shift. The shift will be guessed from the first scan time.`)
    }
    setSavingShiftCode('')
  }
  const renderPunchTime = (employee, progress, punchNumber, field, punchLabel) => {
    const value = progress?.[field]
    const canDelete = isTafiHeadOffice
      && !tabletLayout
      && attendanceDate === getManilaDateKey()
      && !isAttendancePeriodLocked
      && Boolean(value)
    return (
      <div className="branch-face-punch-cell">
        <span>{formatManilaTime(value)}</span>
        {canDelete && (
          <button
            type="button"
            className="branch-face-delete-punch-button"
            aria-label={`Delete ${punchLabel} and later punches for ${employee.name}`}
            title={`Delete ${punchLabel} and later punches`}
            disabled={Boolean(deletingPunchKey)}
            onClick={() => deleteFacialPunch(employee, punchNumber, punchLabel)}
          >
            {deletingPunchKey === `${employee.id}:${punchNumber}`
              ? <LoaderCircle size={14} className="spin" />
              : <Trash2 size={14} />}
          </button>
        )}
      </div>
    )
  }
  const todayAttendanceList = (
    <div className="branch-face-today-list">
      <h4>{isViewingPastDate ? `Attendance for ${todayLabel}` : 'Today’s attendance'}</h4>
      {isLoading ? (
        <p>Loading attendance…</p>
      ) : employees.length === 0 ? (
        <p>No active employees found for this branch.</p>
      ) : (
        <div className="branch-face-today-table-wrap">
          <table className="branch-face-today-table" aria-label="Daily shift attendance and scan times">
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Assigned shift</th>
                <th scope="col">Today’s shift</th>
                <th scope="col">Shift 1 IN</th>
                <th scope="col">Shift 1 OUT</th>
                <th scope="col">Shift 2 IN</th>
                <th scope="col">Shift 2 OUT</th>
                <th scope="col">Attendance</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((employee) => {
                const progress = facialProgressByEmployee.get(employee.id)
                const status = progress?.attendance_status
                  ?? attendanceStatusByEmployee.get(employee.id)
                  ?? 'not_marked'
                const isInvalid = progress?.is_invalid === true
                const isRecorded = status !== 'not_marked' && !isInvalid
                return (
                  <tr key={employee.id}>
                    <td>
                      <strong>{employee.name}</strong>
                      <small>{employee.id}</small>
                    </td>
                    <td>
                      {tabletLayout ? (assignedShifts.get(employee.id) ?? 'Not set') : (
                        <select
                          className="branch-face-shift-select"
                          aria-label={`Assigned shift for ${employee.name}`}
                          value={assignedShifts.get(employee.id) ?? ''}
                          disabled={savingShiftCode === employee.id}
                          onChange={(event) => saveAssignedShift(employee, event.target.value)}
                        >
                          <option value="">Not set (guess from scan)</option>
                          {shiftChoices(shiftCodes, assignedShifts.get(employee.id)).map((shift) => (
                            <option key={shift} value={shift}>{shift}</option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td>{progress?.shift ?? '—'}</td>
                    <td>{renderPunchTime(employee, progress, 1, 'shift_1_in_at', 'Shift 1 IN')}</td>
                    <td>{renderPunchTime(employee, progress, 2, 'shift_1_out_at', 'Shift 1 OUT')}</td>
                    <td>{renderPunchTime(employee, progress, 3, 'shift_2_in_at', 'Shift 2 IN')}</td>
                    <td>{renderPunchTime(employee, progress, 4, 'shift_2_out_at', 'Shift 2 OUT')}</td>
                    <td>
                      <span className={`branch-face-status${isInvalid ? ' invalid' : isRecorded ? ' marked' : ''}`}>
                        {isInvalid ? 'Invalid' : attendanceStatusLabels[status] ?? 'Not marked'}
                      </span>
                      {progress?.scans_required > 0 && (
                        <small className="branch-face-table-progress">
                          {progress.scans_completed}/{progress.scans_required} scans · {getNextFacialScanLabel(progress, lastOutLabel)}
                        </small>
                      )}
                      {progress?.late_minutes > 0 && (
                        <small className="branch-face-table-progress">Total late: {progress.late_minutes} minutes (no grace period)</small>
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
  )

  useEffect(() => {
    if (!sessionToken) return undefined

    let isCurrent = true
    const loadAttendancePage = async () => {
      const [employeeResult, modeResult, manualAccessResult, templateResult, periodResult] = await Promise.all([
        getBranchEmployees(sessionToken),
        getBranchAttendanceMode(sessionToken, attendanceDate),
        getBranchManualAttendanceEnabled(sessionToken),
        listBranchFaceEnrollments(sessionToken),
        getBranchAttendancePeriodControl(sessionToken, attendanceDate)
      ])
      if (!isCurrent) return

      const error = employeeResult.error
        ?? modeResult.error
        ?? manualAccessResult.error
        ?? templateResult.error
        ?? periodResult.error
      if (error) {
        setErrorMessage(error.message)
        setIsLoading(false)
        return
      }

      let resolvedAttendanceMode = modeResult.data ?? 'manual'
      let tabletModeError = ''
      let tabletModeStatus = ''
      if (tabletLayout && resolvedAttendanceMode !== 'facial') {
        const { error: modeError } = await setBranchAttendanceMode(
          sessionToken,
          attendanceDate,
          'facial'
        )
        if (!isCurrent) return
        if (modeError) {
          tabletModeError = `Unable to activate automatic facial attendance: ${modeError.message}`
        } else {
          resolvedAttendanceMode = 'facial'
          tabletModeStatus = 'Automatic facial attendance is active for today on this tablet.'
        }
      }

      const progressResult = await listBranchFacialAttendanceProgress(sessionToken, attendanceDate)
      if (!isCurrent) return
      if (progressResult.error) {
        setErrorMessage(progressResult.error.message)
        setIsLoading(false)
        return
      }

      const attendanceResult = await listBranchAttendance(sessionToken, attendanceDate, attendanceDate)
      if (!isCurrent) return
      if (attendanceResult.error) {
        setErrorMessage(attendanceResult.error.message)
        setIsLoading(false)
        return
      }

      // Assigned shifts are managed from the Branch Admin web page, not the tablet.
      const shiftResult = tabletLayout ? { data: [] } : await listBranchEmployeeShifts(sessionToken)
      if (!isCurrent) return
      if (shiftResult.error) {
        setErrorMessage(shiftResult.error.message)
        setIsLoading(false)
        return
      }

      setAssignedShifts(new Map((shiftResult.data ?? []).map((row) => [row.employee_code, row.assigned_shift])))
      setEmployees(employeeResult.employees)
      setAttendanceMode(resolvedAttendanceMode)
      setManualAttendanceEnabled(manualAccessResult.data === true)
      setTemplates(templateResult.data ?? [])
      setAttendanceRecords(attendanceResult.data ?? [])
      setFacialAttendanceProgress(progressResult.data ?? [])
      setIsAttendancePeriodLocked(periodResult.data?.is_locked === true)
      setErrorMessage(tabletModeError)
      setStatusMessage(tabletModeStatus)
      setIsLoading(false)
    }

    loadAttendancePage()
    return () => {
      isCurrent = false
    }
  }, [attendanceDate, sessionToken, tabletLayout])

  useEffect(() => {
    if (!tabletLayout || !sessionToken) return undefined

    let isCurrent = true
    let isRefreshing = false
    const refreshFacialAttendance = async () => {
      if (isRefreshing) return
      isRefreshing = true
      try {
        const progressResult = await listBranchFacialAttendanceProgress(sessionToken, attendanceDate)
        if (!isCurrent) return
        if (progressResult.error) {
          setErrorMessage(progressResult.error.message)
          return
        }

        const attendanceResult = await listBranchAttendance(sessionToken, attendanceDate, attendanceDate)
        if (!isCurrent) return
        if (attendanceResult.error) {
          setErrorMessage(attendanceResult.error.message)
          return
        }

        setFacialAttendanceProgress(progressResult.data ?? [])
        setAttendanceRecords(attendanceResult.data ?? [])
      } finally {
        isRefreshing = false
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshFacialAttendance()
    }
    const timerId = window.setInterval(refreshFacialAttendance, 30_000)
    window.addEventListener('focus', refreshFacialAttendance)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      isCurrent = false
      window.clearInterval(timerId)
      window.removeEventListener('focus', refreshFacialAttendance)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [attendanceDate, sessionToken, tabletLayout])

  useEffect(() => {
    if (!tabletLayout || !sessionToken) return undefined

    let isCurrent = true
    let isPolling = false
    const pollEnrollmentRequest = async () => {
      if (isPolling) return
      isPolling = true
      try {
        const result = await claimBranchFacialEnrollmentRequest(sessionToken)
        if (!isCurrent) return
        if (result.error) {
          setErrorMessage(`Unable to check for tablet enrollment requests: ${result.error.message}`)
          return
        }

        setErrorMessage((current) => current.startsWith('Unable to check for tablet enrollment requests:') ? '' : current)
        const request = result.data?.[0]
        if (request) {
          setTabletEnrollmentRequest(request)
          setStatusMessage('')
        } else if (tabletEnrollmentRequestId && !isEnrolling && !isCancellingTabletEnrollment) {
          setTabletEnrollmentRequest(null)
          setStatusMessage('The tablet enrollment request expired or was closed. Ask TAFI Admin to send it again.')
        }
      } finally {
        isPolling = false
      }
    }

    pollEnrollmentRequest()
    const timerId = window.setInterval(pollEnrollmentRequest, 5_000)
    window.addEventListener('focus', pollEnrollmentRequest)
    return () => {
      isCurrent = false
      window.clearInterval(timerId)
      window.removeEventListener('focus', pollEnrollmentRequest)
    }
  }, [
    isCancellingTabletEnrollment,
    isEnrolling,
    sessionToken,
    tabletEnrollmentRequestId,
    tabletLayout
  ])

  useEffect(() => {
    if (!tabletLayout) return undefined

    const timerId = window.setInterval(() => {
      const currentDate = getManilaDateKey()
      if (currentDate !== attendanceDate) {
        setIsLoading(true)
        setAttendanceDate(currentDate)
      }
    }, 60_000)
    return () => window.clearInterval(timerId)
  }, [attendanceDate, tabletLayout])

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
  }, [])

  useEffect(() => {
    if (!isCameraReady || !humanRef.current) {
      setLiveFaceOverlay(null)
      return undefined
    }

    let isCurrent = true
    let timerId
    const trackLiveFace = async () => {
      if (!isCurrent) return
      try {
        const video = videoRef.current
        if (!video || video.readyState < 2) {
          setLiveFaceOverlay(null)
          return
        }

        const box = await readFaceBoundingBox(humanRef.current, video)
        if (!isCurrent) return
        const { width: frameWidth, height: frameHeight } =
          cameraFrameRef.current?.getBoundingClientRect() ?? {}
        setLiveFaceOverlay(box ? {
          box,
          sourceWidth: video.videoWidth,
          sourceHeight: video.videoHeight,
          viewBox: getFaceOverlayViewBox(
            video.videoWidth,
            video.videoHeight,
            frameWidth,
            frameHeight
          )
        } : null)
        setErrorMessage((current) =>
          current.startsWith('Live face tracking failed:') ? '' : current
        )
      } catch (error) {
        if (!isCurrent) return
        setLiveFaceOverlay(null)
        const detail = error instanceof Error ? error.message : 'Unknown face model error.'
        setErrorMessage(`Live face tracking failed: ${detail}`)
      } finally {
        if (isCurrent) timerId = window.setTimeout(trackLiveFace, 650)
      }
    }

    trackLiveFace()
    return () => {
      isCurrent = false
      window.clearTimeout(timerId)
    }
  }, [isCameraReady])

  const startCamera = async () => {
    setErrorMessage('')
    setStatusMessage('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMessage('This browser does not support camera access. Open the dashboard in a current browser over HTTPS.')
      return
    }

    setIsLoadingModel(true)
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
    } catch (error) {
      setErrorMessage(error instanceof Error
        ? `Could not start the tablet camera: ${error.message}`
        : 'Could not start the tablet camera. Check camera permissions and try again.')
      setIsLoadingModel(false)
      return
    }

    try {
      humanRef.current = await loadLocalFaceRecognizer()
      setIsCameraReady(true)
      setStatusMessage('Camera ready. Center one employee in the frame.')
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
      setErrorMessage(error instanceof Error ? error.message : 'Unable to load the on-device face model.')
    } finally {
      setIsLoadingModel(false)
    }
  }

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setIsCameraReady(false)
    setStatusMessage('')
  }

  const changeAttendanceMode = async (mode) => {
    if (mode === attendanceMode || isSavingMode) return
    if (mode === 'manual' && !manualAttendanceEnabled) {
      setErrorMessage('Manual attendance has been disabled by TAFI Admin for this branch.')
      return
    }
    setIsSavingMode(true)
    setErrorMessage('')
    setStatusMessage('')
    const { error } = await setBranchAttendanceMode(sessionToken, attendanceDate, mode)
    if (error) {
      setErrorMessage(error.message)
    } else {
      setAttendanceMode(mode)
      setStatusMessage(mode === 'facial'
        ? 'Automatic facial attendance is active for today. Manual attendance availability follows TAFI Admin’s setting.'
        : 'Manual attendance is active for today.')
    }
    setIsSavingMode(false)
  }

  const captureFaceTemplateEmbedding = async () => {
    if (!isCameraReady || !videoRef.current || !humanRef.current) {
      throw new Error('Start the camera before enrolling an employee.')
    }

    const embeddings = []
    const isCentered = (yaw) => Math.abs(yaw) <= FACE_CENTER_MAX_YAW
    const isSideView = (yaw) =>
      Math.abs(yaw) >= FACE_SIDE_MIN_YAW && Math.abs(yaw) <= FACE_SIDE_MAX_YAW
    const captureStablePose = async (prompt, isPoseValid) => {
      const deadline = Date.now() + FACE_CAPTURE_TIMEOUT_MS
      let stableFrames = 0
      let previousYaw = null
      let lastDetectionIssue = ''

      while (Date.now() < deadline) {
        let sample
        try {
          sample = await readFaceCaptureSample(humanRef.current, videoRef.current)
        } catch (error) {
          const message = error instanceof Error ? error.message : ''
          const isTemporaryFaceDetectionIssue = message.startsWith('No face was detected.')
            || message.startsWith('More than one face was detected.')
          if (!isTemporaryFaceDetectionIssue) throw error
          lastDetectionIssue = message
          stableFrames = 0
          previousYaw = null
          setStatusMessage(`${prompt} Keep only the employee in view and hold still.`)
          await new Promise((resolve) => window.setTimeout(resolve, 250))
          continue
        }

        const isPoseSteady = previousYaw === null || Math.abs(sample.yaw - previousYaw) <= 0.12
        if (isPoseValid(sample.yaw) && isPoseSteady) {
          stableFrames += 1
          previousYaw = sample.yaw
          setStatusMessage(stableFrames >= 2
            ? `${prompt} Position confirmed.`
            : `${prompt} Hold still while the camera confirms your position.`)
          if (stableFrames >= 2) return sample
        } else {
          stableFrames = 0
          previousYaw = isPoseValid(sample.yaw) ? sample.yaw : null
          setStatusMessage(prompt)
        }

        await new Promise((resolve) => window.setTimeout(resolve, 250))
      }

      const visibilityTip = lastDetectionIssue
        ? ` Last check: ${lastDetectionIssue}`
        : ''
      throw new Error(
        `Could not confirm that head position within 10 seconds. Keep the whole face visible, move hair away from the eyes, nose, and mouth, and hold still.${visibilityTip}`
      )
    }

    const centerPrompts = [
      'Step 1 of 5: look straight at the camera.',
      'Step 3 of 5: return to the center and look straight.',
      'Step 5 of 5: return to the center and look straight.'
    ]
    const firstCenter = await captureStablePose(centerPrompts[0], isCentered)
    embeddings.push(firstCenter.embedding)

    const leftSample = await captureStablePose(
      'Step 2 of 5: turn your head slightly left and hold.',
      isSideView
    )
    embeddings.push(leftSample.embedding)

    const middleCenter = await captureStablePose(centerPrompts[1], isCentered)
    embeddings.push(middleCenter.embedding)

    const rightSample = await captureStablePose(
      'Step 4 of 5: turn your head slightly right and hold.',
      (yaw) => isSideView(yaw) && Math.sign(yaw) !== Math.sign(leftSample.yaw)
    )
    embeddings.push(rightSample.embedding)

    const finalCenter = await captureStablePose(centerPrompts[2], isCentered)
    embeddings.push(finalCenter.embedding)

    return combineFaceEmbeddings(embeddings)
  }

  const captureTabletEnrollment = async () => {
    if (!tabletEnrollmentRequest || isEnrolling) return

    setIsEnrolling(true)
    setErrorMessage('')
    setStatusMessage('Preparing face enrollment capture…')
    let templateSaved = false
    try {
      const embedding = await captureFaceTemplateEmbedding()
      const { error } = await saveBranchFaceTemplateForTabletRequest(
        sessionToken,
        tabletEnrollmentRequest.request_id,
        embedding,
        true
      )
      if (error) throw error

      templateSaved = true
      setTabletEnrollmentRequest(null)
      const profileDescription = tabletEnrollmentRequest.profile_slot === 2
        ? 'alternate appearance profile'
        : 'primary appearance profile'
      setStatusMessage(`The ${profileDescription} was saved for ${tabletEnrollmentRequest.employee_name}. No camera images were stored.`)

      const { data, error: templatesError } = await listBranchFaceEnrollments(sessionToken)
      if (templatesError) throw templatesError
      setTemplates(data ?? [])
    } catch (error) {
      setErrorMessage(error instanceof Error
        ? templateSaved
          ? `Face enrollment was saved, but the enrolled list could not be refreshed: ${error.message}`
          : error.message
        : 'Unable to complete tablet face enrollment.')
      if (!templateSaved) setStatusMessage('')
    } finally {
      setIsEnrolling(false)
    }
  }

  const cancelTabletEnrollment = async () => {
    if (!tabletEnrollmentRequest || isCancellingTabletEnrollment) return
    setIsCancellingTabletEnrollment(true)
    setErrorMessage('')
    try {
      const { data, error } = await cancelBranchFacialEnrollmentRequest(
        sessionToken,
        tabletEnrollmentRequest.request_id
      )
      if (error) throw error
      if (data !== true) throw new Error('This enrollment request is no longer active.')
      setTabletEnrollmentRequest(null)
      setStatusMessage('Tablet face enrollment was cancelled.')
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to cancel tablet face enrollment.')
    } finally {
      setIsCancellingTabletEnrollment(false)
    }
  }

  const recordFacialAttendance = async () => {
    if (attendanceMode !== 'facial') {
      setErrorMessage('Switch today to Automatic Facial mode before recording attendance.')
      return
    }
    if (isAttendancePeriodLocked) {
      setErrorMessage('This attendance period is locked. Facial attendance cannot be recorded.')
      return
    }
    if (!isCameraReady || !videoRef.current || !humanRef.current) {
      setErrorMessage('Start the camera before scanning attendance.')
      return
    }
    if (templates.length === 0) {
      setErrorMessage('No employee faces are enrolled yet. Enroll an employee before scanning.')
      return
    }

    setIsScanning(true)
    setErrorMessage('')
    setStatusMessage('Checking the face on this tablet…')
    let hasProcessedResult = false
    let failureStage = 'read the face from the camera'
    try {
      const embedding = await readFaceEmbedding(humanRef.current, videoRef.current)
      failureStage = 'load the enrolled face profiles from Supabase'
      const { data: faceTemplates, error: templatesError } = await listBranchFaceTemplates(sessionToken)
      if (templatesError) throw templatesError
      const match = findFaceMatch(humanRef.current, embedding, faceTemplates ?? [])
      if (!match) {
        setStatusMessage('')
        setErrorMessage('No confident face match. Attendance was not recorded; adjust the lighting or re-enroll the employee.')
        return
      }

      const employee = employeeByCode.get(match.employeeCode)
      if (!employee) {
        setStatusMessage('')
        setErrorMessage('The matched face is not linked to an active employee in this branch.')
        return
      }

      failureStage = 'save the attendance punch'
      const { data, error } = await markBranchFacialAttendance(
        sessionToken,
        attendanceDate,
        employee.id
      )
      if (error) throw error
      if (!Object.prototype.hasOwnProperty.call(facialScanResultMessages, data)) {
        throw new Error('The attendance service returned an unknown scan result.')
      }
      if (data === 'already_recorded') {
        setStatusMessage(`${employee.name}: ${facialScanResultMessages[data]}`)
        return
      }
      hasProcessedResult = true

      const progressResult = await listBranchFacialAttendanceProgress(sessionToken, attendanceDate)
      if (progressResult.error) {
        throw new Error(`Shift progress could not refresh: ${progressResult.error.message}`)
      }
      const attendanceResult = await listBranchAttendance(sessionToken, attendanceDate, attendanceDate)
      if (attendanceResult.error) {
        throw new Error(`Daily attendance could not refresh: ${attendanceResult.error.message}`)
      }

      setFacialAttendanceProgress(progressResult.data ?? [])
      setAttendanceRecords(attendanceResult.data ?? [])
      const progressAfterScan = (progressResult.data ?? []).find(
        (progress) => progress.employee_code === employee.id
      )
      const nextAction = getNextFacialScanLabel(progressAfterScan, lastOutLabel)
      const lateMessage = progressAfterScan?.late_minutes > 0
        ? ` Total late: ${progressAfterScan.late_minutes} minutes.`
        : ''
      setStatusMessage(
        `${employee.name}: ${facialScanResultMessages[data]}${lateMessage}${nextAction ? ` ${nextAction}.` : ''}`
      )
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unknown error.'
      setErrorMessage(hasProcessedResult
        ? `The attendance service processed the result, but the latest state could not be refreshed: ${detail}`
        : `Could not ${failureStage}: ${detail}`)
      setStatusMessage('')
    } finally {
      setIsScanning(false)
    }
  }

  const cameraActions = (
    <div className="branch-face-camera-actions">
      {isCameraReady ? (
        <button type="button" className="branch-face-secondary-button" onClick={stopCamera}>
          <CameraOff size={16} /> Stop camera
        </button>
      ) : (
        <button
          type="button"
          className="branch-face-primary-button"
          onClick={startCamera}
          disabled={isLoading || isLoadingModel}
        >
          {isLoadingModel ? <LoaderCircle size={17} className="spin" /> : <Camera size={17} />}
          {isLoadingModel ? 'Preparing camera and model…' : 'Start tablet camera'}
        </button>
      )}
    </div>
  )

  const facialAttendanceButton = (
    <button
      type="button"
      className="branch-face-primary-button branch-face-scan-button"
      onClick={recordFacialAttendance}
      disabled={
        isLoading
        || isScanning
        || isAttendancePeriodLocked
        || attendanceMode !== 'facial'
        || !isCameraReady
      }
    >
      {isScanning ? <LoaderCircle size={17} className="spin" /> : <ScanFace size={17} />}
      {isScanning ? 'Matching face…' : 'Scan next IN / OUT'}
    </button>
  )

  return (
    <section className="branch-face-attendance">
      {!tabletLayout && (
        <header className="branch-face-header">
          <div>
            <p className="branch-face-eyebrow">Employee management</p>
            <h2>Automatic Facial Attendance</h2>
            <p>Scan the required shift IN and OUT times. Attendance updates only after a complete shift pair.</p>
            <p>Set each employee’s assigned shift in the table so late minutes count from their real shift start, even when they arrive hours late. Without one, the shift is guessed from the first scan time.</p>
          </div>
          <label className="branch-face-date">
            <span>Attendance date</span>
            <input
              type="date"
              value={attendanceDate}
              max={getManilaDateKey()}
              aria-label="Select attendance date"
              disabled={isLoading}
              onChange={(event) => {
                if (!event.target.value) return
                setIsLoading(true)
                setErrorMessage('')
                setStatusMessage('')
                setAttendanceRecords([])
                setFacialAttendanceProgress([])
                setAttendanceDate(event.target.value)
              }}
            />
            <strong>{todayLabel}</strong>
          </label>
        </header>
      )}

      {!tabletLayout && (
        <div className="branch-face-mode-panel">
          <div>
            <h3>{isViewingPastDate ? 'Historical attendance · View only' : 'Choose tablet attendance method for today'}</h3>
            <p>
              {isViewingPastDate
                ? 'Attendance settings cannot be changed for a previous date.'
                : 'This controls tablet facial scanning. Manual attendance availability is controlled separately by TAFI Admin.'}
            </p>
          </div>
          <div className="branch-face-mode-toggle" role="group" aria-label="Attendance method">
            <button
              type="button"
              className={attendanceMode === 'manual' ? 'active' : ''}
              aria-pressed={attendanceMode === 'manual'}
              disabled={isLoading || isSavingMode || isAttendancePeriodLocked || !manualAttendanceEnabled || isViewingPastDate}
              onClick={() => changeAttendanceMode('manual')}
            >
              Manual
            </button>
            <button
              type="button"
              className={attendanceMode === 'facial' ? 'active' : ''}
              aria-pressed={attendanceMode === 'facial'}
              disabled={isLoading || isSavingMode || isAttendancePeriodLocked || isViewingPastDate}
              onClick={() => changeAttendanceMode('facial')}
            >
              {isSavingMode ? <LoaderCircle size={16} className="spin" /> : <ScanFace size={16} />}
              Automatic facial
            </button>
          </div>
        </div>
      )}

      {isAttendancePeriodLocked && (
        <p className="branch-face-message error" role="status">
          This attendance period is locked. Contact TAFI Admin to request an unlock before changing the method or recording attendance.
        </p>
      )}
      {!tabletLayout && !manualAttendanceEnabled && (
        <p className="branch-face-message error" role="status">
          TAFI Admin has disabled manual attendance for this branch. Ask TAFI Admin to enable it if the branch needs to use manual entry.
        </p>
      )}
      {errorMessage && <p className="branch-face-message error" role="alert">{errorMessage}</p>}
      {statusMessage && <p className="branch-face-message success" role="status">{statusMessage}</p>}

      <div className={`branch-face-grid${tabletLayout ? ` branch-face-grid-tablet${isTodayAttendanceVisible ? ' has-today-attendance' : ''}` : ' branch-face-grid-admin'}`}>
        {tabletLayout && (
          <section className="branch-face-card branch-face-camera-card">
          <div className="branch-face-tablet-camera-layout">
            <div className="branch-face-camera" ref={cameraFrameRef}>
              <video
                ref={videoRef}
                className={isCameraReady ? '' : 'is-hidden'}
                autoPlay
                muted
                playsInline
                aria-label="Tablet camera preview"
              />
              {liveFaceOverlay && (
                <svg
                  className="branch-face-camera-detection-overlay"
                  viewBox={liveFaceOverlay.viewBox}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <rect
                    x={liveFaceOverlay.box.x * liveFaceOverlay.sourceWidth}
                    y={liveFaceOverlay.box.y * liveFaceOverlay.sourceHeight}
                    width={liveFaceOverlay.box.width * liveFaceOverlay.sourceWidth}
                    height={liveFaceOverlay.box.height * liveFaceOverlay.sourceHeight}
                    rx={Math.max(8, liveFaceOverlay.sourceWidth * 0.015)}
                  />
                </svg>
              )}
              {!isCameraReady && (
                <div className="branch-face-camera-placeholder">
                  <CameraOff size={32} />
                  <span>Camera is off</span>
                </div>
              )}
            </div>
            <aside className="branch-face-tablet-controls">
              <header className="branch-face-tablet-info-header">
                <div>
                  <p className="branch-face-eyebrow">Tablet attendance</p>
                  <h2>{branchAdmin?.branch_name || 'Branch Admin'}</h2>
                </div>
                <div className="branch-face-tablet-header-actions">
                  <button
                    type="button"
                    className="branch-face-today-toggle"
                    aria-label={isTodayAttendanceVisible ? 'Hide today’s attendance' : 'Show today’s attendance'}
                    aria-expanded={isTodayAttendanceVisible}
                    aria-controls="branch-face-today-panel"
                    title={isTodayAttendanceVisible ? 'Hide today’s attendance' : 'Show today’s attendance'}
                    onClick={() => setIsTodayAttendanceVisible((visible) => !visible)}
                  >
                    {isTodayAttendanceVisible
                      ? <EyeOff size={16} aria-hidden="true" />
                      : <Eye size={16} aria-hidden="true" />}
                  </button>
                  {onTabletLogout && (
                    <button
                      type="button"
                      className="branch-face-tablet-signout"
                      onClick={onTabletLogout}
                    >
                      <LogOut size={16} aria-hidden="true" />
                      Sign out
                    </button>
                  )}
                </div>
              </header>
              {tabletEnrollmentRequest ? (
                <section
                  className="branch-tablet-enrollment-panel"
                  aria-labelledby="branch-tablet-enrollment-title"
                  aria-describedby="branch-tablet-enrollment-description"
                >
                  <div className="branch-face-card-icon"><CheckCircle2 size={19} /></div>
                  <p className="branch-face-eyebrow">
                    {tabletEnrollmentRequest.profile_slot === 2 ? 'Alternate appearance profile' : 'Primary appearance profile'}
                  </p>
                  <h2 id="branch-tablet-enrollment-title">
                    {tabletEnrollmentRequest.profile_slot === 2 ? 'Add alternate appearance' : 'Enroll employee face'}
                  </h2>
                  <p className="branch-tablet-enrollment-employee">{tabletEnrollmentRequest.employee_name}</p>
                  <p className="branch-tablet-enrollment-code">{tabletEnrollmentRequest.employee_code}</p>
                  <p id="branch-tablet-enrollment-description">
                    Verify the employee is present and has agreed to face enrollment. {tabletEnrollmentRequest.profile_slot === 2
                    ? 'Capture a different everyday appearance, such as their usual makeup. The tablet checks both profiles.'
                    : 'Capture their usual everyday appearance.'} Follow the five guided positions from center to left and right. Keep the eyes, nose, and mouth visible; move hair away from the face.
                  </p>
                  <div className="branch-tablet-enrollment-actions">
                    {isCameraReady ? (
                      <button
                        type="button"
                        className="branch-face-primary-button"
                        onClick={captureTabletEnrollment}
                        disabled={isEnrolling || isCancellingTabletEnrollment}
                      >
                        {isEnrolling ? <LoaderCircle size={17} className="spin" /> : <Camera size={17} />}
                        {isEnrolling ? 'Capturing face…' : 'Capture and enroll'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="branch-face-primary-button"
                        onClick={startCamera}
                        disabled={isLoadingModel || isCancellingTabletEnrollment}
                      >
                        {isLoadingModel ? <LoaderCircle size={17} className="spin" /> : <Camera size={17} />}
                        {isLoadingModel ? 'Starting camera…' : 'Start camera'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="branch-face-secondary-button"
                      onClick={cancelTabletEnrollment}
                      disabled={isEnrolling || isCancellingTabletEnrollment}
                    >
                      {isCancellingTabletEnrollment ? <LoaderCircle size={17} className="spin" /> : null}
                      {isCancellingTabletEnrollment ? 'Cancelling…' : 'Cancel enrollment'}
                    </button>
                  </div>
                  {isEnrolling && <p className="branch-tablet-enrollment-progress" role="status">{statusMessage}</p>}
                </section>
              ) : (
                <>
                  <section className="branch-face-tablet-info">
                    <p className="branch-face-eyebrow">Automatic facial attendance</p>
                    <h3>{todayLabel}</h3>
                    <p>Keep one employee in frame, then scan each required IN and OUT time. Attendance updates after a complete shift pair.</p>
                    <p>Each employee uses the shift the Branch Admin assigned; without one, the shift is guessed from the first scan. For shifts ending at 9 PM, scan the closing OUT by {lastOutLabel} after cleanup. This does not change scheduled hours or count as overtime. Late minutes are counted from the scheduled shift start, with no grace period.</p>
                    <strong className="branch-face-tablet-mode">
                      {isLoading ? 'Loading attendance information…' : 'Facial attendance is active'}
                    </strong>
                  </section>
                  <div className="branch-face-tablet-controls-actions">
                    {cameraActions}
                    {facialAttendanceButton}
                  </div>
                </>
              )}
              <aside
                className="branch-face-card branch-face-today-panel"
                id="branch-face-today-panel"
                hidden={!isTodayAttendanceVisible}
              >
                {todayAttendanceList}
              </aside>
            </aside>
          </div>
          </section>
        )}

        {!tabletLayout && (
          <section className="branch-face-card branch-face-record-card">
            {todayAttendanceList}
          </section>
        )}
      </div>

    </section>
  )
}