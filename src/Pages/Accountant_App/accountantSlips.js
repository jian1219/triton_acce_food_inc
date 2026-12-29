import { supabase } from '../../lib/client'
import { manilaToday } from '../../lib/branchFinance'

export async function slipRpc(name, args) {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(error.message)
  return data ?? []
}

export function shiftDay(dateKey, days) {
  const date = new Date(`${dateKey}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

// Slips with a problem today and yesterday, with the day to open for them.
export async function slipsToCheck(token) {
  const today = manilaToday()
  const days = await Promise.all([today, shiftDay(today, -1)].map(async (date) => ({
    date,
    count: (await slipRpc('office_list_order_slip_branches', { p_session_token: token, p_slip_date: date })).reduce((sum, branch) => sum + Number(branch.issue_count || 0), 0),
  })))
  return { count: days[0].count + days[1].count, date: (days.find((day) => day.count > 0) ?? days[0]).date }
}
