import { useEffect, useState } from 'react'
import { supabase } from './client'

// A branch's attendance shifts, set by the Super Admin (Control Center > Shift schedules).
// Each shift's code is its times, for example '9am-2pm | 6pm-9pm'. Give the branch id, or the
// Branch Admin session token. Migration 20261221110000_branch_shift_schedules.

// Used until the branch's own list has loaded.
const DEFAULT_SHIFTS = ['9am-2pm | 6pm-9pm', '11am-4pm | 6pm-9pm', '1pm-9pm'].map((code) => ({ code }))

export function useBranchShifts({ branchId, sessionToken } = {}) {
  const [shifts, setShifts] = useState(null)

  useEffect(() => {
    if (!branchId && !sessionToken) return undefined
    let cancelled = false
    supabase.rpc('list_branch_attendance_shifts', { p_branch_id: branchId || null, p_session_token: branchId ? null : sessionToken })
      .then(({ data, error }) => {
        if (!cancelled) setShifts(error ? null : (data ?? []))
      })
    return () => { cancelled = true }
  }, [branchId, sessionToken])

  const list = shifts ?? DEFAULT_SHIFTS
  return {
    loaded: shifts !== null,
    shifts: list,
    codes: list.map((shift) => shift.code),
  }
}

// One part (two scans): there is no break in the shift's code.
export const isSingleShift = (code) => Boolean(code) && !code.includes('|')

// The branch's shifts, plus the value already chosen when it is an old shift the branch no longer uses.
export const shiftChoices = (codes, current) => (current && !codes.includes(current) ? [...codes, current] : codes)

// '9am-2pm | 6pm-9pm' → '9am - 2pm | 6pm - 9pm'.
export const formatShiftLabel = (code) => (code ? code.replace(/-/g, ' - ') : '')

// For a month's shift counts: the usual shifts, then any other shift found in the records.
export const shiftDetailsFor = (records) => {
  const codes = DEFAULT_SHIFTS.map((shift) => shift.code)
  for (const record of records) {
    if (record?.shift && !codes.includes(record.shift)) codes.push(record.shift)
  }
  return codes.map((code) => ({ value: code, label: formatShiftLabel(code) }))
}
