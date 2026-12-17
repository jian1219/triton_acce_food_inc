import { supabase } from './client'

// Request approval flow and the employee app. Every call is authorized in the database from
// the signed-in Supabase Auth user (see supabase/migrations/20261216090100_*).
async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

export const workflowApi = {
  // Cash advance
  listCashAdvances: ({ branchId = null, status = null } = {}) =>
    call('wf_list_cash_advance_requests', { p_branch_id: branchId, p_status: status }),
  cashAdvanceAction: (requestId, action, note = null) =>
    call('wf_cash_advance_action', { p_request_id: requestId, p_action: action, p_note: note }),
  getCashAdvanceForm: (requestId) => call('wf_get_cash_advance_form', { p_request_id: requestId }),

  // Leave
  listLeaves: ({ branchId = null, status = null } = {}) =>
    call('wf_list_leave_requests', { p_branch_id: branchId, p_status: status }),
  leaveAction: (requestId, action, note = null) =>
    call('wf_leave_action', { p_request_id: requestId, p_action: action, p_note: note }),
  getLeaveForm: (requestId) => call('wf_get_leave_form', { p_request_id: requestId }),

  // Overview numbers per branch (own branch for Branch Admin / Store Manager).
  branchOverview: (branchId = null) => call('wf_branch_overview', { p_branch_id: branchId }),
  // Employees who are Store Managers (the Owner approves their own requests) and the caller's own.
  storeManagerEmployees: () => call('wf_store_manager_employees'),
  // Signs one step of a request with a PNG data URL (only the person who did that step can).
  sign: (kind, requestId, step, image) =>
    call('wf_sign_request', { p_kind: kind, p_request_id: requestId, p_step: step, p_png_base64: image }),
}

// The signed-in person's saved signature.
export const signatureApi = {
  mine: () => call('app_get_my_signature'),
  save: (image) => call('app_save_my_signature', { p_png_base64: image }),
  remove: () => call('app_delete_my_signature'),
}

// Which signature an action leaves on the form.
export const SIGNATURE_STEP = {
  leave: { prepare: 'prepared', certify: 'certified', approve: 'manager_approved', accept: 'decided' },
  cash_advance: { prepare: 'prepared', approve: 'approved' },
}

// Saves the signature for a step (and as the person's saved signature when asked).
// Returns '' or a readable warning: the action itself already went through.
export async function signRequest(kind, requestId, step, signature) {
  if (!step || !signature?.image) return ''
  try {
    if (signature.save) await signatureApi.save(signature.image).catch(() => {})
    await workflowApi.sign(kind, requestId, step, signature.image)
    return ''
  } catch (error) {
    return `The signature could not be saved: ${error.message}`
  }
}

export const employeeApi = {
  profile: () => call('emp_get_profile'),
  photo: async () => {
    const rows = await call('emp_get_photo')
    const photo = rows?.[0]
    return photo ? `data:${photo.content_type};base64,${photo.photo_base64}` : ''
  },
  attendance: (startDate, endDate) => call('emp_list_attendance', { p_start_date: startDate, p_end_date: endDate }),
  leaveSummary: async () => (await call('emp_get_leave_summary'))?.[0] ?? null,
  cashAdvances: () => call('emp_list_cash_advances'),
  submitCashAdvance: ({ amount, purpose, department }) =>
    call('emp_submit_cash_advance', { p_amount: amount, p_purpose: purpose, p_department: department || null }),
  fileLeave: ({ leaveType, startDate, endDate, reason }) =>
    call('emp_file_leave_request', {
      p_leave_type: leaveType, p_start_date: startDate, p_end_date: endDate, p_reason: reason,
    }),
  payslipData: (startDate, endDate, periods) =>
    call('emp_get_payslip_data', {
      p_start_date: startDate,
      p_end_date: endDate,
      p_periods: periods.map(({ startDate: start, endDate: end }) => ({ startDate: start, endDate: end })),
    }),
}

export const LEAVE_TYPES = [
  { value: 'vl_with_pay', label: 'Vacation leave with pay', short: 'VL with pay' },
  { value: 'vl_without_pay', label: 'Vacation leave without pay', short: 'VL without pay' },
  { value: 'sick_leave', label: 'Sick leave', short: 'Sick leave' },
  { value: 'emergency_leave', label: 'Emergency leave', short: 'Emergency leave' },
  { value: 'birthday_leave', label: 'Birthday leave', short: 'Birthday leave' },
  { value: 'authorized_leave', label: 'Authorized leave', short: 'Authorized leave' },
  { value: 'maternity_leave', label: 'Maternity leave', short: 'Maternity leave' },
  { value: 'paternity_leave', label: 'Paternity leave', short: 'Paternity leave' },
]

