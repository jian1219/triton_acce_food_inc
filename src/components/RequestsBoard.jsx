import { useShownTab } from '../lib/hiddenSections'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Check, CircleDollarSign, Download, FileText, Inbox, RefreshCw, Search, X,
} from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, Select, cx, inputClass } from './ui'
import {
  LEAVE_STEPS, cashAdvanceStepsFor, isHeadOfficeRequest, isOwnApproverRequest, cashAdvanceStatus, dayCount, formatDate, leaveStatus, leaveTypeLabel,
  peso, SIGNATURE_STEP, signRequest, workflowApi,
} from '../lib/workflowApi'
import { downloadCashAdvanceForm, downloadLeaveForm } from '../lib/requestForms'
import SignatureField from './SignaturePad'
import { LIVE, useLiveRefresh } from '../lib/liveUpdates'

const ROLE_NAMES = {
  branch_admin: 'Branch Admin', store_manager: 'Store Manager', tafi_admin: 'TAFI Admin', owner: 'Owner', super_admin: 'Super Admin',
}

const NO_MANAGERS = { ids: new Set(), me: null }

// Nobody approves their own request: a Store Manager's own request is approved by the Owner
// at the Store Manager step. `managers` = employee ids of Store Managers, and the caller's own.
function stepFor(role, request, step, managers) {
  if (!step) return null
  if (step.role === 'store_manager') {
    if (role === 'store_manager') return request.employee_id === managers.me ? null : step
    if (role === 'owner') return managers.ids.has(request.employee_id) ? step : null
    return null
  }
  return step.role === role ? step : null
}

// What this role can do with a request right now.
function leaveActionFor(role, request, managers = NO_MANAGERS) {
  if (request.status !== 'pending') return null
  return stepFor(role, request, LEAVE_STEPS.find((s) => s.stage === request.approval_stage), managers)
}

function cashAdvanceActionFor(role, request, managers = NO_MANAGERS) {
  return stepFor(role, request, cashAdvanceStepsFor(request).find((s) => s.status === request.status), managers)
}

// The TAFI Admin can approve or deny any branch's cash advance in one step, whatever it waits
// for (e.g. the Branch Admin or Store Manager is absent). Not counted as a to-do.
const TAFI_OVERRIDE_STEP = { action: 'approve', actionLabel: 'Approve now' }
function tafiOverrideFor(role, kind, request) {
  return role === 'tafi_admin' && kind !== 'leave' && ['pending', 'prepared'].includes(request.status) ? TAFI_OVERRIDE_STEP : null
}

// Waiting at the Store Manager step, but it is a Store Manager's own request.
function waitsForOwnerAsManager(kind, request, managers) {
  if (!managers.ids.has(request.employee_id)) return false
  if (kind !== 'leave' && isOwnApproverRequest(request)) return false
  return kind === 'leave'
    ? request.status === 'pending' && request.approval_stage === 'certified'
    : request.status === 'prepared'
}

function Timeline({ steps }) {
  return (
    <ol className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {steps.map((step) => (
        <li
          key={step.label}
          className={cx(
            'rounded-xl px-3 py-2 text-xs ring-1',
            step.state === 'done' && 'bg-emerald-50 text-emerald-900 ring-emerald-200',
            step.state === 'current' && 'bg-amber-50 text-amber-900 ring-amber-200',
            step.state === 'denied' && 'bg-rose-50 text-rose-900 ring-rose-200',
            step.state === 'todo' && 'bg-slate-50 text-slate-500 ring-slate-200',
          )}
        >
          <p className="font-semibold">{step.label}</p>
          <p className="truncate">{step.name || (step.state === 'current' ? 'Waiting…' : step.state === 'denied' ? 'Denied here' : '—')}</p>
          {step.at && <p className="text-[11px] opacity-75">{formatDate(step.at, { dateStyle: 'medium', timeStyle: 'short' })}</p>}
        </li>
      ))}
    </ol>
  )
}

