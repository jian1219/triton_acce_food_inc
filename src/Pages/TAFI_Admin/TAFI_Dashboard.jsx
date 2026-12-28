import { getWorkspaceProfile } from '../../lib/session'
import { lazy, Suspense, useState } from 'react'
import { Navigate } from 'react-router-dom'
// On a phone the dashboard shows the TAFI phone app (requests, royalty receipts, My Info).
const TafiPhoneApp = lazy(() => import('../TAFI_Admin_App/TAFI_Admin_App').then((module) => ({ default: module.TafiAppShell })))
const isPhoneScreen = () => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches
import { Building2 } from 'lucide-react'
import WorkspaceShell from '../../components/WorkspaceShell'
import DeviceGate from '../../components/DeviceGate'
import { useAuth } from '../../lib/auth'
import useSessionStorageState from '../../lib/useSessionStorageState'
import useRoleSessionExpiry from '../../lib/useRoleSessionExpiry'
import TafiPage from './TafiPages'
import { navigationGroups, overviewPage, pageIds } from './tafiNavigation'

// Also read by Super Admin > Workspace pages.
// eslint-disable-next-line react-refresh/only-export-components
export { navigationGroups }

const legacyTafiConnectPageIds = ['connect-discovery', 'announcements', 'connect-posts']

function getInitialDashboardPage() {
	try {
		const savedPage = window.sessionStorage.getItem('tafi-admin-dashboard-page')
		return legacyTafiConnectPageIds.includes(savedPage) ? 'tafi-connect' : 'overview'
	} catch (error) {
		console.error('Unable to read the saved TAFI Admin dashboard page.', error)
		return 'overview'
	}
}

function TafiDashboard() {
	const { signOut } = useAuth()
	const [tafiAdmin] = useState(() => getWorkspaceProfile())
	const sessionToken = tafiAdmin?.session_token
	const isSessionActive = useRoleSessionExpiry(tafiAdmin, '/login')
	const [activePage, setActivePage] = useSessionStorageState(
		'tafi-admin-dashboard-page',
		getInitialDashboardPage(),
		pageIds
	)

	if (!isSessionActive) return <Navigate to="/login" replace />

	return (
		<WorkspaceShell
			workspace="tafi_admin"
			workspaceLabel="TAFI Admin"
			contextTitle="Triton Ace Food Inc."
			contextSubtitle="Head office · all branches"
			person={{ name: tafiAdmin?.admin_name || 'TAFI Admin', detail: tafiAdmin?.admin_email }}
			overview={overviewPage}
			groups={navigationGroups}
			activeName={activePage}
			onSelect={setActivePage}
			helpNote={<>Have a concern or a problem with the system? Please tell <strong className="text-slate-200">Ian G.</strong></>}
			onSignOut={signOut}
			signOutInHeader
		>
			<TafiPage page={activePage} sessionToken={sessionToken} onNavigate={setActivePage} />
		</WorkspaceShell>
	)
}

// Signs in inside /tafi-dashboard so the installed TAFI Admin app never leaves its own scope.
export default function TafiAdminApp() {
	return (
		<DeviceGate
			roles={['tafi_admin']}
			icon={Building2}
			title="TAFI Admin"
			description="Requests and forms, payroll, royalty billing and branch records for the head office."
			manifest="/tafi-admin.webmanifest"
			appTitle="Triton TAFI Admin"
			submitLabel="Sign in"
			footnote="Your account is created by the Super Admin. Forgot your password? Ask the Super Admin to reset it."
			wrongAccountLabel="Sign out and use a TAFI Admin account"
		>
			{() => (isPhoneScreen()
				? <Suspense fallback={<p className="p-6 text-sm text-slate-500">Loading…</p>}><TafiPhoneApp /></Suspense>
				: <TafiDashboard />)}
		</DeviceGate>
	)
}
