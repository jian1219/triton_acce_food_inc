import { useEffect, useState } from 'react'
import { LIVE, useLiveRefresh } from './liveUpdates'

// Overtime from the face attendance (migration 20270102140000_face_attendance_overtime): after the
// time out, the next scan shows an Overtime button. Whole hours, rounded up, are added to the
// employee's overtime hours of that day.

export const overtimeHoursText = (hours) => `${Number(hours)} ${Number(hours) === 1 ? 'hour' : 'hours'}`

// Overtime rows that stay up to date. load returns { data, error }; key changes when it asks for
// something else (empty key = nothing to load yet).
export function useFaceOvertime(load, key) {
  const [state, setState] = useState({ key: '', rows: [], error: '' })
  const [version, setVersion] = useState(0)
  const reload = () => setVersion((n) => n + 1)
  useLiveRefresh(key ? [LIVE.overtime] : [], reload)
  useEffect(() => {
    if (!key) return undefined
    let active = true
    load().then(({ data, error }) => {
      if (active) setState((s) => (error ? { key, rows: s.key === key ? s.rows : [], error: error.message } : { key, rows: data ?? [], error: '' }))
    })
    return () => { active = false }
    // load is made new on every render; key says when it asks for something else
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version])
  return { rows: state.key === key ? state.rows : [], error: state.key === key ? state.error : '', reload }
}

// New hours arrived while the overtime form is open: show them, but keep what was typed and not
// saved yet. before / after are the saved hours ({ key: '2' }), current is the form.
export function mergeOvertimeHours(current, before, after) {
  const next = { ...current }
  new Set([...Object.keys(before), ...Object.keys(after)]).forEach((key) => {
    if ((current[key] ?? '') !== (before[key] ?? '')) return
    if (after[key] === undefined) delete next[key]
    else next[key] = after[key]
  })
  return next
}
