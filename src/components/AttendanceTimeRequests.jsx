import { useEffect, useId, useState } from 'react'
import { ArrowRight, Check, ChevronDown, Clock, Plus, X } from 'lucide-react'
import { Alert, Button, cx } from './ui'
import FormModal from './FormModal'
import { useConfirm } from '../lib/ConfirmationContext'
import { useViewOnly } from '../lib/viewOnly'
import { clockTime, requestDay, scanLabels, scanTime, timeRequestApi, useTimeRequests } from '../lib/attendanceTimeRequests'

// Time requests (see lib/attendanceTimeRequests.js): the Branch Admin's form and list, and the TAFI
// Admin's list with Accept and Reject.

const REASONS = ['Forgot to scan', 'Tablet low battery', 'Phone problem', 'No internet']
const statusNames = { present: 'Present', present_late: 'Present (Late)', half_day: 'Half Day' }
const minutes = (value) => (value > 0 ? `${value} min late` : 'not late')
const manilaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())
const daysBefore = (date, days) => new Date(new Date(`${date}T00:00:00Z`).getTime() - days * 86400000).toISOString().slice(0, 10)

// The day after accepting, in words.
function dayAfter(request) {
  if (request.is_invalid_after) return `${minutes(request.late_after)}, but still no time out, so the day is not counted`
  return [minutes(request.late_after), statusNames[request.status_after]].filter(Boolean).join(', ')
}

function Changes({ request }) {
  const labels = scanLabels(request.shift)
  return (
    <ul className="space-y-1">
      {request.times.map((time, index) => time && (
        <li key={index} className="flex items-center gap-2 whitespace-nowrap text-sm">
          <span className="w-20 shrink-0 text-slate-500">{labels[index]}</span>
          <span className="text-slate-500">{request.scans_before[index] ? scanTime(request.scans_before[index]) : 'No scan'}</span>
          <ArrowRight className="size-3.5 shrink-0 text-slate-400" role="img" aria-label="to" />
          <strong className="tabular-nums text-slate-900">{clockTime(time)}</strong>
        </li>
      ))}
    </ul>
  )
}

function StatusBadge({ status }) {
  const [label, tone] = {
    pending: ['Waiting', 'bg-amber-50 text-amber-800 ring-amber-200'],
    accepted: ['Accepted', 'bg-emerald-50 text-emerald-800 ring-emerald-200'],
    rejected: ['Rejected', 'bg-rose-50 text-rose-700 ring-rose-200'],
  }[status]
  return <span className={cx('inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1', tone)}>{label}</span>
}

function RequestRow({ request, showBranch, children }) {
  const answered = request.status !== 'pending'
  return (
    <li className="grid gap-x-6 gap-y-3 py-4 lg:grid-cols-[minmax(0,1fr)_17.5rem_minmax(0,1.2fr)_auto]">
      <div className="min-w-0 text-sm">
        <strong className="block text-slate-900">{request.employee_name}</strong>
        <span className="block text-slate-500">{showBranch ? request.branch_name : request.employee_code}</span>
        <span className="mt-1 block text-slate-700">{requestDay(request.attendance_date)}</span>
        <span className="block text-slate-500">{request.shift}</span>
      </div>
      <Changes request={request} />
      <div className="min-w-0 space-y-1 text-sm">
        <p className="break-words text-slate-900">{request.reason}</p>
        <p className="text-slate-500">Asked by {request.requested_name}</p>
        {request.problem
          ? <p className="text-rose-700">Cannot be accepted: {request.problem}</p>
          : request.status !== 'rejected' && <p className="text-slate-700">{request.scans_before.some(Boolean) ? minutes(request.late_before) : 'No scans'} <ArrowRight className="inline size-3.5 text-slate-400" role="img" aria-label="to" /> <strong>{dayAfter(request)}</strong></p>}
        {answered && <p className="break-words text-slate-500">{request.status === 'accepted' ? 'Accepted' : 'Rejected'} by {request.decided_name}{request.decision_note ? `: ${request.decision_note}` : ''}</p>}
      </div>
      <div className="flex flex-wrap items-start gap-2 lg:justify-end">{children ?? <StatusBadge status={request.status} />}</div>
    </li>
  )
}

