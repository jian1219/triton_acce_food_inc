import { useEffect, useState } from 'react'
import { supabase } from './client'

// When employees may scan their face (tablet and phone), set by the Super Admin in
// Control Center > Shift schedules > Scan time rules. One set of rules for every branch.
// Migration 20261228090000_attendance_scan_time_rules.

// The rules before they could be changed; used until the saved rules have loaded.
export const DEFAULT_SCAN_RULES = {
  in_opens_minutes: 15,
  in_closes_minutes: null, // null: time in is allowed until the part of the shift ends
  out_opens_minutes: 15,
  break_out_closes_minutes: 15,
  last_out_until: '23:30',
}

export function useAttendanceScanRules() {
  const [rules, setRules] = useState(null)
  useEffect(() => {
    let cancelled = false
    supabase.rpc('get_attendance_scan_rules').then(({ data, error }) => {
      if (!cancelled && !error && data?.[0]) setRules(data[0])
    })
    return () => { cancelled = true }
  }, [])
  return rules ?? DEFAULT_SCAN_RULES
}

const toMinutes = (value) => {
  const [h, m] = String(value ?? '').slice(0, 5).split(':').map(Number)
  return Number.isFinite(h) ? h * 60 + (m || 0) : null
}

// '08:45' from '09:00' and -15.
export const addMinutes = (value, minutes) => {
  const start = toMinutes(value)
  if (start === null) return ''
  const total = Math.min(Math.max(start + minutes, 0), 23 * 60 + 59)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

// '9:30 AM'.
export const clockLabel = (value) => {
  const total = toMinutes(value)
  if (total === null) return ''
  return new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit' })
    .format(new Date(2000, 0, 1, Math.floor(total / 60), total % 60))
}

// When time in closes for a part from start to end.
export const scanInCloses = (start, end, rules) =>
  rules.in_closes_minutes == null ? end
    : (toMinutes(addMinutes(start, rules.in_closes_minutes)) < toMinutes(end) ? addMinutes(start, rules.in_closes_minutes) : end)

// The scan windows of a shift: [{ label, from, until, lateAfter }].
export function scanWindows({ firstStart, firstEnd, secondStart, secondEnd }, rules) {
  const split = Boolean(secondStart && secondEnd)
  const windows = [
    { label: split ? 'In #1' : 'In', from: addMinutes(firstStart, -rules.in_opens_minutes), until: scanInCloses(firstStart, firstEnd, rules), lateAfter: firstStart },
    {
      label: split ? 'Out #1 (break)' : 'Out',
      from: addMinutes(firstEnd, -rules.out_opens_minutes),
      until: split ? addMinutes(firstEnd, rules.break_out_closes_minutes) : rules.last_out_until,
    },
  ]
  if (split) {
    windows.push(
      { label: 'In #2', from: addMinutes(secondStart, -rules.in_opens_minutes), until: scanInCloses(secondStart, secondEnd, rules), lateAfter: secondStart },
      { label: 'Out #2', from: addMinutes(secondEnd, -rules.out_opens_minutes), until: rules.last_out_until },
    )
  }
  return windows
}
