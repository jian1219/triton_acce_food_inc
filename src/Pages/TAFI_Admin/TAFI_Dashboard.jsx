import { getWorkspaceProfile } from '../../lib/session'
import { lazy, Suspense, useState } from 'react'
import { Navigate } from 'react-router-dom'
// On a phone the dashboard shows the TAFI phone app (requests, royalty receipts, My Info).
const TafiPhoneApp = lazy(() => import('../TAFI_Admin_App/TAFI_Admin_App').then((module) => ({ default: module.TafiAppShell })))
const isPhoneScreen = () => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches
import {
	Boxes,
	Building2,
	CalendarDays,
	CalendarRange,
	Camera,
	ChefHat,
	CircleDollarSign,
	ClipboardList,
	Activity,
	BarChart3,
	Compass,
	FileSignature,
	Fish,
	HandCoins,
	Home,
	Images,
	Landmark,
	MinusCircle,
	Package,
	PlusCircle,
	Receipt,
	ReceiptText,
	ShoppingCart,
	Smartphone,
	Trophy,
	UserCog,
	Users,
	Wallet
} from 'lucide-react'
import WorkspaceShell from '../../components/WorkspaceShell'
import DeviceGate from '../../components/DeviceGate'
import { useAuth } from '../../lib/auth'
import useSessionStorageState from '../../lib/useSessionStorageState'
import useRoleSessionExpiry from '../../lib/useRoleSessionExpiry'
import TafiEmployee from './TAFI_Employee'
import OrderSlipsReview from '../../components/OrderSlipsReview'
import TafiEmployeeContributions from './TAFI_Employee_Contributions'
import TafiEmployeeAttendance from './TAFI_Employee_Attendance'
import TafiLeaveCredits from './TAFI_Leave_Credits'
import TafiBranchPayroll from './TAFI_Branch_Payroll'
import TafiAllBranchPayroll from './TAFI_All_Branch_Payroll'
import TafiOverview from './TAFI_Overview'
import RequestsBoard from '../../components/RequestsBoard'
import BranchPulse from '../../components/BranchPulse'
const TafiOtherAdditionPay = lazy(() => import('./TAFI_Other_Addition_Pay'))
const TafiOtherDeductionPay = lazy(() => import('./TAFI_Other_Deduction_Pay'))
const TafiCashAdvance = lazy(() => import('./TAFI_Cash_Advance'))
const TafiRankings = lazy(() => import('./TAFI_Rankings'))
const TafiInventory = lazy(() => import('./TAFI_Inventory'))
const TafiStockInventory = lazy(() => import('./TAFI_Stock_Inventory'))
const TafiBranchInventoryStock = lazy(() => import('./TAFI_branch_inventory_stock'))
const TafiRequestStockOrder = lazy(() => import('./TAFI_Request_Stock_Order'))
const TafiPurchaseOrder = lazy(() => import('./TAFI_Purchase_Order'))
const TafiInventoryLog = lazy(() => import('./TAFI_Inventory_log'))
const TafiBranchCDJ = lazy(() => import('./TAFI_Branch_cdj'))
const TafiTafiCDJ = lazy(() => import('./TAFI_TAFI_cdj'))
const TafiAPSubsidiaryLedger = lazy(() => import('./TAFI_AP_Subsidiary_Ledger'))
const TafiSales = lazy(() => import('./TAFI_Sales'))
const TafiBranchStockRecords = lazy(() => import('./TAFI_Branch_Stock_Records'))
const TafiTunaConsumption = lazy(() => import('./TAFI_Tuna_Consumption'))
const TafiMenuRecipes = lazy(() => import('./TAFI_Menu_Recipes'))
const TafiMenuSalesUsage = lazy(() => import('./TAFI_Menu_Sales_Usage'))
const TafiRoyaltyFeeBilling = lazy(() => import('./TAFI_Royalty_Fee_Billing'))
const TafiConnectEmployeeAccount = lazy(() => import('./TAFI_Connect_Employee_Account'))
const TafiConnect = lazy(() => import('./TAFI_Connect'))
const TafiOperations = lazy(() => import('./TAFI_Operations'))
const TafiPayslip = lazy(() => import('./TAFI_Payslip'))
const TafiAutomaticFacialAttendance = lazy(() => import('./TAFI_Automatic_Facial_Attendance'))