function Answered({ rows, showBranch }) {
  const [open, setOpen] = useState(false)
  if (!rows.length) return null
  return (
    <div className="border-t border-slate-200 pt-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-lg py-1.5 text-sm font-semibold text-brand-700 hover:text-brand-600">
        <ChevronDown className={cx('size-4 transition', open && 'rotate-180')} aria-hidden="true" />
        {open ? 'Hide' : 'Show'} answered requests, last 30 days ({rows.length})
      </button>
      {open && <ul className="divide-y divide-slate-200">{rows.map((row) => <RequestRow key={row.request_id} request={row} showBranch={showBranch} />)}</ul>}
    </div>
  )
}

function TimeRequestForm({ sessionToken, employees, shiftCodes, startDate, onClose, onSent }) {
  const id = useId()
  const today = manilaToday()
  const [employeeCode, setEmployeeCode] = useState('')
  const [date, setDate] = useState(startDate)
  const [loaded, setLoaded] = useState({ key: '', day: null, error: '' })
  const [shift, setShift] = useState('')
  const [times, setTimes] = useState(['', '', '', ''])
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const key = employeeCode && date ? `${employeeCode}:${date}` : ''

  useEffect(() => {
    if (!key) return undefined
    let active = true
    timeRequestApi.branchDay(sessionToken, employeeCode, date)
      .then((day) => active && setLoaded({ key, day, error: '' }))
      .catch((loadError) => active && setLoaded({ key, day: null, error: loadError.message }))
    return () => { active = false }
  }, [date, employeeCode, key, sessionToken])

  const day = loaded.key === key ? loaded.day : null
  const usedShift = day?.shift ?? shift
  const choose = (setter) => (event) => {
    setter(event.target.value)
    setTimes(['', '', '', ''])
    setShift('')
    setError('')
  }

  const send = async (event) => {
    event.preventDefault()
    if (busy) return
    if (!employeeCode) return setError('Choose the employee.')
    if (!day) return
    if (!usedShift) return setError('Choose the shift of this day.')
    if (!times.some(Boolean)) return setError('Type the time the employee was in the store.')
    if (!reason.trim()) return setError('Write the reason.')
    setBusy(true)
    setError('')
    try {
      await timeRequestApi.branchSend(sessionToken, { employeeCode, date, shift: usedShift, times, reason: reason.trim() })
      onSent(`Request sent for ${employees.find((employee) => employee.id === employeeCode)?.name ?? employeeCode}. The time changes after the TAFI Admin accepts it.`)
    } catch (sendError) {
      setError(sendError.message)
      setBusy(false)
    }
  }

  return (
    <FormModal title="Request a time adjustment" subtitle="The TAFI Admin will accept or reject it." icon={Clock} onClose={onClose} busy={busy} size="sm">
      <form className="fm-keep-layout space-y-4" onSubmit={send} noValidate>
        <label className="block">
          <span>Employee</span>
          <select value={employeeCode} disabled={busy} onChange={choose(setEmployeeCode)}>
            <option value="">Choose the employee</option>
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span>Date</span>
          <input type="date" value={date} min={daysBefore(today, 30)} max={today} disabled={busy} onChange={choose(setDate)} />
        </label>
        {key && loaded.key !== key && <p className="text-sm text-slate-500" role="status">Loading the scans…</p>}
        {loaded.key === key && loaded.error && <Alert>{loaded.error}</Alert>}
        {day?.waiting && <Alert tone="amber">A request for this employee and day is already waiting for the TAFI Admin.</Alert>}
        {day && !day.waiting && (
          <>
            {day.shift
              ? <p className="text-sm text-slate-600">Shift: <strong className="text-slate-900">{day.shift}</strong>{day.late_minutes > 0 && ` · now ${day.late_minutes} min late`}</p>
              : (
                <label className="block">
                  <span>Shift of this day</span>
                  <select value={shift} disabled={busy} onChange={(event) => { setShift(event.target.value); setTimes(['', '', '', '']); setError('') }}>
                    <option value="">Choose the shift</option>
                    {shiftCodes.map((code) => <option key={code} value={code}>{code}</option>)}
                  </select>
                </label>
              )}
            {usedShift && (
              <fieldset className="m-0 min-w-0 border-0 p-0">
                <legend>Real time in the store</legend>
                <p className="mb-2 text-sm text-slate-500">Type only the times that are wrong or missing.</p>
                <div className="space-y-2">
                  {scanLabels(usedShift).map((label, index) => (
                    <div key={label} className="grid grid-cols-[minmax(0,1fr)_9.5rem] items-center gap-3">
                      <span id={`${id}-${index}`} className="text-sm">
                        <strong className="block text-slate-900">{label}</strong>
                        <span className="text-slate-500">{day.scans[index] ? `Scanned ${scanTime(day.scans[index])}` : 'No scan'}</span>
                      </span>
                      <input type="time" aria-labelledby={`${id}-${index}`} value={times[index]} disabled={busy}
                        onChange={(event) => { const { value } = event.target; setTimes((current) => current.map((time, n) => (n === index ? value : time))); setError('') }} />
                    </div>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="pt-1">
              <label className="block">
                <span>Reason</span>
                <input type="text" value={reason} maxLength={300} disabled={busy} placeholder="Why was the scan missed or late?"
                  onChange={(event) => { setReason(event.target.value); setError('') }} />
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                {REASONS.map((text) => (
                  <button key={text} type="button" disabled={busy} aria-pressed={reason === text} onClick={() => { setReason(text); setError('') }}
                    className={cx('rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition', reason === text ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50')}>
                    {text}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        <Alert>{error}</Alert>
        <div className="flex justify-end gap-2">
          <Button tone="subtle" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" tone="brand" loading={busy} disabled={!day || day.waiting}>Send request</Button>
        </div>
      </form>
    </FormModal>
  )
}

// employees: [{ id: employee code, name }]
export function BranchTimeRequests({ sessionToken, employees, shiftCodes, date }) {
  const confirm = useConfirm()
  const { rows, error, reload } = useTimeRequests(timeRequestApi.branchList, sessionToken)
  const [asking, setAsking] = useState(false)
  const [message, setMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [busyId, setBusyId] = useState('')
  const waiting = (rows ?? []).filter((row) => row.status === 'pending')

  const cancel = async (request) => {
    const accepted = await confirm({
      title: 'Cancel this time request?',
      message: `The request for ${request.employee_name}, ${requestDay(request.attendance_date)}, will not be checked anymore.`,
      confirmLabel: 'Cancel request',
      cancelLabel: 'Keep it',
    })
    if (!accepted) return
    setBusyId(request.request_id)
    setMessage('')
    setActionError('')
    try {
      await timeRequestApi.branchCancel(sessionToken, request.request_id)
    } catch (cancelError) {
      setActionError(cancelError.message)
    }
    await reload()
    setBusyId('')
  }

  return (
    <section className="branch-face-card" aria-labelledby="branch-time-requests">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 id="branch-time-requests" className="text-lg">Time adjustment requests</h3>
          <p className="mt-1 text-sm text-slate-500">For an employee who could not scan on time. The TAFI Admin accepts or rejects it.</p>
        </div>
        <Button tone="brand" icon={Plus} onClick={() => { setMessage(''); setActionError(''); setAsking(true) }} disabled={!employees.length}>Request time adjustment</Button>
      </div>
      {message && <p className="branch-face-message success mt-3" role="status">{message}</p>}
      {(actionError || error) && <p className="branch-face-message error mt-3" role="alert">{actionError || error}</p>}
      {waiting.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-200">
          {waiting.map((row) => (
            <RequestRow key={row.request_id} request={row}>
              <StatusBadge status="pending" />
              <Button tone="subtle" className="px-3 py-1.5 text-xs" loading={busyId === row.request_id} disabled={Boolean(busyId)} onClick={() => cancel(row)}>Cancel request</Button>
            </RequestRow>
          ))}
        </ul>
      )}
      {rows && !waiting.length && <p className="mt-3 pb-3 text-sm text-slate-500">No request is waiting.</p>}
      <Answered rows={(rows ?? []).filter((row) => row.status !== 'pending')} />
      {asking && (
        <TimeRequestForm sessionToken={sessionToken} employees={employees} shiftCodes={shiftCodes} startDate={date}
          onClose={() => setAsking(false)} onSent={(text) => { setAsking(false); setMessage(text); reload() }} />
      )}
    </section>
  )
}

function TafiRequest({ request, sessionToken, onDone }) {
  const confirm = useConfirm()
  const viewOnly = useViewOnly()
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const decide = async (accept) => {
    setBusy(accept ? 'accept' : 'reject')
    setError('')
    try {
      await timeRequestApi.tafiDecide(sessionToken, request.request_id, accept, accept ? '' : note.trim())
      await onDone(`${request.employee_name}, ${requestDay(request.attendance_date)}: ${accept ? 'accepted. The attendance is updated.' : 'rejected. Nothing was changed.'}`)
    } catch (decideError) {
      setError(decideError.message)
      setBusy('')
    }
  }
  const accept = async () => {
    const labels = scanLabels(request.shift)
    const accepted = await confirm({
      title: `Accept the time of ${request.employee_name}?`,
      message: `${requestDay(request.attendance_date)}: ${request.times.map((time, index) => time && `${labels[index]} ${clockTime(time)}`).filter(Boolean).join(', ')}. The day becomes: ${dayAfter(request)}.`,
      confirmLabel: 'Accept',
      cancelLabel: 'Go back',
    })
    if (accepted) decide(true)
  }

  return (
    <RequestRow request={request} showBranch>
      {viewOnly ? <StatusBadge status="pending" /> : rejecting ? (
        <form className="w-full space-y-2 lg:w-64" onSubmit={(event) => { event.preventDefault(); decide(false) }}>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-900">Why is it rejected? (optional)</span>
            <input type="text" value={note} maxLength={300} autoFocus disabled={Boolean(busy)} onChange={(event) => setNote(event.target.value)}
              className="block w-full rounded-xl border-0 bg-white px-3.5 py-2.5 ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-gold-400" />
          </label>
          <div className="flex gap-2">
            <Button type="submit" tone="danger" loading={busy === 'reject'}>Reject</Button>
            <Button tone="subtle" disabled={Boolean(busy)} onClick={() => setRejecting(false)}>Go back</Button>
          </div>
        </form>
      ) : (
        <>
          <Button tone="subtle" icon={X} disabled={Boolean(busy)} onClick={() => { setError(''); setRejecting(true) }}>Reject</Button>
          <Button tone="brand" icon={Check} loading={busy === 'accept'} disabled={Boolean(busy || request.problem)} onClick={accept}>Accept</Button>
        </>
      )}
      {error && <p className="w-full text-sm text-rose-700 lg:max-w-64" role="alert">{error}</p>}
    </RequestRow>
  )
}

// onChanged: an answer changed the attendance.
export function TafiTimeRequests({ sessionToken, onChanged }) {
  const { rows, error, reload } = useTimeRequests(timeRequestApi.tafiList, sessionToken)
  const [message, setMessage] = useState('')
  const waiting = (rows ?? []).filter((row) => row.status === 'pending')
  const done = async (text) => {
    setMessage(text)
    onChanged?.()
    await reload()
  }

  return (
    <section data-part="tafi-faces#time-requests" className="branch-face-card" aria-labelledby="tafi-time-requests">
      <h3 id="tafi-time-requests" className="flex items-center gap-2 text-lg">
        Time adjustment requests
        {waiting.length > 0 && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-sm font-bold text-amber-900">{waiting.length} waiting</span>}
      </h3>
      <p className="mt-1 text-sm text-slate-500">From all branches, for employees who could not scan on time. Accepting changes the time and counts the late minutes again.</p>
      {message && <p className="branch-face-message success mt-3" role="status">{message}</p>}
      {error && <p className="branch-face-message error mt-3" role="alert">{error}</p>}
      {waiting.length > 0 && <ul className="mt-3 divide-y divide-slate-200">{waiting.map((row) => <TafiRequest key={row.request_id} request={row} sessionToken={sessionToken} onDone={done} />)}</ul>}
      {rows && !waiting.length && <p className="mt-3 pb-3 text-sm text-slate-500">No request is waiting.</p>}
      <Answered rows={(rows ?? []).filter((row) => row.status !== 'pending')} showBranch />
    </section>
  )
}