function leaveTimeline(request) {
  const order = ['filed', 'prepared', 'certified', 'manager_approved', 'decided']
  const reached = order.indexOf(request.approval_stage)
  const stateOf = (index) => {
    if (request.approval_stage === 'legacy') return 'done'
    if (request.status === 'rejected' && request.rejected_stage === order[index]) return 'denied'
    if (index < reached || request.status === 'approved') return 'done'
    if (index === reached && request.status === 'pending') return 'current'
    return 'todo'
  }
  return [
    { label: 'Prepared · Branch Admin', name: request.prepared_by_name, at: request.prepared_at, state: stateOf(0) },
    { label: 'Certified · TAFI Admin', name: request.certified_by_name, at: request.certified_at, state: stateOf(1) },
    { label: 'Approved · Store Manager', name: request.manager_approved_by_name, at: request.manager_approved_at, state: stateOf(2) },
    {
      label: request.status === 'rejected' && request.rejected_stage === 'manager_approved' ? 'Denied · Owner' : 'Accepted · Owner',
      name: request.decided_by_name, at: request.decided_at, state: stateOf(3),
    },
  ]
}

function cashAdvanceTimeline(request) {
  if (isHeadOfficeRequest(request)) {
    return [{
      label: request.status === 'rejected' ? 'Denied · TAFI Admin' : 'Approved · TAFI Admin',
      name: request.status === 'rejected' ? request.rejected_by_name : request.approved_by_name,
      at: request.status === 'rejected' ? request.rejected_at : request.approved_at,
      state: request.status === 'approved' ? 'done' : request.status === 'rejected' ? 'denied'
        : ['pending', 'prepared'].includes(request.status) ? 'current' : 'todo',
    }]
  }
  if (isOwnApproverRequest(request)) {
    const approver = request.requester_role === 'store_manager' ? 'Branch Admin' : 'Store Manager'
    return [{
      label: request.status === 'rejected' ? `Denied · ${approver}` : `Approved · ${approver}`,
      name: request.status === 'rejected' ? request.rejected_by_name : request.approved_by_name,
      at: request.status === 'rejected' ? request.rejected_at : request.approved_at,
      state: request.status === 'approved' ? 'done' : request.status === 'rejected' ? 'denied'
        : ['pending', 'prepared'].includes(request.status) ? 'current' : 'todo',
    }]
  }
  const prepared = Boolean(request.prepared_at)
  return [
    {
      label: 'Prepared · Branch Admin', name: request.prepared_by_name, at: request.prepared_at,
      state: prepared ? 'done' : request.status === 'pending' ? 'current' : request.rejected_stage === 'pending' ? 'denied' : 'todo',
    },
    {
      label: 'Approved · Store Manager', name: request.approved_by_name, at: request.approved_at,
      state: request.status === 'approved' ? 'done' : request.status === 'prepared' ? 'current'
        : request.rejected_stage === 'prepared' ? 'denied' : 'todo',
    },
  ]
}

