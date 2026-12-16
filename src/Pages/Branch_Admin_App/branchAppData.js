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
export const needsBranchAdmin = ({ kind, request }) => (kind === 'leave'
  ? request.status === 'pending' && request.approval_stage === 'filed'
  : request.status === 'pending')

export const inventoryApi = {
  today: (token) => unwrap(listBranchAdminInventoryDailyLog(token)),
  dates: (token) => unwrap(listBranchAdminInventoryUsageDates(token)),
  history: (token, date) => unwrap(listBranchAdminInventoryUsageHistory(token, date)),
  record: (token, branchInventoryId, quantity) => unwrap(recordBranchAdminInventoryDailyUsage(token, branchInventoryId, quantity)),
}
