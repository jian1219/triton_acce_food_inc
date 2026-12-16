import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, CalendarCheck, CircleDollarSign, FileSignature } from 'lucide-react'
import { Alert, Badge, Button, Card } from '../../components/ui'
import BranchPulse from '../../components/BranchPulse'
import {
	cashAdvanceStatus, dayCount, formatDate, leaveStatus, leaveTypeLabel, peso, workflowApi
} from '../../lib/workflowApi'
import GuestOverview from './Guest_Overview'

function useRecentRequests() {
	const [state, setState] = useState({ leaves: [], cashAdvances: [], loading: true, error: '' })
	useEffect(() => {
		let active = true
		Promise.all([workflowApi.listLeaves(), workflowApi.listCashAdvances()])
			.then(([leaves, cashAdvances]) => {
				if (active) setState({ leaves: leaves ?? [], cashAdvances: cashAdvances ?? [], loading: false, error: '' })
			})
			.catch((error) => active && setState((s) => ({ ...s, loading: false, error: error.message })))
		return () => { active = false }
	}, [])
	return state
}

function SectionTitle({ icon: Icon, title, action }) {
	return (
		<div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
			<p className="flex items-center gap-2 font-semibold text-slate-900">
				<Icon className="size-4 text-amber-500" aria-hidden="true" /> {title}
			</p>
			{action}
		</div>
	)
}

// Owner home: what needs a decision, today's branch status, recent money going out, then sales analytics.
export default function OwnerHome({ sessionToken, onNavigate }) {
	const { leaves, cashAdvances, loading, error } = useRecentRequests()

	const awaiting = useMemo(
		() => leaves.filter((row) => row.status === 'pending' && row.approval_stage === 'manager_approved'),
		[leaves]
	)
	const [monthKey] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }).slice(0, 7))
	const caThisMonth = useMemo(
		() => cashAdvances.filter((row) => row.status === 'approved' && String(row.approved_at ?? '').startsWith(monthKey)),
		[cashAdvances, monthKey]
	)
	const recentDecisions = useMemo(
		() => [...leaves.filter((row) => row.decided_at), ...cashAdvances.filter((row) => row.approved_at || row.rejected_at)]
			.map((row) => ({ ...row, at: row.decided_at ?? row.approved_at ?? row.rejected_at, kind: row.ca_no ? 'ca' : 'leave' }))
			.sort((a, b) => String(b.at).localeCompare(String(a.at)))
			.slice(0, 6),
		[leaves, cashAdvances]
	)

	return (
		<div className="space-y-6">
			<BranchPulse role="owner" title="Branches today" onOpenRequests={() => onNavigate('approvals')} />

			<Alert>{error}</Alert>

			<div className="grid gap-5 xl:grid-cols-3">
				<Card className="xl:col-span-2">
					<SectionTitle
						icon={FileSignature}
						title={`Waiting for your decision${awaiting.length ? ` (${awaiting.length})` : ''}`}
						action={<Button tone="ghost" icon={ArrowRight} onClick={() => onNavigate('approvals')}>Open approvals</Button>}
					/>
					{loading ? <p className="px-5 py-6 text-sm text-slate-500">Loading…</p> : awaiting.length === 0 ? (
						<p className="px-5 py-6 text-sm text-slate-500">Nothing to decide right now. Leave requests appear here after the Store Manager approves them.</p>
					) : (
						<ul className="divide-y divide-slate-100">
							{awaiting.slice(0, 6).map((row) => (
								<li key={row.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:gap-4">
									<div className="min-w-0 flex-1">
										<p className="font-medium text-slate-900">{row.employee_name}</p>
										<p className="text-xs text-slate-500">
											{row.branch_name} · {leaveTypeLabel(row.leave_type)} · {formatDate(row.start_date)}
											{row.end_date !== row.start_date && ` – ${formatDate(row.end_date)}`} ({dayCount(row.start_date, row.end_date)} day{dayCount(row.start_date, row.end_date) === 1 ? '' : 's'})
										</p>
									</div>
									<Button onClick={() => onNavigate('approvals')}>Review</Button>
								</li>
							))}
						</ul>
					)}
				</Card>

				<Card>
					<SectionTitle icon={CircleDollarSign} title="Cash advances released this month" />
					<div className="px-5 py-4">
						<p className="text-2xl font-semibold tabular-nums text-slate-900">{peso(caThisMonth.reduce((sum, row) => sum + Number(row.amount ?? 0), 0))}</p>
						<p className="text-xs text-slate-500">{caThisMonth.length} approved request{caThisMonth.length === 1 ? '' : 's'}</p>
					</div>
				</Card>
			</div>

			<Card>
				<SectionTitle icon={CalendarCheck} title="Latest decisions" />
				{recentDecisions.length === 0 ? <p className="px-5 py-6 text-sm text-slate-500">{loading ? 'Loading…' : 'No decisions yet.'}</p> : (
					<ul className="divide-y divide-slate-100">
						{recentDecisions.map((row) => {
							const status = row.kind === 'ca' ? cashAdvanceStatus(row) : leaveStatus(row)
							return (
								<li key={`${row.kind}-${row.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
									<span className="w-28 shrink-0 text-xs text-slate-500">{formatDate(row.at)}</span>
									<span className="min-w-0 flex-1 text-slate-900">
										<span className="font-medium">{row.employee_name}</span>
										<span className="text-slate-500"> · {row.branch_name} · {row.kind === 'ca' ? `Cash advance ${peso(row.amount)}` : leaveTypeLabel(row.leave_type)}</span>
									</span>
									<Badge tone={status.tone}>{status.label}</Badge>
								</li>
							)
						})}
					</ul>
				)}
			</Card>

			<GuestOverview sessionToken={sessionToken} />
		</div>
	)
}
