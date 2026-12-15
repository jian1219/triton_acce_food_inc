// Tuna stock consumption weeks and monthly royalty fee billing math
// (follows "Monthly Tuna Stocks & Royalty Fee Billing.xlsx").
import { daysInMonth, manilaToday, monthKeyOf } from './branchFinance'

// ---------------------------------------------------------------------------------------------
// Consumption weeks: calendar weeks, Monday to Sunday, cut at the month's first and last day so
// every month adds up on its own (e.g. Feb 2026: Feb 1 (Sun), 2–8, 9–15, 16–22, 23–28).
// ---------------------------------------------------------------------------------------------

const shortMonth = (key) => {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('en-PH', { month: 'short' })
}

const weekdayShort = (monthKey, day) => {
  const [year, month] = monthKey.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('en-PH', { weekday: 'short' })
}

export function tunaWeeks(monthKey) {
  if (!monthKey) return []
  const [year, month] = monthKey.split('-').map(Number)
  const lastDay = daysInMonth(monthKey)
  const mondayOffset = (new Date(year, month - 1, 1).getDay() + 6) % 7 // 0 when the 1st is a Monday
  const pad = (day) => `${monthKey}-${String(day).padStart(2, '0')}`
  const weeks = []
  let startDay = 1
  while (startDay <= lastDay) {
    const endDay = Math.min(lastDay, startDay + 6 - ((mondayOffset + startDay - 1) % 7))
    const no = weeks.length + 1
    const days = endDay - startDay + 1
    weeks.push({
      no,
      startDate: pad(startDay),
      endDate: pad(endDay),
      label: `Week ${no}`,
      range: startDay === endDay
        ? `${shortMonth(monthKey)} ${startDay} (${weekdayShort(monthKey, startDay)})`
        : `${shortMonth(monthKey)} ${startDay}–${endDay}`,
      isPartial: days < 7,
      days
    })
    startDay = endDay + 1
  }
  return weeks
}

/** Week number (within its month) of a YYYY-MM-DD date. */
export function weekOfDate(date) {
  const value = String(date).slice(0, 10)
  return tunaWeeks(value.slice(0, 7)).find((week) => value >= week.startDate && value <= week.endDate)?.no ?? 1
}

/** Weeks that have started (on Manila time) — the Branch Admin can only record these. */
export function startedWeeks(monthKey, today = manilaToday()) {
  return tunaWeeks(monthKey).filter((week) => week.startDate <= today)
}

export const currentMonthKey = () => monthKeyOf(manilaToday())

export const kgFormatter = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
export const formatKg = (value) => `${kgFormatter.format(Number(value) || 0)} kg`

/** Line value in centavos (kg × saved price per kg). */
export const lineCents = (row) => Math.round((Number(row.quantity_kg) || 0) * (Number(row.price_per_kg) || 0) * 100)

/**
 * Product × week matrix for one branch and month.
 * rows: consumption rows of that branch (any month); products: price list for row order.
 */
