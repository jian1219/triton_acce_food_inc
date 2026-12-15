// Month-vs-month sales and expense calculations shared by the TAFI report and branch analytics.
// Amounts are kept in centavos (integers) to avoid floating-point drift.

export const EXPENSE_CATEGORIES = [
  { key: 'payroll', label: 'Payroll & benefits', color: '#267e69' },
  { key: 'inventory', label: 'Inventory purchases', color: '#d3a644' },
  { key: 'operating', label: 'Operating expenses', color: '#4d8daf' },
  { key: 'equipment', label: 'Equipment & fixtures', color: '#8972b2' },
  { key: 'advances', label: 'Employee advances', color: '#c46b52' }
]

export function expenseCategory(accountTitle) {
  const title = String(accountTitle ?? '').trim()
  if (/^inventory\b/i.test(title)) return 'inventory'
  if (/advances? to employees?|cash advance/i.test(title)) return 'advances'
  if (/wage|salar|employee benefit|\bsss\b|philhealth|pag-?ibig|hdmf|13th month|payroll|bonus/i.test(title)) return 'payroll'
  if (/equipment|furniture|fixture/i.test(title)) return 'equipment'
  return 'operating'
}

export function toCents(value) {
  const amount = Number(value)
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0
}

export function monthKeyOf(date) {
  if (typeof date !== 'string') return ''
  const key = date.slice(0, 7)
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(key) ? key : ''
}

function dayOf(date) {
  return Number(String(date).slice(8, 10)) || 0
}

/** Today's date in Manila as yyyy-mm-dd. */
export function manilaToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())
}

export function shiftMonth(key, delta) {
  const [year, month] = key.split('-').map(Number)
  const date = new Date(year, month - 1 + delta, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function daysInMonth(key) {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month, 0).getDate()
}

export function monthLabel(key, style = 'long') {
  if (!key) return ''
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('en-PH', { month: style, year: 'numeric' })
}

/** "Dec 1–15, 2026" or "December 2026". */
export function periodLabel(key, dayLimit) {
  if (!key) return ''
  if (!dayLimit || dayLimit >= daysInMonth(key)) return monthLabel(key)
  const [year, month] = key.split('-').map(Number)
  const short = new Date(year, month - 1, 1).toLocaleDateString('en-PH', { month: 'short' })
  return `${short} 1–${dayLimit}, ${year}`
}

/** Months that have any sales or expense rows, newest first, always including the current month. */
export function availableMonths(rowSets) {
  const keys = new Set([monthKeyOf(manilaToday())])
  rowSets.forEach((rows) => rows.forEach((row) => {
    const key = monthKeyOf(row.date)
    if (key) keys.add(key)
  }))
  return [...keys].sort().reverse()
}

/**
 * The comparison window for a month: the full month, or "month to date" when the
 * selected month is the current one (so a half month is not compared with a full one).
 */
export function comparisonWindow(monthKey, mode) {
  const today = manilaToday()
  const isCurrent = monthKeyOf(today) === monthKey
  if (mode === 'to-date' && isCurrent) {
    const day = dayOf(today)
    return {
      currentKey: monthKey,
      previousKey: shiftMonth(monthKey, -1),
      dayLimit: day,
      isPartial: true
    }
  }
  return { currentKey: monthKey, previousKey: shiftMonth(monthKey, -1), dayLimit: null, isPartial: false }
}

function inPeriod(row, key, dayLimit) {
  if (monthKeyOf(row.date) !== key) return false
  return !dayLimit || dayOf(row.date) <= dayLimit
}

/** Sales and expense totals for one month (optionally only days 1..dayLimit). */
export function summarizePeriod(sales, expenses, key, dayLimit = null) {
  const salesRows = sales.filter((row) => inPeriod(row, key, dayLimit))
  const expenseRows = expenses.filter((row) => inPeriod(row, key, dayLimit))

  const netSales = salesRows.reduce((total, row) => total + toCents(row.net_sales), 0)
  const grossSales = salesRows.reduce((total, row) => total + toCents(row.gross_sales), 0)
  const expense = expenseRows.reduce((total, row) => total + toCents(row.total), 0)

  const byCategory = Object.fromEntries(EXPENSE_CATEGORIES.map(({ key: k }) => [k, 0]))
  const byAccount = new Map()
  expenseRows.forEach((row) => {
    const amount = toCents(row.total)
    const title = String(row.account_titles ?? '').trim() || 'Unassigned'
    byCategory[expenseCategory(title)] += amount
    byAccount.set(title, (byAccount.get(title) ?? 0) + amount)
  })

  const salesDays = new Set(salesRows.map((row) => row.date)).size

  return {
    netSales,
    grossSales,
    expense,
    net: netSales - expense,
    expenseRatio: netSales > 0 ? (expense / netSales) * 100 : null,
    salesDays,
    averageDailySales: salesDays > 0 ? Math.round(netSales / salesDays) : 0,
    salesCount: salesRows.length,
    expenseCount: expenseRows.length,
    byCategory,
    byAccount
  }
}

export function emptySummary() {
  return summarizePeriod([], [], '0000-01')
}

/** Adds several summaries together (for the all-branch total). */
export function combineSummaries(summaries) {
  const total = emptySummary()
  const salesDays = []
  summaries.forEach((s) => {
    total.netSales += s.netSales
    total.grossSales += s.grossSales
    total.expense += s.expense
    total.salesCount += s.salesCount
    total.expenseCount += s.expenseCount
    salesDays.push(s.salesDays)
    Object.keys(total.byCategory).forEach((k) => { total.byCategory[k] += s.byCategory[k] })
    s.byAccount.forEach((value, title) => total.byAccount.set(title, (total.byAccount.get(title) ?? 0) + value))
  })
  total.net = total.netSales - total.expense
  total.expenseRatio = total.netSales > 0 ? (total.expense / total.netSales) * 100 : null
  total.salesDays = Math.max(0, ...salesDays)
  total.averageDailySales = total.salesDays > 0 ? Math.round(total.netSales / total.salesDays) : 0
  return total
}

/** Percent change, or null when there is nothing to compare with. */
export function percentChange(current, previous) {
  if (!previous) return null
  return ((current - previous) / Math.abs(previous)) * 100
}

/** Account titles with both months' amounts, largest current first. */
export function accountComparison(current, previous) {
  const titles = new Set([...current.byAccount.keys(), ...previous.byAccount.keys()])
  return [...titles]
    .map((title) => {
      const now = current.byAccount.get(title) ?? 0
      const before = previous.byAccount.get(title) ?? 0
      return { title, category: expenseCategory(title), current: now, previous: before, change: now - before, percent: percentChange(now, before) }
    })
    .sort((a, b) => b.current - a.current || b.previous - a.previous)
}

const pesoFormatter = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 2 })
const compactPesoFormatter = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', notation: 'compact', maximumFractionDigits: 1 })

export const formatPesoCents = (cents) => pesoFormatter.format((cents ?? 0) / 100)
export const formatCompactPesoCents = (cents) => compactPesoFormatter.format((cents ?? 0) / 100)
export const formatPercent = (value, digits = 1) => (value === null || value === undefined ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`)
