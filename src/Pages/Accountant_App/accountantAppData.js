import { useMemo } from 'react'
import { manilaToday } from '../../lib/branchFinance'
import { loadMonth, monthKeyOf, shiftMonth, summarize } from '../../lib/financeMonth'
import { useLoad } from '../Employee_Account/employeeUi'

// One month of sales and expenses next to the month before. While a month is still going on, it is
// compared with the same days of last month.
export function useFinanceMonth(token, month) {
  const today = manilaToday()
  const inProgress = month === monthKeyOf(today)
  const dayLimit = Number(today.slice(8))
  const state = useLoad(async () => {
    const [rows, before] = await Promise.all([loadMonth(token, month), loadMonth(token, shiftMonth(month, -1))])
    return { month, rows, before }
  }, [token, month])
  // The numbers of the month shown before stay hidden until this month's have arrived.
  const data = state.data?.month === month ? state.data : null
  return useMemo(() => {
    const comparable = (data?.before ?? []).filter((row) => !inProgress || Number(row.day.slice(8)) <= dayLimit)
    return {
      ready: Boolean(data),
      error: state.error,
      reload: state.reload,
      rows: data?.rows ?? [],
      today,
      now: summarize(data?.rows ?? []),
      before: summarize(comparable),
      vsLabel: inProgress ? `vs 1–${dayLimit} last month` : 'vs last month',
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, state.error, inProgress, dayLimit, today])
}

// A bill that still needs work: money is still due, or its check is not finished.
export const isOpenBill = (bill) => Number(bill.balance_due) > 0 || bill.status !== 'paid'

export async function rows(request) {
  const { data, error } = await request
  if (error) throw new Error(error.message)
  return data ?? []
}
