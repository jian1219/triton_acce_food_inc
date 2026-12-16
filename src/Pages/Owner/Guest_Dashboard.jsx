import { getWorkspaceProfile } from '../../lib/session'
import { lazy, Suspense, useState } from 'react'
import { Navigate } from 'react-router-dom'
import {
	CalendarDays,
	CircleDollarSign,
	ClipboardList,
	FileSignature,
	HandCoins,
	Home,
	Receipt,
	ReceiptText,
	ShoppingCart,
	Trophy,
	UserCog,
	Users,
	Wallet
} from 'lucide-react'
import WorkspaceShell from '../../components/WorkspaceShell'
import { useAuth } from '../../lib/auth'
import useSessionStorageState from '../../lib/useSessionStorageState'
import useRoleSessionExpiry from '../../lib/useRoleSessionExpiry'
import RequestsBoard from '../../components/RequestsBoard'
import OwnerHome from './Owner_Home'
import GuestEmployee from './Guest_Employee'
import GuestAttendance from './Guest_Attendance'
const GuestRankings = lazy(() => import('./Guest_Rankings'))
const GuestCashAdvance = lazy(() => import('./Guest_Cash_Advance'))
const GuestBranchPayroll = lazy(() => import('./Guest_Branch_Payroll'))
const GuestMandatoryContributions = lazy(() => import('./Guest_Mandatory_Contributions'))
const GuestSales = lazy(() => import('./Guest_Sales'))
const GuestExpense = lazy(() => import('./Guest_Expense'))

// WorkspaceShell identifies pages by `name`
const page = (id, label, icon) => ({ id, name: id, label, icon })
const group = (id, label, icon, sections) => ({
	id, label, icon, sections, items: sections.flatMap((section) => section.items)
})

const navigationGroups = [
	group('approvals', 'Approvals', FileSignature, [
		{ id: 'approvals-all', label: 'Approvals', items: [
			page('approvals', 'Leave & Cash Advance', FileSignature)
		] }
	]),
	group('employee-management', 'Employee Management', UserCog, [
		{ id: 'employee-records', label: 'Employees', items: [
			page('employee', 'Employee', Users),
			page('attendance', 'Employee Attendance', CalendarDays),
			page('rankings', 'Employee Rankings', Trophy)
		] }
	]),
	group('payroll-finance', 'Payroll & Finance', HandCoins, [
		{ id: 'payroll-all', label: 'Payroll & Finance', items: [
			page('contributions', 'Mandatory Contributions', CircleDollarSign),
			page('cash-advance', 'Cash Advance', CircleDollarSign),
			page('payroll', 'Branch Payroll', Wallet)
		] }
	]),
	group('sales', 'Sales', ShoppingCart, [
		{ id: 'sales-all', label: 'Sales', items: [
			page('sales-crj', 'Cash Receipts Journal', Receipt),
			page('sales-deposit', 'Deposit', Wallet),
			page('sales-transactions', 'Transactions', ClipboardList),
			page('sales-discounts', 'Discounts', Receipt),
			page('sales-summary', 'Summary', ClipboardList)
		] }
	]),
	group('expense', 'Expense', ReceiptText, [
		{ id: 'expense-all', label: 'Expense', items: [
			page('branch-cdj', 'Branch CDJ', Receipt),
			page('tafi-cdj', 'TAFI CDJ', Receipt),
			page('ap-subsidiary-ledger', 'AP Subsidiary Ledger', ClipboardList)
		] }
	])
]
const overviewPage = page('overview', 'Overview', Home)
const pageIds = [overviewPage.id, ...navigationGroups.flatMap((g) => g.items.map((item) => item.id))]
const salesPageIds = ['sales-crj', 'sales-deposit', 'sales-transactions', 'sales-discounts', 'sales-summary']
const expensePageIds = ['branch-cdj', 'tafi-cdj', 'ap-subsidiary-ledger']

const pageLoading = <p className="cash-advance-message" role="status">Loading…</p>

export default function GuestDashboard() {
	const { signOut } = useAuth()
	const [guest] = useState(() => getWorkspaceProfile())
	const isSessionActive = useRoleSessionExpiry(guest, '/login')
	const [activePage, setActivePage] = useSessionStorageState('tafi-guest-dashboard-page', 'overview', pageIds)

	if (!isSessionActive) return <Navigate to="/login" replace />

	const sessionToken = guest?.session_token

	const renderPage = () => {
		if (activePage === 'overview') return <OwnerHome sessionToken={sessionToken} onNavigate={setActivePage} />
		if (activePage === 'approvals') {
			return (
				<RequestsBoard
					role="owner"
					kinds={['leave', 'cash_advance']}
					intro="Leave requests reach you after the Branch Admin prepared, TAFI Admin certified and the Store Manager approved them. Accept or deny here; every form can be downloaded as PDF."
				/>
			)
		}
		if (activePage === 'employee') return <GuestEmployee sessionToken={sessionToken} />
		if (activePage === 'attendance') return <GuestAttendance sessionToken={sessionToken} />
		if (activePage === 'cash-advance') return <GuestCashAdvance sessionToken={sessionToken} />
		if (activePage === 'payroll') return <GuestBranchPayroll sessionToken={sessionToken} />
		if (activePage === 'contributions') return <GuestMandatoryContributions sessionToken={sessionToken} />
		if (salesPageIds.includes(activePage)) return <GuestSales sessionToken={sessionToken} section={activePage} />
		if (expensePageIds.includes(activePage)) return <GuestExpense sessionToken={sessionToken} section={activePage} />
		return <GuestRankings sessionToken={sessionToken} />
	}

	return (
		<WorkspaceShell
			workspaceLabel="Owner"
			contextTitle="Triton Ace Food Inc."
			contextSubtitle="All branches · owner view"
			person={{ name: guest?.guest_name || 'Owner', detail: guest?.guest_email }}
			overview={overviewPage}
			groups={navigationGroups}
			activeName={activePage}
			onSelect={setActivePage}
			helpNote={<>Have a concern or a problem with the system? Please tell <strong className="text-slate-200">Ian G.</strong></>}
			onSignOut={signOut}
		>
			<Suspense fallback={pageLoading}>
				<div key={activePage}>{renderPage()}</div>
			</Suspense>
		</WorkspaceShell>
	)
}