export function consumptionMatrix(rows, products, monthKey) {
  const weeks = tunaWeeks(monthKey)
  const monthRows = rows.filter((row) => monthKeyOf(String(row.consumption_month)) === monthKey)
  const byProduct = new Map()

  const ensure = (id, name, price, sortOrder) => {
    if (!byProduct.has(id)) {
      byProduct.set(id, { productId: id, name, pricePerKg: Number(price) || 0, sortOrder: sortOrder ?? 0, weeks: {}, totalKg: 0, totalCents: 0 })
    }
    return byProduct.get(id)
  }

  products.forEach((product) => {
    if (product.is_active !== false) ensure(product.id, product.name, product.price_per_kg, product.sort_order)
  })

  const weekTotals = Object.fromEntries(weeks.map((week) => [week.no, { kg: 0, cents: 0, lines: 0 }]))
  monthRows.forEach((row) => {
    const entry = ensure(row.product_id, row.product_name, row.price_per_kg, row.sort_order)
    const kg = Number(row.quantity_kg) || 0
    const cents = lineCents(row)
    const weekNo = row.consumption_date ? weekOfDate(row.consumption_date) : row.week_no
    entry.weeks[weekNo] = (entry.weeks[weekNo] ?? 0) + kg
    entry.totalKg += kg
    entry.totalCents += cents
    if (weekTotals[weekNo]) {
      weekTotals[weekNo].kg += kg
      weekTotals[weekNo].cents += cents
      weekTotals[weekNo].lines += 1
    }
  })

  const items = [...byProduct.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  const totalKg = items.reduce((sum, item) => sum + item.totalKg, 0)
  const totalCents = items.reduce((sum, item) => sum + item.totalCents, 0)
  const recordedWeeks = weeks.filter((week) => weekTotals[week.no].lines > 0).map((week) => week.no)
  return { weeks, items, weekTotals, totalKg, totalCents, recordedWeeks }
}

// ---------------------------------------------------------------------------------------------
// Royalty fee billing
// ---------------------------------------------------------------------------------------------

export const ROYALTY_RATES = [
  { value: 0.03, label: '3%' },
  { value: 0.015, label: '1.5%' }
]

export const PAYMENT_STATUSES = [
  { value: 'pending', label: 'Pending' },
  { value: 'deposited', label: 'Deposited' },
  { value: 'cleared', label: 'Cleared' }
]

export const rateLabel = (rate) => ROYALTY_RATES.find((option) => Math.abs(option.value - Number(rate)) < 1e-9)?.label ?? `${(Number(rate) * 100).toFixed(1)}%`

/**
 * Same formulas as the RF Billing sheet. Every value is in centavos; intermediate values are
 * not rounded (like Excel), each result is rounded to the centavo for display.
 *   Royalty fee        = subtotal × rate
 *   20% check          = royalty fee × 20%      80% cash = royalty fee × 80%
 *   VAT                = 20% check × 12 / 112
 *   Net of VAT         = 20% check − VAT
 *   20% EWT            = Net of VAT × 20%       (BIR remittance)
 *   Amount due         = Net of VAT − EWT
 *   Total amount due   = Amount due + VAT        (check issuance)
 *   Grand total        = Total amount due + 80% cash
 */
export function royaltyBreakdown(subtotal, rate) {
  const base = Number(subtotal) || 0
  const royaltyFee = base * (Number(rate) || 0)
  const check20 = royaltyFee * 0.2
  const cash80 = royaltyFee * 0.8
  const vat = (check20 * 0.12) / 1.12
  const netOfVat = check20 - vat
  const ewt = netOfVat * 0.2
  const amountDue = netOfVat - ewt
  const totalAmountDue = amountDue + vat
  const grandTotal = totalAmountDue + cash80
  const cents = (value) => Math.round(value * 100)
  return {
    subtotal: cents(base),
    royaltyFee: cents(royaltyFee),
    check20: cents(check20),
    cash80: cents(cash80),
    vat: cents(vat),
    netOfVat: cents(netOfVat),
    ewt: cents(ewt),
    amountDue: cents(amountDue),
    totalAmountDue: cents(totalAmountDue),
    grandTotal: cents(grandTotal)
  }
}

export const BREAKDOWN_KEYS = ['subtotal', 'royaltyFee', 'check20', 'cash80', 'vat', 'netOfVat', 'ewt', 'amountDue', 'totalAmountDue', 'grandTotal']

export function sumBreakdowns(list) {
  const total = Object.fromEntries(BREAKDOWN_KEYS.map((key) => [key, 0]))
  list.forEach((item) => BREAKDOWN_KEYS.forEach((key) => { total[key] += item[key] ?? 0 }))
  return total
}

// ---------------------------------------------------------------------------------------------
// Daily entries
// ---------------------------------------------------------------------------------------------

/** Every date of a week ({ startDate, endDate }) as YYYY-MM-DD. */
export function weekDates(week) {
  if (!week) return []
  const dates = []
  const start = Number(week.startDate.slice(8, 10))
  const end = Number(week.endDate.slice(8, 10))
  const monthKey = week.startDate.slice(0, 7)
  for (let day = start; day <= end; day += 1) dates.push(`${monthKey}-${String(day).padStart(2, '0')}`)
  return dates
}


export function shortDay(date) {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('en-PH', { weekday: 'short', day: 'numeric' })
}

/** Totals per date: { [date]: { kg, cents, lines } }. */
export function dailyTotals(rows) {
  const totals = {}
  rows.forEach((row) => {
    const date = String(row.consumption_date).slice(0, 10)
    const entry = totals[date] ?? { kg: 0, cents: 0, lines: 0 }
    entry.kg += Number(row.quantity_kg) || 0
    entry.cents += lineCents(row)
    entry.lines += 1
    totals[date] = entry
  })
  return totals
}

/** Product × day table for the given dates, with a total column (the workbook's daily sheet). */
export function daysMatrix(rows, products, dates) {
  const dateSet = new Set(dates)
  const byProduct = new Map()
  const ensure = (id, name, price, sortOrder) => {
    if (!byProduct.has(id)) byProduct.set(id, { productId: id, name, pricePerKg: Number(price) || 0, sortOrder: sortOrder ?? 0, days: {}, totalKg: 0, totalCents: 0 })
    return byProduct.get(id)
  }
  products.forEach((product) => {
    if (product.is_active !== false) ensure(product.id, product.name, product.price_per_kg, product.sort_order)
  })
  const dayRows = rows.filter((row) => dateSet.has(String(row.consumption_date).slice(0, 10)))
  dayRows.forEach((row) => {
    const entry = ensure(row.product_id, row.product_name, row.price_per_kg, row.sort_order)
    const date = String(row.consumption_date).slice(0, 10)
    const kg = Number(row.quantity_kg) || 0
    entry.days[date] = (entry.days[date] ?? 0) + kg
    entry.totalKg += kg
    entry.totalCents += lineCents(row)
  })
  const items = [...byProduct.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  const totals = dailyTotals(dayRows)
  return {
    dates,
    items,
    dayTotals: totals,
    totalKg: items.reduce((sum, item) => sum + item.totalKg, 0),
    totalCents: items.reduce((sum, item) => sum + item.totalCents, 0)
  }
}