export const leaveTypeLabel = (value) => LEAVE_TYPES.find((type) => type.value === value)?.label ?? value

// Steps of a leave request, in order. `role` acts at that step.
export const LEAVE_STEPS = [
  { stage: 'filed', role: 'branch_admin', action: 'prepare', actionLabel: 'Prepare', doneLabel: 'Prepared by', waitingFor: 'Branch Admin' },
  { stage: 'prepared', role: 'tafi_admin', action: 'certify', actionLabel: 'Certify', doneLabel: 'Certified by', waitingFor: 'TAFI Admin' },
  { stage: 'certified', role: 'store_manager', action: 'approve', actionLabel: 'Approve', doneLabel: 'Approved by', waitingFor: 'Store Manager' },
  { stage: 'manager_approved', role: 'owner', action: 'accept', actionLabel: 'Accept', doneLabel: 'Accepted by', waitingFor: 'Owner' },
]

export const CASH_ADVANCE_STEPS = [
  { status: 'pending', role: 'branch_admin', action: 'prepare', actionLabel: 'Prepare', waitingFor: 'Branch Admin' },
  { status: 'prepared', role: 'store_manager', action: 'approve', actionLabel: 'Approve', waitingFor: 'Store Manager' },
]

// TAFI - HO has no Branch Admin or Store Manager: its requests go straight to the TAFI Admin.
export const HEAD_OFFICE_BRANCH = 'TAFI - HO'
export const HEAD_OFFICE_CASH_ADVANCE_STEPS = [
  { status: 'pending', role: 'tafi_admin', action: 'approve', actionLabel: 'Approve', waitingFor: 'TAFI Admin' },
  { status: 'prepared', role: 'tafi_admin', action: 'approve', actionLabel: 'Approve', waitingFor: 'TAFI Admin' },
]
export const isHeadOfficeRequest = (request) => request?.branch_name === HEAD_OFFICE_BRANCH
// Nobody acts on their own request: a Store Manager's own cash advance is approved by the Branch
// Admin, and a Branch Admin's own by the Store Manager, in one step (requester_role from the list).
const oneStep = (role, waitingFor) => ['pending', 'prepared'].map((status) => ({ status, role, action: 'approve', actionLabel: 'Approve', waitingFor }))
export const OWN_REQUEST_CASH_ADVANCE_STEPS = {
  store_manager: oneStep('branch_admin', 'Branch Admin'),
  branch_admin: oneStep('store_manager', 'Store Manager'),
}
export const isOwnApproverRequest = (request) => Boolean(OWN_REQUEST_CASH_ADVANCE_STEPS[request?.requester_role])
export const cashAdvanceStepsFor = (request) => (isHeadOfficeRequest(request) ? HEAD_OFFICE_CASH_ADVANCE_STEPS
  : OWN_REQUEST_CASH_ADVANCE_STEPS[request?.requester_role] ?? CASH_ADVANCE_STEPS)

// Plain-language status of a request for badges.
export function leaveStatus(request) {
  if (request.status === 'approved') return { label: 'Accepted', tone: 'green' }
  if (request.status === 'rejected') return { label: 'Denied', tone: 'red' }
  if (request.status === 'cancelled') return { label: 'Cancelled', tone: 'slate' }
  const step = LEAVE_STEPS.find((s) => s.stage === request.approval_stage)
  return { label: step ? `Waiting for ${step.waitingFor}` : 'Pending', tone: 'amber' }
}

export function cashAdvanceStatus(request) {
  if (request.status === 'approved') return { label: 'Approved', tone: 'green' }
  if (request.status === 'rejected') return { label: 'Denied', tone: 'red' }
  if (request.status === 'cancelled') return { label: 'Cancelled', tone: 'slate' }
  const step = cashAdvanceStepsFor(request).find((s) => s.status === request.status)
  return { label: step ? `Waiting for ${step.waitingFor}` : 'Pending', tone: 'amber' }
}

// Leave filed before the approval workflow existed keeps the old one-click approve/reject.
export const isLegacyLeave = (request) => !request.approval_stage || request.approval_stage === 'legacy'

export const peso = (value) => Number(value ?? 0).toLocaleString('en-PH', {
  style: 'currency', currency: 'PHP', minimumFractionDigits: 2,
})

export function formatDate(value, options = { dateStyle: 'medium' }) {
  if (!value) return '—'
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-PH', { ...options, timeZone: 'Asia/Manila' }).format(date)
}

export function dayCount(startDate, endDate) {
  if (!startDate || !endDate) return 0
  return Math.round((new Date(`${endDate}T00:00:00`) - new Date(`${startDate}T00:00:00`)) / 86400000) + 1
}
