import { supabase } from './client'

// Menu, recipes and daily menu sales (supabase/migrations/20261217090000_*). Branch Admin and
// TAFI Admin calls are authorized from their workspace session token.
async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data ?? []
}

export const menuApi = {
  // TAFI Admin
  listMenuItems: (token) => call('tafi_admin_list_menu_items', { p_session_token: token }),
  listRecipeStockItems: (token) => call('tafi_admin_list_recipe_stock_items', { p_session_token: token }),
  saveMenuItem: (token, { id, name, category, price, isActive, ingredients }) =>
    call('tafi_admin_save_menu_item', {
      p_session_token: token,
      p_menu_item_id: id || null,
      p_name: name,
      p_category: category,
      p_price: Number(price || 0),
      p_is_active: isActive,
      p_ingredients: ingredients.map((line) => ({ stock_inventory_id: line.stock_inventory_id, quantity: Number(line.quantity) })),
    }),
  deleteMenuItem: (token, id) => call('tafi_admin_delete_menu_item', { p_session_token: token, p_menu_item_id: id }),
  tafiSalesSummary: (token, branchId, start, end) =>
    call('tafi_admin_menu_sales_summary', { p_session_token: token, p_branch_id: branchId, p_start: start, p_end: end }),
  tafiUsageReport: (token, branchId, start, end) =>
    call('tafi_admin_menu_usage_report', { p_session_token: token, p_branch_id: branchId, p_start: start, p_end: end }),

  // Branch Admin
  listMenuSales: (token, date) => call('branch_admin_list_menu_sales', { p_session_token: token, p_sale_date: date }),
  saveMenuSales: (token, date, lines) =>
    call('branch_admin_save_menu_sales', { p_session_token: token, p_sale_date: date, p_lines: lines }),
  branchSalesSummary: (token, start, end) =>
    call('branch_admin_menu_sales_summary', { p_session_token: token, p_start: start, p_end: end }),
  branchUsageReport: (token, start, end) =>
    call('branch_admin_menu_usage_report', { p_session_token: token, p_start: start, p_end: end }),
}

export const pesoAmount = (value) => Number(value ?? 0).toLocaleString('en-PH', {
  style: 'currency', currency: 'PHP', minimumFractionDigits: 2,
})

export const qty = (value) => Number(value ?? 0).toLocaleString('en-PH', { maximumFractionDigits: 3 })

export function manilaDate(offsetDays = 0) {
  const now = new Date(Date.now() + offsetDays * 86400000)
  return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
}

export function shiftDate(dateKey, days) {
  const date = new Date(`${dateKey}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export const longDate = (dateKey) => new Date(`${dateKey}T00:00:00`).toLocaleDateString('en-PH', {
  weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
})

// How far actual stock-out is from what the sold menu should have used.
export const USAGE_TOLERANCE = 0.05
export function usageStatus(row) {
  const expected = Number(row.expected_quantity)
  const actual = Number(row.actual_quantity)
  const diff = actual - expected
  if (!row.in_recipe && actual > 0) return { key: 'no_recipe', label: 'Not in any recipe', tone: 'slate' }
  if (expected > 0 && actual === 0) return { key: 'not_scanned', label: 'No stock-out scanned', tone: 'amber' }
  if (Math.abs(diff) <= Math.max(expected * USAGE_TOLERANCE, 0.0005)) return { key: 'ok', label: 'Matched', tone: 'green' }
  const pct = expected > 0 ? ` (${diff > 0 ? '+' : ''}${Math.round((diff / expected) * 100)}%)` : ''
  return diff > 0
    ? { key: 'over', label: `Used more than sold${pct}`, tone: 'red' }
    : { key: 'under', label: `Used less than sold${pct}`, tone: 'amber' }
}
