import { useCallback, useEffect, useState } from 'react'
import { manilaToday } from '../../lib/branchFinance'
import { withoutHeadOffice } from '../../lib/branches'
import { countFinanceRoyaltyFeeReceipts, listFinanceRoyaltyFeeBillings } from '../../lib/supabase'
import { royaltyBreakdown } from '../../lib/tunaRoyalty'

// Royalty billing months of one year (every branch, up to this month) with their receipt counts.
export function useRoyaltyMonths(token, year) {
  const [state, setState] = useState({ key: '', rows: [], counts: {}, error: '' })
  const [reload, setReload] = useState(0)
  const key = `${year}:${reload}`
  useEffect(() => {
    let cancelled = false
    Promise.all([listFinanceRoyaltyFeeBillings(token, year), countFinanceRoyaltyFeeReceipts(token, year)]).then(([billings, counts]) => {
      if (cancelled) return
      const currentMonth = manilaToday().slice(0, 7)
      const rows = withoutHeadOffice(billings.data ?? [])
        .map((row) => ({ ...row, monthKey: String(row.billing_month).slice(0, 7) }))
        .filter((row) => row.monthKey <= currentMonth)
        .map((row) => ({ ...row, breakdown: row.billing_id ? royaltyBreakdown(row.subtotal, row.royalty_rate) : null }))
      setState({
        key,
        rows,
        counts: Object.fromEntries((counts.data ?? []).map((item) => [item.billing_id, Number(item.receipt_count)])),
        error: billings.error?.message || counts.error?.message || '',
      })
    })
    return () => { cancelled = true }
  }, [token, year, key])
  const setCount = useCallback((billingId, count) => {
    setState((s) => ({ ...s, counts: { ...s.counts, [billingId]: count } }))
  }, [])
  return { ...state, loading: state.key !== key, reload: () => setReload((n) => n + 1), setCount }
}

