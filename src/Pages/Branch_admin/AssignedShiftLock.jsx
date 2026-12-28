import { useCallback, useEffect, useState } from 'react'
import { Lock, LockOpen } from 'lucide-react'
import { supabase } from '../../lib/client'
import { LIVE, useLiveRefresh } from '../../lib/liveUpdates'

// Assigned shifts are locked for the Branch Admin until the Super Admin unlocks the branch for some
// hours (Super Admin > Shift schedules). Migration 20261228180000_assigned_shift_lock.

const when = (value) => new Date(value).toLocaleString('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
})

// { state, unlocked, error, reload }. state is null until loaded; unlocked stays false until then.
export function useAssignedShiftLock(sessionToken) {
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const [, setTick] = useState(0)

  const reload = useCallback(async () => {
    if (!sessionToken) return
    const { data, error: loadError } = await supabase.rpc('branch_admin_get_shift_lock', { p_session_token: sessionToken })
    setError(loadError?.message ?? '')
    if (!loadError) setState(data)
  }, [sessionToken])
  useEffect(() => {
    const timer = window.setTimeout(reload, 0)
    return () => window.clearTimeout(timer)
  }, [reload])
  useLiveRefresh(sessionToken ? [LIVE.shiftLock, LIVE.shiftUnlockRequests] : null, reload)

  // Locks on screen the moment the time runs out.
  const until = state?.unlocked_until ? new Date(state.unlocked_until).getTime() : 0
  useEffect(() => {
    const left = until - Date.now()
    if (left <= 0) return undefined
    const timer = window.setTimeout(() => setTick((tick) => tick + 1), left + 500)
    return () => window.clearTimeout(timer)
  }, [until])

  return { state, unlocked: until > Date.now(), error, reload }
}

export default function AssignedShiftLock({ sessionToken, lock }) {
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { state, unlocked } = lock

  if (!state) return lock.error ? <p className="branch-face-message error" role="alert">Could not check the shift lock: {lock.error}</p> : null

  if (unlocked) {
    return (
      <p className="mb-4 flex items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200" role="status">
        <LockOpen className="size-5 shrink-0" aria-hidden="true" />
        <span><strong>Assigned shifts are unlocked</strong> until {when(state.unlocked_until)}.</span>
      </p>
    )
  }

  const waiting = state.request?.status === 'pending'
  const denied = state.request?.status === 'denied'
  const send = async (event) => {
    event.preventDefault()
    if (!reason.trim()) return setError('Write why the shifts need to change.')
    setBusy(true)
    setError('')
    const { error: sendError } = await supabase.rpc('branch_admin_request_shift_unlock', { p_session_token: sessionToken, p_reason: reason.trim() })
    setBusy(false)
    if (sendError) return setError(sendError.message)
    setAsking(false)
    setReason('')
    lock.reload()
  }

  return (
    <div className="mb-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700 ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center gap-3">
        <Lock className="size-5 shrink-0 text-slate-500" aria-hidden="true" />
        <p className="min-w-[14rem] flex-1" role="status">
          <strong className="text-slate-900">Assigned shifts are locked.</strong>{' '}
          {waiting
            ? `Waiting for the Super Admin since ${when(state.request.created_at)}.`
            : denied ? 'The Super Admin did not approve the last request.' : 'Only the Super Admin can unlock them.'}
        </p>
        {!waiting && !asking && (
          <button type="button" onClick={() => setAsking(true)} className="rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-600">
            Ask to unlock
          </button>
        )}
      </div>
      {asking && !waiting && (
        <form onSubmit={send} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-[14rem] flex-1">
            <span className="mb-1 block font-medium text-slate-900">Why do the shifts need to change?</span>
            <input type="text" value={reason} maxLength={300} onChange={(event) => { setReason(event.target.value); setError('') }} autoFocus
              placeholder="e.g. New schedule for next week" className="block w-full rounded-xl border-0 bg-white px-3.5 py-2.5 ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-gold-400" />
          </label>
          <button type="submit" disabled={busy} className="rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">{busy ? 'Sending…' : 'Send request'}</button>
          <button type="button" disabled={busy} onClick={() => { setAsking(false); setError('') }} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
        </form>
      )}
      {error && <p className="mt-2 text-rose-700" role="alert">{error}</p>}
    </div>
  )
}
