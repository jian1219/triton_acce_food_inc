import { lazy, Suspense, useState } from 'react'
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
import { navigationGroups, salesPageIds } from './tafiNavigation'
const HrFiles = lazy(() => import('../../components/hr/HrFiles'))
const TafiOtherAdditionPay = lazy(() => import('./TAFI_Other_Addition_Pay'))
const TafiOtherDeductionPay = lazy(() => import('./TAFI_Other_Deduction_Pay'))
const TafiCashAdvance = lazy(() => import('./TAFI_Cash_Advance'))
const TafiRankings = lazy(() => import('./TAFI_Rankings'))
const TafiInventory = lazy(() => import('./TAFI_Inventory'))
const TafiStockInventory = lazy(() => import('./TAFI_Stock_Inventory'))
const TafiBranchStock = lazy(() => import('./TAFI_Branch_Stock'))
const TafiRequestStockOrder = lazy(() => import('./TAFI_Request_Stock_Order'))
const TafiPurchaseOrder = lazy(() => import('./TAFI_Purchase_Order'))
const TafiInventoryLog = lazy(() => import('./TAFI_Inventory_log'))
const TafiBranchCDJ = lazy(() => import('./TAFI_Branch_cdj'))
const TafiTafiCDJ = lazy(() => import('./TAFI_TAFI_cdj'))
const TafiAPSubsidiaryLedger = lazy(() => import('./TAFI_AP_Subsidiary_Ledger'))
const TafiSales = lazy(() => import('./TAFI_Sales'))
const TafiTunaConsumption = lazy(() => import('./TAFI_Tuna_Consumption'))
const TafiMenuRecipes = lazy(() => import('./TAFI_Menu_Recipes'))
const TafiMenuSalesUsage = lazy(() => import('./TAFI_Menu_Sales_Usage'))
const TafiRoyaltyFeeBilling = lazy(() => import('./TAFI_Royalty_Fee_Billing'))
const TafiConnectEmployeeAccount = lazy(() => import('./TAFI_Connect_Employee_Account'))
const TafiConnect = lazy(() => import('./TAFI_Connect'))
const TafiPayslip = lazy(() => import('./TAFI_Payslip'))
const TafiAutomaticFacialAttendance = lazy(() => import('./TAFI_Automatic_Facial_Attendance'))

// Every cash advance and leave request across branches, with its approval trail and PDF form.
function TafiRequestsForms({ role }) {
	return (
		<RequestsBoard
			role={role}
			intro={role === 'owner'
				? 'All employee cash advance and leave requests by branch. Leave reaches you after the Branch Admin prepared, TAFI Admin certified and the Store Manager approved it: accept or deny it here. You also approve the Store Managers\' own requests. Filter by branch or status, and download any form as PDF.'
				: role === 'super_admin'
				? 'All employee cash advance and leave requests by branch. View only: each approval belongs to the person of that step. Filter by branch or status, and download any form as PDF.'
				: 'All employee cash advance and leave requests by branch. Approve TAFI - HO cash advances, certify leave prepared by the Branch Admin, filter by branch or status, and download any form as PDF.'}
		/>
	)
}

function TafiBranchStatus({ role, onNavigate }) {
	return <BranchPulse role={role} title="Branch status today" onOpenRequests={() => onNavigate('requests-forms')} />
}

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
	'automatic-facial-attendance': TafiAutomaticFacialAttendance,
	rankings: TafiRankings,
	inventory: TafiInventory,
	'stock-inventory': TafiStockInventory,
	'branch-stock': TafiBranchStock,
	'stock-requests': TafiRequestStockOrder,
	'purchase-order': TafiPurchaseOrder,
	'inventory-log': TafiInventoryLog,
	'branch-cdj': TafiBranchCDJ,
	'tafi-cdj': TafiTafiCDJ,
	'ap-subsidiary-ledger': TafiAPSubsidiaryLedger,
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

const allPages = navigationGroups.flatMap((group) => group.items)

const pageLoading = <p className="other-deduction-message" role="status">Loading…</p>

// One TAFI Admin page. role: 'tafi_admin', 'super_admin' in the Control Center, or 'owner' in the Owner dashboard.
export default function TafiPage({ page, sessionToken, onNavigate, role = 'tafi_admin' }) {
	const [selectedSalesBranchId, setSelectedSalesBranchId] = useState('')

	const renderPage = () => {
		if (page === 'overview') return <TafiOverview sessionToken={sessionToken} onNavigate={onNavigate} />
		if (salesPageIds.includes(page)) {
			return (
				<TafiSales
					sessionToken={sessionToken}
					section={page}
					selectedBranchId={selectedSalesBranchId}
					onSelectedBranchChange={setSelectedSalesBranchId}
				/>
			)
		}
		if (page === 'requests-forms') return <TafiRequestsForms role={role} />
		if (page === 'hr-files') return <HrFiles role={role} pages={allPages} onNavigate={onNavigate} />
		if (page === 'branch-status') return <TafiBranchStatus role={role} onNavigate={onNavigate} />
		const PageComponent = simplePages[page] ?? TafiBranchPayroll
		return <PageComponent sessionToken={sessionToken} role={role} />
	}

	return (
		<Suspense fallback={pageLoading}>
			<div key={page}>{renderPage()}</div>
		</Suspense>
	)
}
