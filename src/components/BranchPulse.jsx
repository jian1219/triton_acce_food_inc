import { useEffect, useState } from 'react'
import { AlertTriangle, CircleDollarSign, ClipboardCheck, RefreshCw, Users } from 'lucide-react'
import { Alert, Badge, Button, Card, cx } from './ui'
import { peso, workflowApi } from '../lib/workflowApi'
import { LIVE, useLiveRefresh } from '../lib/liveUpdates'

// Waiting counts that belong to a role.
export function waitingFor(role, row) {
  switch (role) {
    case 'branch_admin': return row.ca_waiting_branch_admin + row.leave_waiting_branch_admin
    case 'store_manager': return row.ca_waiting_store_manager + row.leave_waiting_store_manager
    case 'tafi_admin': return row.leave_waiting_tafi_admin
    case 'owner': return row.leave_waiting_owner
    default: return 0
  }
}

export function useBranchOverview(branchId = null) {
  const [state, setState] = useState({ rows: [], loading: true, error: '', reload: 0 })
  useLiveRefresh([LIVE.cashAdvances, LIVE.leaves, LIVE.attendance], () => setState((s) => ({ ...s, reload: s.reload + 1 })))
  useEffect(() => {
    let active = true
    workflowApi.branchOverview(branchId)
      .then((rows) => active && setState((s) => ({ ...s, rows: rows ?? [], loading: false, error: '' })))
      .catch((error) => active && setState((s) => ({ ...s, loading: false, error: error.message })))
    return () => { active = false }
  }, [branchId, state.reload])
  return {
    ...state,
    refresh: () => setState((s) => ({ ...s, loading: true, reload: s.reload + 1 })),
  }
}

function AttendanceBar({ row }) {
  const total = Math.max(row.active_employees, 1)
  const parts = [
    { key: 'present', value: row.present_today, className: 'bg-emerald-500', label: 'Present' },
    { key: 'late', value: row.late_today, className: 'bg-amber-400', label: 'Late' },
    { key: 'leave', value: row.leave_today, className: 'bg-violet-400', label: 'Leave / off' },
    { key: 'absent', value: row.absent_today, className: 'bg-rose-500', label: 'Absent' },
  ]
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        {parts.map((part) => (
          <span key={part.key} className={part.className} style={{ width: `${(part.value / total) * 100}%` }} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
        {parts.map((part) => (
          <span key={part.key} className="inline-flex items-center gap-1.5">
            <span className={cx('size-2 rounded-full', part.className)} /> {part.label} <strong className="text-slate-900">{part.value}</strong>
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-slate-300" /> Not marked <strong className="text-slate-900">{row.not_marked_today}</strong>
        </span>
      </div>
    </div>
  )
}

// One card per branch: headcount, today's attendance, approvals waiting and cash advance balance.
export default function BranchPulse({ role, branchId = null, onOpenRequests, title = 'Branches today' }) {
  const { rows, loading, error, refresh } = useBranchOverview(branchId)
  const totals = rows.reduce((sum, row) => ({
    employees: sum.employees + row.active_employees,
    present: sum.present + row.present_today + row.late_today,
    waiting: sum.waiting + waitingFor(role, row),
    balance: sum.balance + Number(row.ca_outstanding_balance ?? 0),
  }), { employees: 0, present: 0, waiting: 0, balance: 0 })

  const stats = [
    { label: 'Active employees', value: totals.employees, icon: Users, tone: 'text-sky-600 bg-sky-50' },
    { label: 'At work today', value: `${totals.present} / ${totals.employees}`, icon: ClipboardCheck, tone: 'text-emerald-600 bg-emerald-50' },
    { label: 'Waiting for you', value: totals.waiting, icon: AlertTriangle, tone: totals.waiting ? 'text-amber-700 bg-amber-50' : 'text-slate-500 bg-slate-100' },
    { label: 'Cash advance balance', value: peso(totals.balance), icon: CircleDollarSign, tone: 'text-violet-600 bg-violet-50' },
  ]

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        <Button tone="ghost" icon={RefreshCw} loading={loading} onClick={refresh} className="text-xs">Refresh</Button>
      </div>
      <Alert>{error}</Alert>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(({ label, value, icon: Icon, tone }) => (
          <Card key={label} className="flex items-center gap-3 p-4">
            <span className={cx('grid size-11 shrink-0 place-items-center rounded-xl', tone)}><Icon className="size-5" aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="text-xs text-slate-500">{label}</p>
              <p className="truncate text-xl font-semibold text-slate-900">{loading && !rows.length ? '…' : value}</p>
            </div>
          </Card>
        ))}
      </div>

      {totals.waiting > 0 && onOpenRequests && (
        <button
          type="button"
          onClick={onOpenRequests}
          className="flex w-full items-center justify-between gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-left text-sm text-amber-900 ring-1 ring-amber-200 transition hover:bg-amber-100"
        >
          <span><strong>{totals.waiting}</strong> request{totals.waiting === 1 ? ' is' : 's are'} waiting for your approval.</span>
          <span className="font-semibold">Open requests →</span>
        </button>
      )}

      <div className={cx('grid gap-3', rows.length > 1 && 'lg:grid-cols-2 2xl:grid-cols-3')}>
        {rows.map((row) => (
          <Card key={row.branch_id} className="space-y-4 p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-slate-900">{row.branch_name}</p>
                <p className="text-xs text-slate-500">{row.active_employees} active employee{row.active_employees === 1 ? '' : 's'}</p>
              </div>
              {!row.has_store_manager && <Badge tone="red">No Store Manager account</Badge>}
            </div>
            <AttendanceBar row={row} />
            <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              {[
                ['CA · Branch Admin', row.ca_waiting_branch_admin],
                ['CA · Store Manager', row.ca_waiting_store_manager],
                ['Leave · Branch/TAFI', row.leave_waiting_branch_admin + row.leave_waiting_tafi_admin],
                ['Leave · Manager/Owner', row.leave_waiting_store_manager + row.leave_waiting_owner],
              ].map(([label, value]) => (
                <div key={label} className={cx('rounded-xl px-3 py-2 ring-1', value ? 'bg-amber-50 ring-amber-200' : 'bg-slate-50 ring-slate-200')}>
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="text-base font-semibold text-slate-900">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-slate-500">
              Cash advance still to be deducted: <strong className="text-slate-800">{peso(row.ca_outstanding_balance)}</strong>
            </p>
          </Card>
        ))}
      </div>
    </section>
  )
}