function ActionModal({ pending, onClose, onDone }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [signature, setSignature] = useState({ image: '', save: false })
  if (!pending) return null
  const { kind, request, action, label } = pending
  const isDeny = action === 'reject'
  const signatureStep = isDeny ? null : SIGNATURE_STEP[kind]?.[action]

  const submit = async () => {
    if (isDeny && !note.trim()) return setError('Write the reason for denying.')
    if (signatureStep && !signature.image) return setError('Sign in the box first. Your signature is printed on the form.')
    setBusy(true)
    setError('')
    try {
      if (kind === 'cash_advance') await workflowApi.cashAdvanceAction(request.id, action, note.trim() || null)
      else await workflowApi.leaveAction(request.id, action, note.trim() || null)
      onDone(await signRequest(kind, request.id, signatureStep, signature))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      title={`${label}: ${request.employee_name}`}
      description={kind === 'cash_advance'
        ? `${request.ca_no} · ${peso(request.amount)}`
        : `${leaveTypeLabel(request.leave_type)} · ${formatDate(request.start_date)} to ${formatDate(request.end_date)}`}
      footer={(
        <>
          <Button tone="subtle" onClick={onClose} disabled={busy}>Back</Button>
          <Button tone={isDeny ? 'danger' : 'primary'} loading={busy} onClick={submit}>{label}</Button>
        </>
      )}
    >
      <div className="space-y-4">
        {kind === 'cash_advance' && action === 'approve' && (
          <p className="text-sm text-slate-600">
            Approving releases the cash advance today and adds {peso(request.amount)} to the employee’s cash advance balance for payroll deduction.
          </p>
        )}
        {kind === 'leave' && action === 'accept' && (
          <p className="text-sm text-slate-600">
            Accepting records {dayCount(request.start_date, request.end_date)} day(s) of {leaveTypeLabel(request.leave_type).toLowerCase()} in the employee’s attendance.
          </p>
        )}
        {signatureStep && <SignatureField onChange={setSignature} />}
        <Field label={isDeny ? 'Reason for denying' : 'Note (optional)'} htmlFor="request-note">
          <textarea
            id="request-note"
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className={inputClass}
            maxLength={500}
          />
        </Field>
        <Alert>{error}</Alert>
      </div>
    </Modal>
  )
}

function RequestCard({ kind, request, role, showBranch, onAction, managers }) {
  const isLeave = kind === 'leave'
  const status = isLeave ? leaveStatus(request) : cashAdvanceStatus(request)
  const myStep = isLeave ? leaveActionFor(role, request, managers) : cashAdvanceActionFor(role, request, managers)
  const override = myStep ? null : tafiOverrideFor(role, kind, request)
  const step = myStep ?? override
  const ownerActsAsManager = waitsForOwnerAsManager(kind, request, managers)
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
    <Card className={cx('p-4 sm:p-5', myStep && 'ring-2 ring-amber-300')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-base font-semibold text-slate-900">{request.employee_name}</p>
            <Badge tone={status.tone}>{status.label}</Badge>
            {isLeave && request.approval_stage === 'legacy' && <Badge>Before approval flow</Badge>}
            {ownerActsAsManager && <Badge tone="violet">Store Manager's own request · Owner approves</Badge>}
            {!isLeave && request.requester_role === 'store_manager' && <Badge tone="violet">Store Manager's own request · Branch Admin approves</Badge>}
            {!isLeave && request.requester_role === 'branch_admin' && <Badge tone="violet">Branch Admin's own request · Store Manager approves</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {request.employee_code} · {request.employee_position}{showBranch && ` · ${request.branch_name}`}
          </p>
        </div>
        <div className="text-right">
          {isLeave ? (
            <>
              <p className="text-sm font-semibold text-slate-900">{leaveTypeLabel(request.leave_type)}</p>
              <p className="text-xs text-slate-500">
                {formatDate(request.start_date)} – {formatDate(request.end_date)} · {dayCount(request.start_date, request.end_date)} day(s)
              </p>
            </>
          ) : (
            <>
              <p className="text-lg font-semibold text-slate-900">{peso(request.amount)}</p>
              <p className="text-xs text-slate-500">{request.ca_no} · filed {formatDate(request.advance_date)}</p>
            </>
          )}
        </div>
      </div>

      <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
        <span className="font-medium text-slate-500">{isLeave ? 'Reason: ' : 'Purpose: '}</span>
        {isLeave ? request.reason : request.purpose}
      </p>
      {isLeave && (
        <p className="mt-1 text-xs text-slate-500">
          Filed by {request.filed_by_name} ({request.filed_by_role}) on {formatDate(request.created_at, { dateStyle: 'medium', timeStyle: 'short' })}
          {Number(request.credit_days) > 0 && ` · uses ${Number(request.credit_days)} leave credit(s)`}
        </p>
      )}
      {!isLeave && request.status === 'approved' && (
        <p className="mt-1 text-xs text-slate-500">
          Released {formatDate(request.release_date)} · paid {peso(request.loan_paid)} · balance <span className="font-semibold text-slate-700">{peso(request.loan_balance)}</span>
        </p>
      )}
      {request.status === 'rejected' && request.rejection_reason && (
        <p className="mt-2 text-sm text-rose-700">Denied: {request.rejection_reason}</p>
      )}

      {!(isLeave && request.approval_stage === 'legacy') && (
        <Timeline steps={isLeave ? leaveTimeline(request) : cashAdvanceTimeline(request)} />
      )}

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {error && <p className="mr-auto text-xs text-rose-600">{error}</p>}
        <Button tone="ghost" icon={Download} loading={downloading} onClick={download} className="text-xs">
          {isLeave ? 'Leave form (PDF)' : 'CA form (PDF)'}
        </Button>
        {override && <p className="mr-auto text-xs text-slate-500">TAFI Admin can approve now if the {cashAdvanceStatus(request).label.replace('Waiting for ', '')} is not available.</p>}
        {step && (
          <>
            <Button tone="subtle" icon={X} className="text-xs" onClick={() => onAction({ kind, request, action: 'reject', label: 'Deny' })}>
              Deny
            </Button>
            <Button icon={Check} className="text-xs" onClick={() => onAction({ kind, request, action: step.action, label: step.actionLabel })}>
              {step.actionLabel}
            </Button>
          </>
        )}
      </div>
    </Card>
  )
}

/*
  Cash advance and leave requests for one role.
  - role: branch_admin | store_manager | tafi_admin | owner
  - kinds: which request types to show (Owner only decides leave, but can see both)
*/
export default function RequestsBoard({ role, kinds = ['cash_advance', 'leave'], intro }) {
  const showBranch = ['tafi_admin', 'owner', 'super_admin'].includes(role)
  const wantCashAdvance = kinds.includes('cash_advance')
  const wantLeave = kinds.includes('leave')
  const [kind, setKind] = useShownTab('requests', useState('action'))
  const [statusFilter, setStatusFilter] = useState('all')
  const [branchId, setBranchId] = useState('')
  const [search, setSearch] = useState('')
  const [branches, setBranches] = useState([])
  const [data, setData] = useState({ cashAdvances: [], leaves: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(null)
  const [signWarning, setSignWarning] = useState('')
  const [managers, setManagers] = useState(NO_MANAGERS)

  // quiet: a live update, so keep showing the current list while it reloads.
  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true)
    setError('')
    try {
      const filter = { branchId: branchId || null }
      const [cashAdvances, leaves] = await Promise.all([
        wantCashAdvance ? workflowApi.listCashAdvances(filter) : [],
        wantLeave ? workflowApi.listLeaves(filter) : [],
      ])
      setData({ cashAdvances: cashAdvances ?? [], leaves: leaves ?? [] })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [branchId, wantCashAdvance, wantLeave])

  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh([LIVE.cashAdvances, LIVE.leaves], () => load({ quiet: true }))

  useEffect(() => {
    let active = true
    workflowApi.storeManagerEmployees()
      .then((rows) => {
        if (!active) return
        setManagers({
          ids: new Set((rows ?? []).map((row) => row.employee_id)),
          me: (rows ?? []).find((row) => row.is_me)?.employee_id ?? null,
        })
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!showBranch) return
    workflowApi.branchOverview().then((rows) => setBranches(rows ?? [])).catch(() => setBranches([]))
  }, [showBranch])

  const items = useMemo(() => {
    const term = search.trim().toLowerCase()
    const all = [
      ...data.cashAdvances.map((request) => ({ kind: 'cash_advance', request, at: request.submitted_at })),
      ...data.leaves.map((request) => ({ kind: 'leave', request, at: request.created_at })),
    ]
    return all
      .filter(({ kind: itemKind, request }) => {
        const actionable = itemKind === 'leave' ? leaveActionFor(role, request, managers) : cashAdvanceActionFor(role, request, managers)
        if (kind === 'action' && !actionable) return false
        if (kind !== 'action' && kind !== 'all' && itemKind !== kind) return false
        if (statusFilter !== 'all') {
          const value = request.status === 'prepared' ? 'pending' : request.status
          if (value !== statusFilter) return false
        }
        if (term && !`${request.employee_name} ${request.employee_code} ${request.ca_no ?? ''}`.toLowerCase().includes(term)) return false
        return true
      })
      .sort((a, b) => new Date(b.at) - new Date(a.at))
  }, [data, kind, statusFilter, search, role, managers])

  const actionCount = useMemo(() => (
    data.cashAdvances.filter((r) => cashAdvanceActionFor(role, r, managers)).length
    + data.leaves.filter((r) => leaveActionFor(role, r, managers)).length
  ), [data, role, managers])

  const tabs = [
    { id: 'action', label: 'Needs my action', count: actionCount },
    ...(wantCashAdvance ? [{ id: 'cash_advance', label: 'Cash advance', count: data.cashAdvances.length }] : []),
    ...(wantLeave ? [{ id: 'leave', label: 'Leave', count: data.leaves.length }] : []),
    { id: 'all', label: 'All history' },
  ]

  return (
    <div className="space-y-5">
      {signWarning && <Alert tone="amber">{signWarning}</Alert>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-slate-500">
            {intro ?? `Requests that need the ${ROLE_NAMES[role]}, and the history of every request.`}
          </p>
        </div>
        <Button tone="subtle" icon={RefreshCw} onClick={load} loading={loading} className="text-xs">Refresh</Button>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map((tab) => (
          <button
            data-part={`requests#${tab.id}`}
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={kind === tab.id}
            onClick={() => setKind(tab.id)}
            className={cx(
              'inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium ring-1 transition',
              kind === tab.id ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
            )}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span className={cx(
                'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                tab.id === 'action' && tab.count > 0 ? 'bg-amber-400 text-slate-950' : kind === tab.id ? 'bg-white/15' : 'bg-slate-100',
              )}>
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search employee or CA number"
            className={cx(inputClass, 'pl-9')}
            aria-label="Search requests"
          />
        </div>
        <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Status">
          <option value="all">All statuses</option>
          <option value="pending">Waiting</option>
          <option value="approved">Approved / accepted</option>
          <option value="rejected">Denied</option>
          <option value="cancelled">Cancelled</option>
        </Select>
        {showBranch && (
          <Select value={branchId} onChange={(event) => setBranchId(event.target.value)} aria-label="Branch">
            <option value="">All branches</option>
            {branches.map((branch) => <option key={branch.branch_id} value={branch.branch_id}>{branch.branch_name}</option>)}
          </Select>
        )}
      </div>

      <Alert>{error}</Alert>

      {loading && !items.length ? (
        <p className="py-10 text-center text-sm text-slate-500">Loading requests…</p>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState icon={kind === 'action' ? Inbox : kind === 'cash_advance' ? CircleDollarSign : FileText} title={kind === 'action' ? 'Nothing waiting for you' : 'No requests found'}>
            {kind === 'action' ? 'New requests that need your step will appear here.' : 'Try another filter.'}
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map(({ kind: itemKind, request }) => (
            <RequestCard
              key={`${itemKind}-${request.id}`}
              kind={itemKind}
              request={request}
              role={role}
              showBranch={showBranch}
              onAction={setPending}
              managers={managers}
            />
          ))}
        </div>
      )}

      <ActionModal
        key={pending ? `${pending.kind}-${pending.request.id}-${pending.action}` : 'none'}
        pending={pending}
        onClose={() => setPending(null)}
        onDone={(warning) => { setPending(null); setSignWarning(warning || ''); load() }}
      />
    </div>
  )
}
