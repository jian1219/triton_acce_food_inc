import { supabase } from '../../lib/client'
import { workflowApi } from '../../lib/workflowApi'
import {
  listBranchAdminInventoryDailyLog,
  listBranchAdminInventoryUsageDates,
  listBranchAdminInventoryUsageHistory,
  recordBranchAdminInventoryDailyUsage,
} from '../../lib/supabase'

const unwrap = async (promise) => {
  const { data, error } = await promise
  if (error) throw new Error(error.message)
  return data ?? []
}

// Requests the Branch Admin acts on, newest first.
export async function loadBranchRequests() {
  const [cashAdvances, leaves] = await Promise.all([workflowApi.listCashAdvances(), workflowApi.listLeaves()])
  return [
    ...(cashAdvances ?? []).map((request) => ({ kind: 'cash_advance', request, at: request.submitted_at })),
    ...(leaves ?? []).filter((request) => request.approval_stage !== 'legacy').map((request) => ({ kind: 'leave', request, at: request.created_at })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at))
}

// Waiting for the Branch Admin to prepare.
// A Store Manager's own cash advance is approved here in one step; a Branch Admin's own goes to
// the Store Manager.
export const needsBranchAdmin = ({ kind, request }) => {
  if (kind === 'leave') return request.status === 'pending' && request.approval_stage === 'filed'
  if (request.requester_role === 'store_manager') return ['pending', 'prepared'].includes(request.status)
  if (request.requester_role === 'branch_admin') return false
  return request.status === 'pending'
}
export const isStoreManagerOwnCash = (item) => item.kind === 'cash_advance' && item.request.requester_role === 'store_manager'

export const inventoryApi = {
  today: (token) => unwrap(listBranchAdminInventoryDailyLog(token)),
  dates: (token) => unwrap(listBranchAdminInventoryUsageDates(token)),
  history: (token, date) => unwrap(listBranchAdminInventoryUsageHistory(token, date)),
  record: (token, branchInventoryId, quantity) => unwrap(recordBranchAdminInventoryDailyUsage(token, branchInventoryId, quantity)),
}

const rpc = (name, args) => unwrap(supabase.rpc(name, args))

// Daily order slip photos (migration 20261218280000_branch_order_slips).
export const orderSlipApi = {
  dates: (token) => rpc('branch_admin_list_order_slip_dates', { p_session_token: token, p_limit: 90 }),
  list: (token, date) => rpc('branch_admin_list_order_slips', { p_session_token: token, p_slip_date: date }),
  get: async (token, id) => (await rpc('branch_admin_get_order_slip', { p_session_token: token, p_photo_id: id }))[0] ?? null,
  remove: (token, id) => rpc('branch_admin_delete_order_slip', { p_session_token: token, p_photo_id: id }),
  upload: (token, { date, fileName, contentType, fileBase64, thumbBase64 }) => rpc('branch_admin_upload_order_slip', {
    p_session_token: token, p_slip_date: date, p_file_name: fileName, p_content_type: contentType,
    p_file_base64: fileBase64, p_thumb_base64: thumbBase64,
  }),
}
