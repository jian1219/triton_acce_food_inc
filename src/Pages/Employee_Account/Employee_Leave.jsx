import { useState } from 'react'
import { Download, Plus, X } from 'lucide-react'
import { Alert, Badge, Button, Field, Input, Select, inputClass } from '../../components/ui'
import { downloadLeaveForm } from '../../lib/requestForms'
import { LEAVE_TYPES, dayCount, employeeApi, formatDate, leaveStatus, leaveTypeLabel, signRequest, workflowApi } from '../../lib/workflowApi'
import SignatureField from '../../components/SignaturePad'
import { LIVE } from '../../lib/liveUpdates'
import { Panel, useLoad } from './employeeUi'

const todayKey = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function LeaveForm({ isRegular, available, onDone, onCancel }) {
  const [leaveType, setLeaveType] = useState(isRegular && available > 0 ? 'vl_with_pay' : 'vl_without_pay')
  const [startDate, setStartDate] = useState(todayKey)
  const [endDate, setEndDate] = useState(todayKey)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [signature, setSignature] = useState({ image: '', save: false })
  const days = endDate >= startDate ? dayCount(startDate, endDate) : 0

  const submit = async (event) => {
    event.preventDefault()
    if (!days) return setError('The end date must be on or after the start date.')
    if (!reason.trim()) return setError('Write the reason for your leave.')
    if (!signature.image) return setError('Sign in the box. Your signature is printed on the Leave Application Form.')
    setBusy(true)
    setError('')
    try {
      const id = await employeeApi.fileLeave({ leaveType, startDate, endDate, reason: reason.trim() })
      const warning = await signRequest('leave', id, 'applicant', signature)
      if (warning) return setError(`Your leave request was sent. ${warning}`)
      onDone()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="File a leave" action={<button type="button" onClick={onCancel} aria-label="Close" className="rounded-full p-1 text-slate-400"><X className="size-5" /></button>}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Type of leave" htmlFor="leave-type">
          <Select id="leave-type" value={leaveType} onChange={(event) => setLeaveType(event.target.value)}>
            {LEAVE_TYPES.filter((type) => type.value !== 'vl_with_pay' || isRegular).map((type) => (
              <option key={type.value} value={type.value}>{type.label}</option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From" htmlFor="leave-start">
            <Input id="leave-start" type="date" value={startDate} onChange={(event) => { setStartDate(event.target.value); if (event.target.value > endDate) setEndDate(event.target.value) }} />
          </Field>
          <Field label="To" htmlFor="leave-end">
            <Input id="leave-end" type="date" value={endDate} min={startDate} onChange={(event) => setEndDate(event.target.value)} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">
          {days} day{days === 1 ? '' : 's'}
          {leaveType === 'vl_with_pay' && ` · uses ${days} of your ${available} available leave credit${available === 1 ? '' : 's'}`}
        </p>
        <Field label="Reason" htmlFor="leave-reason">
          <textarea id="leave-reason" rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className={inputClass} />
        </Field>
        <SignatureField onChange={setSignature} label="Your signature (applicant)" />
        <p className="rounded-2xl bg-slate-50 p-3 text-xs text-slate-600">
          Your leave is prepared by the Branch Admin, certified by the TAFI Admin, approved by the Store Manager and then accepted or denied by the Owner.
        </p>
        <Alert>{error}</Alert>
        <Button type="submit" loading={busy} className="w-full">Send leave request</Button>
      </form>
    </Panel>
  )
}

export default function EmployeeLeave({ profile }) {
  const [showForm, setShowForm] = useState(false)
  const summary = useLoad(() => employeeApi.leaveSummary(), [], { live: [LIVE.leaves] })
  const requests = useLoad(async () => (await workflowApi.listLeaves() ?? []).filter((row) => row.employee_id === profile.id), [profile.id], { live: [LIVE.leaves] })
  const [busyId, setBusyId] = useState('')
  const [actionError, setActionError] = useState('')
  const isRegular = profile.employment_classification === 'Regular'
  const credits = summary.data ?? {}
  const available = Number(credits.available_balance ?? 0)

  const run = async (id, task) => {
    setBusyId(id)
    setActionError('')
    try {
      await task()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-3xl bg-gradient-to-br from-gold-400 to-gold-500 p-4 text-brand-950 shadow-sm">
        <p className="text-xs font-medium opacity-80">Leave credits available</p>
        <p className="mt-1 text-3xl font-semibold tracking-tight">{summary.loading ? '…' : `${available} day${available === 1 ? '' : 's'}`}</p>
        {isRegular ? (
          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
            {[
              ['Earned', Number(credits.earned_credits ?? 0) + Number(credits.manual_credits ?? 0)],
              ['Used', Number(credits.used_credits ?? 0)],
              ['Pending', Number(credits.pending_credits ?? 0)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl bg-white/40 py-2">
                <p className="text-base font-semibold">{value}</p>
                <p className="opacity-80">{label}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-xs opacity-80">Leave credits start when you become a Regular employee. You can still file other leave types.</p>
        )}
      </section>

      {showForm ? (
        <LeaveForm isRegular={isRegular} available={available} onCancel={() => setShowForm(false)} onDone={() => { setShowForm(false); requests.reload(); summary.reload() }} />
      ) : (
        <Button icon={Plus} className="w-full" onClick={() => setShowForm(true)}>File a leave</Button>
      )}

      <Alert>{actionError || requests.error}</Alert>

      <Panel title="My leave requests">
        {requests.loading ? <p className="text-sm text-slate-500">Loading…</p>
          : !requests.data?.length ? <p className="text-sm text-slate-500">No leave requests yet.</p>
            : (
              <ul className="space-y-3">
                {requests.data.map((request) => {
                  const status = leaveStatus(request)
                  const steps = [
                    ['Prepared', request.prepared_by_name, request.prepared_at],
                    ['Certified', request.certified_by_name, request.certified_at],
                    ['Approved', request.manager_approved_by_name, request.manager_approved_at],
                    [request.status === 'rejected' && request.rejected_stage === 'manager_approved' ? 'Denied' : 'Accepted', request.decided_by_name, request.decided_at],
                  ]
                  return (
                    <li key={request.id} className="rounded-2xl bg-slate-50 p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{leaveTypeLabel(request.leave_type)}</p>
                          <p className="text-xs text-slate-500">
                            {formatDate(request.start_date)} – {formatDate(request.end_date)} · {dayCount(request.start_date, request.end_date)} day(s)
                          </p>
                        </div>
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </div>
                      <p className="mt-2 text-sm text-slate-600">{request.reason}</p>
                      {request.approval_stage !== 'legacy' && (
                        <ol className="mt-2 grid grid-cols-4 gap-1 text-center text-[10px]">
                          {steps.map(([label, name, at]) => (
                            <li key={label} className={`rounded-lg px-1 py-1.5 ${name ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-slate-400 ring-1 ring-slate-200'}`}>
                              <p className="font-semibold">{label}</p>
                              <p className="truncate">{name ? formatDate(at) : '—'}</p>
                            </li>
                          ))}
                        </ol>
                      )}
                      {request.status === 'rejected' && <p className="mt-2 text-xs text-rose-600">Denied: {request.rejection_reason}</p>}
                      <div className="mt-3 flex gap-2">
                        <Button tone="subtle" icon={Download} className="flex-1 px-3 py-2 text-xs" loading={busyId === `pdf-${request.id}`}
                          onClick={() => run(`pdf-${request.id}`, async () => downloadLeaveForm(await workflowApi.getLeaveForm(request.id)))}>
                          Leave form
                        </Button>
                        {request.status === 'pending' && request.filed_by_role === 'Employee' && (
                          <Button tone="ghost" className="px-3 py-2 text-xs text-rose-600" loading={busyId === request.id}
                            onClick={() => run(request.id, async () => {
                              if (!window.confirm('Cancel this leave request?')) return
                              await workflowApi.leaveAction(request.id, 'cancel')
                              requests.reload()
                              summary.reload()
                            })}>
                            Cancel
                          </Button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
      </Panel>
    </div>
  )
}
