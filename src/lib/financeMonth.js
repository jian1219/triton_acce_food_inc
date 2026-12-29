import { supabase } from './client'

// One month's targets, sales and expenses for every branch, for the accounting dashboard
// (components/AccountingDashboard.jsx) and the Accountant phone app.
// Data: public.finance_month_dashboard (targets, Cash Receipts Journal, Branch CDJ).

export const peso = (value, digits = 0) => `₱${Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
export const compact = (value) => {
  const v = Math.abs(value)
  if (v >= 1_000_000) return `${(value / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`
  if (v >= 10_000) return `${Math.round(value / 1000)}K`
  return Math.round(value).toLocaleString('en-PH')
}
export const pct = (value, digits = 1) => (value === null || !Number.isFinite(value) ? '—' : `${value.toFixed(digits)}%`)
export const monthKeyOf = (dateKey) => dateKey.slice(0, 7)
export const shiftMonth = (key, delta) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
export const monthTitle = (key) => new Date(`${key}-15T00:00:00`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
export const dayLabel = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })
const num = (value) => (value === null || value === undefined ? 0 : Number(value))
const dateKeyOf = (value) => (typeof value === 'string' ? value.slice(0, 10) : new Date(value).toISOString().slice(0, 10))

export async function loadMonth(sessionToken, key) {
  const { data, error } = await supabase.rpc('finance_month_dashboard', { p_session_token: sessionToken, p_month: `${key}-01` })
  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => ({ ...row, day: dateKeyOf(row.day) }))
}

export function summarize(rows) {
  const byBranch = new Map()
  const byDay = new Map()
  const blank = () => ({ target: 0, achieved: 0, gross: 0, net: 0, expense: 0, targetDays: 0 })
  for (const row of rows) {
    const target = num(row.target_sales)
    const gross = num(row.gross_sales)
    const b = byBranch.get(row.branch_id) ?? { id: row.branch_id, name: row.branch_name, ...blank() }
    const d = byDay.get(row.day) ?? { day: row.day, ...blank() }
    for (const item of [b, d]) {
      item.gross += gross
      item.net += num(row.net_sales)
      item.expense += num(row.expense)
      if (target > 0) {
        item.target += target
        item.achieved += gross
        item.targetDays += 1
      }
    }
    byBranch.set(row.branch_id, b)
    byDay.set(row.day, d)
  }
  const finish = (item) => ({
    ...item,
    rate: item.target > 0 ? (item.achieved / item.target) * 100 : null,
    income: item.net - item.expense,
    expenseRatio: item.net > 0 ? (item.expense / item.net) * 100 : null,
  })
  const branches = [...byBranch.values()].map(finish).sort((a, b) => a.name.localeCompare(b.name))
  const total = finish(branches.reduce((sum, b) => {
    Object.keys(blank()).forEach((key) => { sum[key] += b[key] })
    return sum
  }, blank()))
  return { branches, days: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map(finish), total }
}
