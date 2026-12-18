import { useState } from 'react'
import { Check, CircleDollarSign, Download, FileText, Inbox, X } from 'lucide-react'
import { Alert, Badge, Button, cx, inputClass } from '../../components/ui'
import { SIGNATURE_STEP, cashAdvanceStatus, dayCount, formatDate, leaveStatus, leaveTypeLabel, peso, signRequest, workflowApi } from '../../lib/workflowApi'
import SignatureField from '../../components/SignaturePad'
import { downloadCashAdvanceForm, downloadLeaveForm } from '../../lib/requestForms'
import { Panel } from '../Employee_Account/employeeUi'
import { isStoreManagerOwnCash, needsBranchAdmin } from './branchAppData'

// What the signed-in role does on the phone. Branch Admin prepares (and approves the Store
// Manager's own cash advance in one step); TAFI Admin certifies leave.
export const BRANCH_ADMIN_STEP = {
  needsMe: needsBranchAdmin,
  action: (item) => (isStoreManagerOwnCash(item) ? 'approve' : 'prepare'),
  label: (item) => (isStoreManagerOwnCash(item) ? 'Approve' : 'Prepare'),
  todoLabel: 'To do',
  done: (isLeave, item) => (isLeave ? 'Leave prepared. It now goes to TAFI Admin.'
    : item && isStoreManagerOwnCash(item) ? 'Store Manager cash advance approved. It is added to their balance for payroll deduction.'
      : 'Cash advance prepared. It now goes to the Store Manager.'),
}

// A step's action and label can depend on the request (TAFI Admin certifies leave but approves HO cash advances).
const stepAction = (step, item) => (typeof step.action === 'function' ? step.action(item) : step.action)
const stepLabel = (step, item) => (typeof step.label === 'function' ? step.label(item) : step.label)

// Bottom sheet to confirm Prepare or Deny (a reason is required to deny).
function ActionSheet({ pending, step, onClose, onDone }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [signature, setSignature] = useState({ image: '', save: false })
  if (!pending) return null
  const { item, action } = pending
  const deny = action === 'reject'
  const isLeave = item.kind === 'leave'
  const signatureStep = deny ? null : SIGNATURE_STEP[item.kind]?.[action]

  const submit = async () => {
    if (deny && !note.trim()) return setError('Write the reason for denying.')
    if (signatureStep && !signature.image) return setError('Sign in the box first. Your signature is printed on the form.')
    setBusy(true)
    setError('')
    try {
      if (isLeave) await workflowApi.leaveAction(item.request.id, action, note.trim() || null)
      else await workflowApi.cashAdvanceAction(item.request.id, action, note.trim() || null)
      const warning = await signRequest(item.kind, item.request.id, signatureStep, signature)
      onDone(deny ? 'Request denied.' : `${step.done(isLeave, item)}${warning ? ` ${warning}` : ' Signed.'}`)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 pb-[var(--bottom-clear)] shadow-2xl">
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-slate-200" />
        <p className="text-lg font-semibold text-slate-900">{deny ? 'Deny request' : `${stepLabel(step, item)} request`}</p>
        <p className="text-sm text-slate-500">
          {item.request.employee_name} · {isLeave ? leaveTypeLabel(item.request.leave_type) : peso(item.request.amount)}
        </p>
        {signatureStep && <div className="mt-4"><SignatureField onChange={setSignature} /></div>}
        <label className="mt-4 block">
          <span className="text-xs font-medium text-slate-600">{deny ? 'Reason (required)' : 'Note (optional)'}</span>
          <textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} className={cx(inputClass, 'mt-1')}
            placeholder={deny ? 'Why is it denied?' : 'Anything the next approver should know'} />
        </label>
        <div className="mt-3"><Alert>{error}</Alert></div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Button tone="subtle" onClick={onClose} className="py-3">Cancel</Button>
          <Button tone={deny ? 'danger' : 'primary'} icon={deny ? X : Check} loading={busy} onClick={submit} className="py-3">
            {deny ? 'Deny' : stepLabel(step, item)}
          </Button>
        </div>
      </div>
    </div>
  )
}

