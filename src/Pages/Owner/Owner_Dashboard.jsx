import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { ArrowRight, FileSignature } from 'lucide-react'
import { Alert, Button } from '../../components/ui'
import WorkspaceShell from '../../components/WorkspaceShell'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/client'
import { LIVE } from '../../lib/liveUpdates'
import { getWorkspaceProfile } from '../../lib/session'
import useHiddenPages from '../../lib/useHiddenPages'
import useRoleSessionExpiry from '../../lib/useRoleSessionExpiry'
import useSessionStorageState from '../../lib/useSessionStorageState'
import useSideSession from '../../lib/useSideSession'
import { ViewOnly } from '../../lib/viewOnly'
import { workflowApi } from '../../lib/workflowApi'
import { useLoad } from '../Employee_Account/employeeUi'
import TafiPage from '../TAFI_Admin/TafiPages'
import { navigationGroups, overviewPage, pageIds } from '../TAFI_Admin/tafiNavigation'

// The Owner dashboard: the same pages as the TAFI Admin dashboard, for all branches, for viewing only.
// The Owner's own TAFI session may only call functions that read (migration 20270102120000_owner_view_only),
// and <ViewOnly> takes the add, edit and delete controls off the pages. The one thing the Owner decides
// is the last step of leave requests, in Requests & Forms.
async function openTafiSession() {
	const { data, error } = await supabase.rpc('owner_open_tafi_session', { p_user_agent: navigator.userAgent })
	if (error) throw new Error(error.message)
	return data
}

// Leave requests that only need the Owner's answer, on top of the Overview. Nothing when there are none.
function WaitingForOwner({ onOpen }) {
	const leaves = useLoad(() => workflowApi.listLeaves(), [], { live: [LIVE.leaves] })
	const count = (leaves.data ?? []).filter((row) => row.status === 'pending' && row.approval_stage === 'manager_approved').length
	if (!count) return null
	return (
		<div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-gold-50 px-4 py-3 ring-1 ring-gold-300">
			<FileSignature className="size-5 shrink-0 text-gold-700" aria-hidden="true" />
			<p className="min-w-0 flex-1 text-sm font-medium text-slate-900">
				{count} leave request{count === 1 ? ' is' : 's are'} waiting for your decision
			</p>
			<Button icon={ArrowRight} onClick={onOpen}>Review</Button>
		</div>
	)
}

export default function OwnerDashboard() {
	const { signOut } = useAuth()
	const [owner] = useState(() => getWorkspaceProfile())
	const isSessionActive = useRoleSessionExpiry(owner, '/login')
	const canDecideLeaves = !useHiddenPages().includes('requests-forms')
	const [activePage, setActivePage] = useSessionStorageState('tafi-owner-dashboard-page', overviewPage.id, pageIds)
	const { session, error, retry } = useSideSession(openTafiSession)

	if (!isSessionActive) return <Navigate to="/login" replace />

	return (
		<WorkspaceShell
			workspace="owner"
			workspaceLabel="Owner"
			contextTitle="Triton Ace Food Inc."
			contextSubtitle="Owner · all branches · view only"
			person={{ name: owner?.guest_name || 'Owner', detail: owner?.guest_email }}
			overview={overviewPage}
			groups={navigationGroups}
			activeName={activePage}
			onSelect={setActivePage}
			helpNote={<>Have a concern or a problem with the system? Please tell <strong className="text-slate-200">Ian G.</strong></>}
			onSignOut={signOut}
			signOutInHeader
		>
			{session ? (
				<ViewOnly>
					{activePage === overviewPage.id && canDecideLeaves && <WaitingForOwner onOpen={() => setActivePage('requests-forms')} />}
					<TafiPage page={activePage} sessionToken={session.session_token} role="owner" onNavigate={setActivePage} />
				</ViewOnly>
			) : error ? (
				<div className="space-y-3">
					<Alert>The pages could not be opened: {error}</Alert>
					<Button onClick={retry}>Try again</Button>
				</div>
			) : <p className="text-sm text-slate-500" role="status">Opening your dashboard…</p>}
		</WorkspaceShell>
	)
}
