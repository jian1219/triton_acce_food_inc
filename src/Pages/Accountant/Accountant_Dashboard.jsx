import { useShownTab } from '../../lib/hiddenSections'
import { getWorkspaceProfile } from '../../lib/session'
import { lazy, Suspense, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { Barcode, Boxes, CalendarCheck, CalendarRange, CircleDollarSign, ClipboardList, FileText, Fish, IdCard, Images, Landmark, LayoutDashboard, Package, Receipt, ReceiptText, ShoppingCart, UserRound, Wallet } from 'lucide-react'
import {
	listAccountantBranchCDJEntries,
	createAccountantBranchCDJEntry,
	listAccountantInventoryBranches
} from '../../lib/supabase'
import WorkspaceShell from '../../components/WorkspaceShell'
import { useAuth } from '../../lib/auth'
import useSessionStorageState from '../../lib/useSessionStorageState'
import useRoleSessionExpiry from '../../lib/useRoleSessionExpiry'
import AccountantBarcode from './Accountant_Barcode'
import AccountantBranchStockRecords from './Accountant_Branch_Stock_records'
import AccountantBranchStockCard from './Accountant_Branch_Stock_Card'
import AccountantTafiCDJ from './Accountant_TAFI_cdj'
import AccountantInventoryInformation from './Accountant_Inventory_Information'
import AccountantInventoryLog from './Accountant_Inventory_log'
import AccountantBranchDeliveries from './Accountant_Branch_Deliveries'
import AccountantBranchCDJ from './Accountant_Branch_cdj'
import AccountantRefundReplacement from './Accountant_Refund_Replacement'
import AccountantAPSubsidiaryLedger from './Accountant_AP_Subsidiary_ledger'
import TafiOverviewAnalytics from '../TAFI_Admin/TAFI_Overview_Analytics'
const AccountantHoitfRecords = lazy(() => import('./Accountant_Hoitf_Records'))
const AccountantSales = lazy(() => import('./Accountant_Sales'))
const TafiTunaConsumption = lazy(() => import('../TAFI_Admin/TAFI_Tuna_Consumption'))
const TafiRoyaltyFeeBilling = lazy(() => import('../TAFI_Admin/TAFI_Royalty_Fee_Billing'))
const OrderSlipsReview = lazy(() => import('../../components/OrderSlipsReview'))
const MyInfo = lazy(() => import('../Store_Manager/Store_Manager_My_Info'))
const AccountingDashboard = lazy(() => import('../../components/AccountingDashboard'))

// WorkspaceShell identifies pages by `name`
const page = (id, label, icon) => ({ id, name: id, label, icon })
const group = (id, label, icon, sections) => ({
	id, label, icon, sections, items: sections.flatMap((section) => section.items)
})

const overviewPage = page('overview', 'Overview', LayoutDashboard)
export const navigationGroups = [
	group('inventory', 'Inventory', Boxes, [
		{ id: 'tafi-inventory', label: 'TAFI Inventory', items: [
			page('inventory', 'Inventory Information', Package),
			page('barcode', 'TAFI Inventory', Barcode)
		] },
		{ id: 'branch-operations', label: 'Branch Operations', items: [
			page('inventory-log', 'Branch Usage Log', ClipboardList),
			page('hoitf-records', 'HOITF Records', FileText),
			page('inventory-transform', 'Inventory Transfer Form Records', ClipboardList)
		] },
		{ id: 'stock-records', label: 'Stock Records', items: [
			page('branch-stock-records', 'Branch Stock Records', Package),
			page('branch-stock-card', 'Branch Stock Card', ClipboardList)
		] }
	]),
	group('sales', 'Sales', ShoppingCart, [
		{ id: 'journals-deposits', label: 'Journals & Deposits', items: [
			page('sales-crj', 'Cash Receipts Journal', Receipt),
			page('sales-deposit', 'Deposit', Wallet)
		] },
		{ id: 'sales-review', label: 'Sales Review', items: [
			page('sales-transactions', 'Transactions', ClipboardList),
			page('sales-discounts', 'Discounts', Receipt),
			page('sales-summary', 'Summary', ClipboardList),
			page('sales-monthly', 'Monthly Summary', CalendarRange),
			page('order-slips', 'Order Slips', Images)
		] }
	]),
	group('expense', 'Accounting & Expenses', ReceiptText, [
		{ id: 'cash-disbursements', label: 'Cash Disbursements', items: [
			page('tafi-cdj', 'TAFI CDJ', Receipt),
			page('branch-cdj', 'Branch CDJ', Receipt)
		] },
		{ id: 'branch-reports', label: 'Branch Reports & Payables', items: [
			page('refund-replacement', 'Branch Refund / Replacement Summary', ClipboardList),
			page('ap-subsidiary-ledger', 'AP Subsidiary Ledger', Receipt)
		] }
	]),
	group('billing', 'Tuna & Royalty', Landmark, [
		{ id: 'billing-all', label: 'Tuna Stocks & Royalty Fee', items: [
			page('tuna-consumption', 'Tuna Consumption', Fish),
			page('royalty-fee', 'Royalty Fee Billing', Landmark)
		] }
	]),
	group('my-info', 'My Info', IdCard, [
		{ id: 'my-info-all', label: 'My employee record', items: [
			page('my-summary', 'My Summary', IdCard),
			page('my-payslip', 'My Payslip', Wallet),
			page('my-cash-advance', 'My Cash Advance', CircleDollarSign),
			page('my-leave', 'My Leave', CalendarCheck),
			page('my-profile', 'My Profile', UserRound)
		] }
	])
]
// Employee app page -> page here. It works once the Super Admin links the account to an employee.
const myInfoPages = { home: 'my-summary', payslip: 'my-payslip', cash: 'my-cash-advance', leave: 'my-leave', profile: 'my-profile' }
const pageIds = [overviewPage.id, ...navigationGroups.flatMap((g) => g.items.map((item) => item.id))]
const salesPageIds = navigationGroups.find((g) => g.id === 'sales').items.map((item) => item.id)

function AccountantOverview({ sessionToken }) {
	const [overviewTab, setOverviewTab] = useShownTab('accountant-overview', useState('dashboard'))
	return (
		<div className="space-y-4">
			<div className="inline-flex rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200/70" role="tablist" aria-label="Overview">
				{[['dashboard', 'Accounting dashboard'], ['analytics', 'Branch analytics']].map(([id, label]) => (
					<button key={id} data-part={`accountant-overview#${id}`} type="button" role="tab" aria-selected={overviewTab === id} onClick={() => setOverviewTab(id)}
						className={overviewTab === id ? 'rounded-lg bg-brand-800 px-4 py-2 text-sm font-semibold text-white' : 'rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50'}>
						{label}
					</button>
				))}
			</div>
			{overviewTab === 'dashboard' ? <AccountingDashboard sessionToken={sessionToken} /> : (
				<TafiOverviewAnalytics
					sessionToken={sessionToken}
					roleLabel="Accountant"
					hideTafiHeadOffice
					listBranches={listAccountantInventoryBranches}
					listExpenseEntries={listAccountantBranchCDJEntries}
				/>
			)}
		</div>
	)
}

export default function AccountantDashboard() {
	const { signOut } = useAuth()
	const [accountant] = useState(() => getWorkspaceProfile())
	const sessionToken = accountant?.session_token
	const isSessionActive = useRoleSessionExpiry(accountant, '/login')
	const [activePage, setActivePage] = useSessionStorageState(
		'tafi-accountant-dashboard-page',
		'overview',
		pageIds
	)
	const [selectedSalesBranchId, setSelectedSalesBranchId] = useState('')

	if (!isSessionActive) return <Navigate to="/login" replace />

	const renderPage = () => {
		switch (activePage) {
			case 'overview':
				return <AccountantOverview sessionToken={sessionToken} />
			case 'inventory': return <AccountantInventoryInformation sessionToken={sessionToken} />
			case 'inventory-log': return <AccountantInventoryLog sessionToken={sessionToken} />
			case 'hoitf-records': return <AccountantHoitfRecords sessionToken={sessionToken} />
			case 'inventory-transform': return <AccountantBranchDeliveries sessionToken={sessionToken} />
			case 'barcode': return <AccountantBarcode sessionToken={sessionToken} />
			case 'branch-stock-records': return <AccountantBranchStockRecords sessionToken={sessionToken} />
			case 'branch-stock-card': return <AccountantBranchStockCard sessionToken={sessionToken} />
			case 'branch-cdj': return <AccountantBranchCDJ sessionToken={sessionToken} createEntry={createAccountantBranchCDJEntry} />
			case 'refund-replacement': return <AccountantRefundReplacement sessionToken={sessionToken} />
			case 'tafi-cdj': return <AccountantTafiCDJ sessionToken={sessionToken} canEditEntries canDeleteEntries />
			case 'ap-subsidiary-ledger': return <AccountantAPSubsidiaryLedger sessionToken={sessionToken} />
			case 'tuna-consumption': return <TafiTunaConsumption sessionToken={sessionToken} listBranches={listAccountantInventoryBranches} roleLabel="Accountant" />
			case 'royalty-fee': return <TafiRoyaltyFeeBilling sessionToken={sessionToken} roleLabel="Accountant" />
			case 'order-slips': return <OrderSlipsReview sessionToken={sessionToken} />
			default: {
				const myInfoPage = Object.keys(myInfoPages).find((id) => myInfoPages[id] === activePage)
				if (myInfoPage) return <MyInfo page={myInfoPage} onNavigate={setActivePage} requesterRole="employee" tabFor={myInfoPages} />
				if (!salesPageIds.includes(activePage)) return null
				return (
					<AccountantSales
						sessionToken={sessionToken}
						section={activePage}
						selectedBranchId={selectedSalesBranchId}
						onSelectedBranchChange={setSelectedSalesBranchId}
					/>
				)
			}
		}
	}

	return (
		<WorkspaceShell
			workspace="accountant"
			workspaceLabel="Accountant"
			contextTitle="Triton Ace Food Inc."
			contextSubtitle="Finance · all branches"
			person={{ name: accountant?.accountant_name || 'Accountant', detail: accountant?.accountant_email }}
			overview={overviewPage}
			groups={navigationGroups}
			activeName={activePage}
			onSelect={setActivePage}
			helpNote={<>Have a concern or a problem with the system? Please tell <strong className="text-slate-200">Ian G.</strong></>}
			onSignOut={signOut}
		>
			<Suspense fallback={<p className="cash-advance-message" role="status">Loading…</p>}>
				<div key={activePage}>{renderPage()}</div>
			</Suspense>
		</WorkspaceShell>
	)
}