// Every cash advance and leave request across branches, with its approval trail and PDF form.
function TafiRequestsForms() {
	return (
		<RequestsBoard
			role="tafi_admin"
			intro="All employee cash advance and leave requests by branch. Approve TAFI - HO cash advances, certify leave prepared by the Branch Admin, filter by branch or status, and download any form as PDF."
		/>
	)
}

function TafiBranchStatus({ onNavigate }) {
	return <BranchPulse role="tafi_admin" title="Branch status today" onOpenRequests={() => onNavigate('requests-forms')} />
}

const legacyTafiConnectPageIds = ['connect-discovery', 'announcements', 'connect-posts']

function getInitialDashboardPage() {
	try {
		const savedPage = window.sessionStorage.getItem('tafi-admin-dashboard-page')
		if (savedPage === 'branch-inventory-checking') return 'operations'
		return legacyTafiConnectPageIds.includes(savedPage) ? 'tafi-connect' : 'overview'
	} catch (error) {
		console.error('Unable to read the saved TAFI Admin dashboard page.', error)
		return 'overview'
	}
}

// WorkspaceShell identifies pages by `name`
const page = (id, label, icon) => ({ id, name: id, label, icon })
const group = (id, label, icon, sections) => ({
	id, label, icon, sections, items: sections.flatMap((section) => section.items)
})

const navigationGroups = [
	group('requests', 'Requests & Forms', FileSignature, [
		{ id: 'requests-all', label: 'Approvals & History', items: [
			page('requests-forms', 'Requests & Forms', FileSignature),
			page('branch-status', 'Branch Status', Activity)
		] }
	]),
	group('employee-management', 'Employee Management', UserCog, [
		{ id: 'employee-records', label: 'Employee Records', items: [
			page('employees', 'Employee', Users),
			page('rankings', 'Employee Rankings', Trophy)
		] },
		{ id: 'attendance-leave', label: 'Attendance & Leave', items: [
			page('attendance', 'Employee Attendance', CalendarDays),
			page('automatic-facial-attendance', 'Automatic Facial Attendance', Camera),
			page('leave-credits', 'Leave Credits', PlusCircle)
		] }
	]),
	group('payroll-finance', 'Payroll & Finance', HandCoins, [
		{ id: 'payroll-payslips', label: 'Payroll & Payslips', items: [
			page('payroll', 'Branch Payroll', Wallet),
			page('payroll-all', 'All Branch Payroll', Building2),
			page('payslips', 'Payslips', Receipt)
		] },
		{ id: 'pay-adjustments', label: 'Pay Adjustments', items: [
			page('other-additions', 'Other Addition Pay', PlusCircle),
			page('other-deductions', 'Other Deduction Pay', MinusCircle)
		] },
		{ id: 'contributions-advances', label: 'Contributions & Advances', items: [
			page('contributions', 'Mandatory Contributions', CircleDollarSign),
			page('cash-advance', 'Cash Advance', CircleDollarSign)
		] }
	]),
	group('sales', 'Sales', ShoppingCart, [
		{ id: 'sales-all', label: 'Sales', items: [
			page('sales-crj', 'Cash Receipts Journal', Receipt),
			page('sales-deposit', 'Deposit', Wallet),
			page('sales-transactions', 'Transactions', ClipboardList),
			page('sales-discounts', 'Discounts', Receipt),
			page('sales-summary', 'Summary', ClipboardList),
			page('sales-monthly', 'Monthly Summary', CalendarRange),
			page('order-slips', 'Order Slips', Images)
		] }
	]),
	group('expense', 'Expense', ReceiptText, [
		{ id: 'expense-all', label: 'Expense', items: [
			page('branch-cdj', 'Branch CDJ', Receipt),
			page('tafi-cdj', 'TAFI CDJ', Receipt),
			page('ap-subsidiary-ledger', 'AP Subsidiary Ledger', Receipt)
		] }
	]),
	group('billing', 'Tuna & Royalty', Landmark, [
		{ id: 'billing-all', label: 'Tuna Stocks & Royalty Fee', items: [
			page('tuna-consumption', 'Tuna Consumption', Fish),
			page('royalty-fee', 'Royalty Fee Billing', Landmark)
		] }
	]),
	group('inventory', 'Inventory', Boxes, [
		{ id: 'inventory-control', label: 'Inventory Control', items: [
			page('inventory', 'Inventory Information', Package),
			page('stock-inventory', 'TAFI Stock Inventory', Package)
		] },
		{ id: 'menu-sales', label: 'Menu & Sales', items: [
			page('menu-recipes', 'Menu & Recipes', ChefHat),
			page('menu-sales-usage', 'Sales vs Usage', BarChart3)
		] },
		{ id: 'branch-operations', label: 'Branch Operations', items: [
			page('branch-inventory-stock', 'Branch Inventory Stock', Package),
			page('branch-stock-records', 'Branch Stock Records', Boxes),
			page('stock-requests', 'Branch Stock Requests', ClipboardList)
		] },
		{ id: 'orders-reports', label: 'Orders & Reports', items: [
			page('purchase-order', 'Purchase Order', ClipboardList),
			page('inventory-log', 'Branch Usage Log', ClipboardList)
		] }
	]),
	group('tafi-connect', 'TAFI Connect', Smartphone, [
		{ id: 'connect-all', label: 'TAFI Connect', items: [
			page('tafi-connect', 'TAFI Connect', Compass),
			page('employee-accounts', 'Employee Account', Users),
			page('operations', 'Operations', Package)
		] }
	])
]
const overviewPage = page('overview', 'Overview', Home)
const pageIds = [overviewPage.id, ...navigationGroups.flatMap((g) => g.items.map((item) => item.id))]
const salesPageIds = ['sales-crj', 'sales-deposit', 'sales-transactions', 'sales-discounts', 'sales-summary', 'sales-monthly']

