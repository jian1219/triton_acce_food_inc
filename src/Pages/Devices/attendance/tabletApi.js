import { getSupabaseClient } from '../../../lib/supabase'

// Attendance tablet calls. Every call carries the tablet session token; the database checks the
// branch and (for enrollment) the manager unlock.
async function call(fn, args) {
  const client = await getSupabaseClient()
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

export const tabletApi = {
  roster: (token) => call('attendance_tablet_roster', { p_session_token: token }),
  // Enrolled looks plus the learned recent look of each employee
  templates: (token) => call('attendance_tablet_face_templates', { p_session_token: token }),
  // Small photo attached to the punch just recorded (Super Admin sees it in Attendance scans)
  savePunchPhoto: (token, employeeCode, photo, similarity) =>
    call('attendance_tablet_save_punch_photo', {
      p_session_token: token, p_employee_code: employeeCode, p_photo_base64: photo, p_similarity: similarity ?? null,
    }),
  // Clear photo taken right after a look is enrolled (Super Admin sees it in Remote face enrollment)
  saveFacePhoto: (token, employeeCode, slot, photo) =>
    call('attendance_tablet_save_face_photo', {
      p_session_token: token, p_employee_code: employeeCode, p_profile_slot: slot, p_photo_base64: photo,
    }),
  // Keep today's face as a learning sample (accepted once a day, right after a recorded scan)
  learnFace: (token, employeeCode, embedding) =>
    call('attendance_tablet_learn_face', { p_session_token: token, p_employee_code: employeeCode, p_embedding: embedding }),
  progress: (token, date) => call('branch_admin_get_facial_attendance_progress', { p_session_token: token, p_attendance_date: date }),
  attendance: (token, date) => call('branch_admin_list_attendance', { p_session_token: token, p_start_date: date, p_end_date: date }),
  mode: (token, date) => call('branch_admin_get_attendance_mode', { p_session_token: token, p_attendance_date: date }),
  setFacialMode: (token, date) => call('branch_admin_set_attendance_mode', { p_session_token: token, p_attendance_date: date, p_mode: 'facial' }),
  periodLocked: async (token, date) => {
    const rows = await call('branch_admin_get_attendance_period_control', { p_session_token: token, p_attendance_date: date })
    return rows?.[0]?.is_locked === true
  },
  // One scan. result is a RESULT_TEXT key, or overtime_ready / overtime_open when the employee has timed
  // out (nothing is recorded yet: the tablet shows the Overtime button).
  scan: (token, date, employeeCode) =>
    call('attendance_tablet_scan', { p_session_token: token, p_attendance_date: date, p_employee_code: employeeCode }),
  // action 'in' | 'out' | 'auto' (starts the overtime, or ends it when it is already running)
  overtime: (token, employeeCode, action, photo, similarity) =>
    call('attendance_tablet_overtime', {
      p_session_token: token, p_employee_code: employeeCode, p_action: action, p_photo_base64: photo ?? null, p_similarity: similarity ?? null,
    }),
  overtimeToday: (token, date) => call('branch_admin_list_face_overtime', { p_session_token: token, p_start_date: date, p_end_date: date }),

  // Manager unlock and enrollment on the tablet
  unlock: async (token, email, password) => {
    const result = await call('attendance_tablet_unlock', { p_session_token: token, p_email: email, p_password: password })
    if (!result?.ok) throw new Error(result?.error || 'Could not unlock the tablet.')
    return result
  },
  // QR unlock: the tablet shows a code, a manager approves it from the TAFI Admin phone app
  qrUnlockStart: (token) => call('attendance_tablet_qr_unlock_start', { p_session_token: token }),
  qrUnlockPoll: (token, code) => call('attendance_tablet_qr_unlock_poll', { p_session_token: token, p_code: code }),
  lock: (token, unlock) => call('attendance_tablet_lock', { p_session_token: token, p_unlock: unlock }),
  saveFace: (token, unlock, employeeCode, slot, embedding) =>
    call('attendance_tablet_save_face', {
      p_session_token: token, p_unlock: unlock, p_employee_code: employeeCode, p_profile_slot: slot, p_embedding: embedding,
    }),
  deleteFace: (token, unlock, employeeCode, slot = null) =>
    call('attendance_tablet_delete_face', { p_session_token: token, p_unlock: unlock, p_employee_code: employeeCode, p_profile_slot: slot }),

  // Enrollment requests sent from the TAFI Admin dashboard
  pollRequest: async (token) => (await call('branch_admin_poll_facial_enrollment_request', { p_session_token: token }))?.[0] ?? null,
  cancelRequest: (token, requestId) => call('branch_admin_cancel_facial_enrollment_request', { p_session_token: token, p_request_id: requestId }),
  saveForRequest: (token, requestId, embedding) =>
    call('branch_admin_save_face_template_for_request', { p_session_token: token, p_request_id: requestId, p_embedding: embedding, p_consent: true }),
}

export function manilaToday() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

export function manilaTime(value, withSeconds = false) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', ...(withSeconds ? { second: '2-digit' } : {}),
  }).format(date)
}

export const RESULT_TEXT = {
  scan_in_recorded: { title: 'Time in', tone: 'green' },
  scan_in_recorded_late: { title: 'Time in · Late', tone: 'amber' },
  half_day: { title: 'Time out · Half day', tone: 'green' },
  present: { title: 'Time out · Present', tone: 'green' },
  present_late: { title: 'Time out · Present (Late)', tone: 'amber' },
  invalid: { title: 'Needs review', tone: 'red', note: 'This day needs TAFI Admin review.' },
  overtime_in: { title: 'Overtime time in', tone: 'green' },
  overtime_out: { title: 'Overtime time out', tone: 'green' },
  already_recorded: { title: 'Already complete', tone: 'slate', note: 'All scans for today are done.' },
}

// Overtime button: 'overtime_ready' -> time in, 'overtime_open' -> time out
export const overtimeAction = (result) => ({ overtime_ready: 'in', overtime_open: 'out' })[result] ?? null
export const overtimeHours = (hours) => `${Number(hours)} ${Number(hours) === 1 ? 'hour' : 'hours'}`

export const NEXT_TEXT = {
  IN_SHIFT_1: 'Next: time in',
  OUT_SHIFT_1: 'Next: time out',
  IN_SHIFT_2: 'Next: time in (2nd shift)',
  OUT_SHIFT_2: 'Next: time out (2nd shift)',
  COMPLETE: 'Done for today',
  INVALID: 'Needs review',
}

export const STATUS_TEXT = {
  not_marked: 'Not yet', present: 'Present', present_late: 'Present · Late', half_day: 'Half day', absent: 'Absent',
  maternity_leave: 'Maternity leave', paternity_leave: 'Paternity leave', authorized_leave: 'Authorized leave',
  birthday_leave: 'Birthday leave', sick_leave: 'Sick leave', emergency_leave: 'Emergency leave',
  vl_with_pay: 'Leave with pay', vl_without_pay: 'VL without pay', day_off: 'Day off',
}

// Short, friendly beep for scan feedback (no audio files needed).
export function beep(kind = 'ok') {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext
    if (!AudioContext) return
    const ctx = beep.ctx ?? (beep.ctx = new AudioContext())
    const notes = kind === 'ok' ? [880, 1320] : [330, 247]
    notes.forEach((frequency, index) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.frequency.value = frequency
      osc.type = 'sine'
      const start = ctx.currentTime + index * 0.13
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12)
      osc.connect(gain).connect(ctx.destination)
      osc.start(start)
      osc.stop(start + 0.13)
    })
  } catch {
    // sound is optional
  }
}
