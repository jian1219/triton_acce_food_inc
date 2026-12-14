import { getWorkspaceProfile } from '../../lib/session'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import {
	Boxes,
	CalendarDays,
	Camera,
	CircleDollarSign,
	ClipboardList,
	Compass,
	HandCoins,
	Home,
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
import {
	listTafiAdminStockInScans,
	listTafiAdminStockInventory,
	listTafiAdminPendingStockRequestBranches
} from '../../lib/supabase'
import WorkspaceShell from '../../components/WorkspaceShell'
import { useAuth } from '../../lib/auth'
import useSessionStorageState from '../../lib/useSessionStorageState'
import useRoleSessionExpiry from '../../lib/useRoleSessionExpiry'
import TafiEmployee from './TAFI_Employee'
import TafiEmployeeContributions from './TAFI_Employee_Contributions'
import TafiEmployeeAttendance from './TAFI_Employee_Attendance'
import TafiLeaveCredits from './TAFI_Leave_Credits'
import TafiBranchPayroll from './TAFI_Branch_Payroll'
import TafiOverview from './TAFI_Overview'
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
const TafiConnectEmployeeAccount = lazy(() => import('./TAFI_Connect_Employee_Account'))
const TafiConnect = lazy(() => import('./TAFI_Connect'))
const TafiOperations = lazy(() => import('./TAFI_Operations'))
const TafiPayslip = lazy(() => import('./TAFI_Payslip'))
const TafiAutomaticFacialAttendance = lazy(() => import('./TAFI_Automatic_Facial_Attendance'))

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
			page('sales-summary', 'Summary', ClipboardList)
		] }
	]),
	group('expense', 'Expense', ReceiptText, [
		{ id: 'expense-all', label: 'Expense', items: [
			page('branch-cdj', 'Branch CDJ', Receipt),
			page('tafi-cdj', 'TAFI CDJ', Receipt),
			page('ap-subsidiary-ledger', 'AP Subsidiary Ledger', Receipt)
		] }
	]),
	group('inventory', 'Inventory', Boxes, [
		{ id: 'inventory-control', label: 'Inventory Control', items: [
			page('inventory', 'Inventory Information', Package),
			page('stock-inventory', 'TAFI Stock Inventory', Package)
		] },
		{ id: 'branch-operations', label: 'Branch Operations', items: [
			page('branch-inventory-stock', 'Branch Inventory Stock', Package),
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
const salesPageIds = ['sales-crj', 'sales-deposit', 'sales-transactions', 'sales-discounts', 'sales-summary']

// Pages that take only the session token
const simplePages = {
	employees: TafiEmployee,
	attendance: TafiEmployeeAttendance,
	'leave-credits': TafiLeaveCredits,
	contributions: TafiEmployeeContributions,
	payroll: TafiBranchPayroll,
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
	'other-additions': TafiOtherAdditionPay,
	'other-deductions': TafiOtherDeductionPay,
	'cash-advance': TafiCashAdvance,
	payslips: TafiPayslip
}

const pageLoading = <p className="other-deduction-message" role="status">Loading…</p>

export default function TafiDashboard() {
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
	const [noAvailableStockCount, setNoAvailableStockCount] = useState(null)
	const [isLoadingNoAvailableStockCount, setIsLoadingNoAvailableStockCount] = useState(true)
	const [noAvailableStockCountError, setNoAvailableStockCountError] = useState('')
	const [noPriceBarcodeCount, setNoPriceBarcodeCount] = useState(null)
	const [isLoadingNoPriceBarcodeCount, setIsLoadingNoPriceBarcodeCount] = useState(true)
	const [noPriceBarcodeCountError, setNoPriceBarcodeCountError] = useState('')
	const [pendingStockRequestBranches, setPendingStockRequestBranches] = useState([])
	const [isLoadingPendingStockRequests, setIsLoadingPendingStockRequests] = useState(true)
	const [pendingStockRequestsError, setPendingStockRequestsError] = useState('')

	useEffect(() => {
		if (activePage !== 'overview' || !sessionToken) return undefined

		let isCurrent = true
		const loadOverviewData = async () => {
			setIsLoadingNoAvailableStockCount(true)
			setNoAvailableStockCountError('')
			setIsLoadingNoPriceBarcodeCount(true)
			setNoPriceBarcodeCountError('')
			setIsLoadingPendingStockRequests(true)
			setPendingStockRequestsError('')
			const [stockResult, barcodeResult, requestResult] = await Promise.all([
				listTafiAdminStockInventory(sessionToken),
				listTafiAdminStockInScans(sessionToken),
				listTafiAdminPendingStockRequestBranches(sessionToken)
			])
			if (!isCurrent) return

			setIsLoadingNoAvailableStockCount(false)
			setIsLoadingNoPriceBarcodeCount(false)
			setIsLoadingPendingStockRequests(false)
			if (stockResult.error) {
				setNoAvailableStockCount(null)
				setNoAvailableStockCountError(stockResult.error.message)
			} else {
				setNoAvailableStockCount(
					(stockResult.data ?? []).filter((item) => Number(item.available) === 0).length
				)
			}

			if (barcodeResult.error) {
				setNoPriceBarcodeCount(null)
				setNoPriceBarcodeCountError(barcodeResult.error.message)
			} else {
				setNoPriceBarcodeCount(
					(barcodeResult.data ?? []).filter((item) => (
						item.price === null || item.price === undefined || item.price === ''
					)).length
				)
			}

			if (requestResult.error) {
				setPendingStockRequestBranches([])
				setPendingStockRequestsError(requestResult.error.message)
			} else {
				setPendingStockRequestBranches(requestResult.data ?? [])
			}
		}

		void loadOverviewData()
		return () => {
			isCurrent = false
		}
	}, [activePage, sessionToken])

	if (!isSessionActive) return <Navigate to="/login" replace />

	const renderPage = () => {
		if (activePage === 'overview') {
			return (
				<TafiOverview
					sessionToken={sessionToken}
					noAvailableStockCount={noAvailableStockCount}
					isLoadingNoAvailableStockCount={isLoadingNoAvailableStockCount}
					noAvailableStockCountError={noAvailableStockCountError}
					noPriceBarcodeCount={noPriceBarcodeCount}
					isLoadingNoPriceBarcodeCount={isLoadingNoPriceBarcodeCount}
					noPriceBarcodeCountError={noPriceBarcodeCountError}
					pendingStockRequestBranches={pendingStockRequestBranches}
					isLoadingPendingStockRequests={isLoadingPendingStockRequests}
					pendingStockRequestsError={pendingStockRequestsError}
				/>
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
		>
			<Suspense fallback={pageLoading}>
				<div key={activePage}>{renderPage()}</div>
			</Suspense>
		</WorkspaceShell>
	)
}