// Pages that take only the session token
const simplePages = {
	employees: TafiEmployee,
	attendance: TafiEmployeeAttendance,
	'leave-credits': TafiLeaveCredits,
	contributions: TafiEmployeeContributions,
	payroll: TafiBranchPayroll,
	'payroll-all': TafiAllBranchPayroll,
	'tafi-connect': TafiConnect,
	'employee-accounts': TafiConnectEmployeeAccount,
	operations: TafiOperations,
	'automatic-facial-attendance': TafiAutomaticFacialAttendance,
	rankings: TafiRankings,
	inventory: TafiInventory,
	'stock-inventory': TafiStockInventory,
	'branch-inventory-stock': TafiBranchInventoryStock,
	'stock-requests': TafiRequestStockOrder,
	'purchase-order': TafiPurchaseOrder,
	'inventory-log': TafiInventoryLog,
	'branch-cdj': TafiBranchCDJ,
	'tafi-cdj': TafiTafiCDJ,
	'ap-subsidiary-ledger': TafiAPSubsidiaryLedger,
	'branch-stock-records': TafiBranchStockRecords,
	'tuna-consumption': TafiTunaConsumption,
	'menu-recipes': TafiMenuRecipes,
	'menu-sales-usage': TafiMenuSalesUsage,
	'royalty-fee': TafiRoyaltyFeeBilling,
	'other-additions': TafiOtherAdditionPay,
	'other-deductions': TafiOtherDeductionPay,
	'cash-advance': TafiCashAdvance,
	payslips: TafiPayslip,
	'order-slips': OrderSlipsReview
}

const pageLoading = <p className="other-deduction-message" role="status">Loading…</p>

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
	const [selectedSalesBranchId, setSelectedSalesBranchId] = useState('')

	if (!isSessionActive) return <Navigate to="/login" replace />

	const renderPage = () => {
		if (activePage === 'overview') {
			return (
				<TafiOverview sessionToken={sessionToken} onNavigate={setActivePage} />
			)
		}
		if (salesPageIds.includes(activePage)) {
			return (
				<TafiSales
					sessionToken={sessionToken}
					section={activePage}
					selectedBranchId={selectedSalesBranchId}
					onSelectedBranchChange={setSelectedSalesBranchId}
				/>
			)
		}
		if (activePage === 'requests-forms') return <TafiRequestsForms />
		if (activePage === 'branch-status') return <TafiBranchStatus onNavigate={setActivePage} />
		const PageComponent = simplePages[activePage] ?? TafiBranchPayroll
		return <PageComponent sessionToken={sessionToken} />
	}

	return (
		<WorkspaceShell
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
			<Suspense fallback={pageLoading}>
				<div key={activePage}>{renderPage()}</div>
			</Suspense>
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