function RequestCard({ item, step, onAction }) {
  const { kind, request } = item
  const isLeave = kind === 'leave'
  const status = isLeave ? leaveStatus(request) : cashAdvanceStatus(request)
  const mine = step.needsMe(item)
  const actionable = mine || Boolean(step.canAct?.(item))
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')

  const download = async () => {
    setDownloading(true)
    setError('')
    try {
      if (isLeave) await downloadLeaveForm(await workflowApi.getLeaveForm(request.id))
      else await downloadCashAdvanceForm(await workflowApi.getCashAdvanceForm(request.id))
    } catch (err) {
      setError(err.message)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <article className={cx('rounded-3xl bg-white p-4 shadow-sm ring-1', mine ? 'ring-2 ring-gold-300' : 'ring-slate-200/70')}>
      <div className="flex items-start gap-3">
        <span className={cx('grid size-11 shrink-0 place-items-center rounded-2xl', isLeave ? 'bg-violet-50 text-violet-600' : 'bg-gold-50 text-gold-600')}>
          {isLeave ? <FileText className="size-5" /> : <CircleDollarSign className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900">{request.employee_name}</p>
          <p className="text-xs text-slate-500">{isLeave ? 'Leave' : `Cash advance · ${request.ca_no}`}{request.branch_name ? ` · ${request.branch_name}` : ''}</p>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>

      <div className="mt-3 rounded-2xl bg-slate-50 px-3 py-2.5">
        {isLeave ? (
          <p className="text-sm font-semibold text-slate-900">
            {leaveTypeLabel(request.leave_type)}
            <span className="block text-xs font-normal text-slate-500">
              {formatDate(request.start_date)}{request.end_date !== request.start_date && ` – ${formatDate(request.end_date)}`} · {dayCount(request.start_date, request.end_date)} day(s)
            </span>
          </p>
        ) : (
          <p className="text-xl font-semibold tabular-nums text-slate-900">{peso(request.amount)}</p>
        )}
        <p className="mt-1 line-clamp-3 text-sm text-slate-600">{isLeave ? request.reason : request.purpose}</p>
      </div>
      {request.status === 'rejected' && request.rejection_reason && <p className="mt-2 text-sm text-rose-700">Denied: {request.rejection_reason}</p>}
      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}

      <div className="mt-3 flex items-center gap-2">
        <button type="button" onClick={download} disabled={downloading}
          className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50">
          <Download className="size-4" /> {downloading ? 'Preparing…' : 'PDF'}
        </button>
        <span className="ml-auto text-[11px] text-slate-400">{formatDate(item.at)}</span>
      </div>
      {actionable && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button tone="subtle" icon={X} className="py-3" onClick={() => onAction({ item, action: 'reject' })}>Deny</Button>
          <Button icon={Check} className="py-3" onClick={() => onAction({ item, action: stepAction(step, item) })}>{stepLabel(step, item)}</Button>
        </div>
      )}
    </article>
  )
}

export default function BranchAppRequests({ requests, onChanged, step = BRANCH_ADMIN_STEP }) {
  const [view, setView] = useState('todo')
  const [pending, setPending] = useState(null)
  const [notice, setNotice] = useState('')
  const todo = (requests.data ?? []).filter(step.needsMe)
  const shown = view === 'todo' ? todo : (requests.data ?? [])

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white p-1 shadow-sm ring-1 ring-slate-200/70">
        {[['todo', `${step.todoLabel}${todo.length ? ` (${todo.length})` : ''}`], ['all', 'All requests']].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setView(id)}
            className={cx('rounded-xl py-2.5 text-sm font-semibold transition', view === id ? 'bg-brand-700 text-white' : 'text-slate-500')}>
            {label}
          </button>
        ))}
      </div>
      <Alert tone="green">{notice}</Alert>
      {requests.loading ? <p className="text-center text-sm text-slate-500">Loading requests…</p>
        : requests.error ? <Alert>{requests.error}</Alert>
          : shown.length === 0 ? (
            <Panel>
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <span className="grid size-14 place-items-center rounded-3xl bg-emerald-50 text-emerald-600"><Inbox className="size-7" /></span>
                <p className="font-semibold text-slate-900">{view === 'todo' ? 'All caught up' : 'No requests yet'}</p>
                <p className="text-sm text-slate-500">{view === 'todo' ? 'Nothing is waiting for you.' : 'Employee requests will show here.'}</p>
              </div>
            </Panel>
          ) : shown.map((item) => <RequestCard key={`${item.kind}-${item.request.id}`} item={item} step={step} onAction={setPending} />)}
      <ActionSheet
        key={pending ? `${pending.item.request.id}-${pending.action}` : 'none'}
        pending={pending}
        step={step}
        onClose={() => setPending(null)}
        onDone={(message) => { setPending(null); setNotice(message); onChanged() }}
      />
    </div>
  )
}
