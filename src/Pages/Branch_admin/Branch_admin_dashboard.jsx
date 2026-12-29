import { getWorkspaceProfile } from '../../lib/session'
import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import {
  CalendarCheck,
  CalendarDays,
  Camera,
  ClipboardCheck,
  ClipboardList,
  CircleDollarSign,
  Fish,
  FileSignature,
  FolderOpen,
  Home,
  Boxes,
  HandCoins,
  ReceiptText,
  ScanBarcode,
  ScanFace,
  ShoppingCart,
  Smartphone,
  UserCog,
  MinusCircle,
  Package,
  PlusCircle,
  Receipt,
  Upload,
  Users,
  Wallet
} from 'lucide-react'
import WorkspaceShell from '../../components/WorkspaceShell'
import { useAuth } from '../../lib/auth'
import HrFiles from '../../components/hr/HrFiles'
import BranchAdminEmployee from './Branch_admin_employee'
import BranchAttendanceMonitoring from './Branch_attendance_monitoring'
import BranchAutomaticFacialAttendance from './Branch_automatic_facial_attendance'
import BranchPayroll from './Branch_Payroll'
import BranchAdminPayslip from './Branch_admin_payslip'
//import BranchReport from './Branch_report'
//import BranchMandatoryContributionEmployee from './Branch_Mandatory_contribution_employee'
import BranchCashAdvance from './Branch_Cash_advance'
import BranchOtherDeduction from './Branch_Other_deduction'
import BranchOtherAdditionPay from './Branch_Other_Addition_pay'
import BranchEmployeeLeaveCredits from './Branch_employee_leave_credits'
import BranchInventory from './Branch_Inventory'
import BranchSalesInventory from './Branch_Menu_Sales'
import BranchInventoryLog from './Branch_Inventory_log'
import BranchStockCard from './Branch_Stock_card'
import BranchStockRecord from './Branch_Stock_record'
import BranchRequestStock from './Branch_Request_Stock'
import BranchTunaConsumption from './Branch_Tuna_Consumption'
import BranchAdminExpenseCDJ from './Branch_admin_expense_CDJ'
import BranchAdminRefundReplacement from './Branch_admin_refund_replacement'
import BranchOverview from './Branch_Overview'
import BranchStockCount from './Branch_Stock_Count'
import BranchCashReceiptsJournal from './Branch_cash_receipts_journal'
import BranchCRJReceiptsUpload from './Branch_crj_receipts_upload'
import BranchDeposit from './Branch_Deposit'
import BranchTransactions from './Branch_transactions'
import BranchAdminDiscounts from './Branch_admin_discounts'
import BranchAdminSummaryCRJ from './Branch_admin_summary_crj'
import useSessionStorageState from '../../lib/useSessionStorageState'
import useRoleSessionExpiry from '../../lib/useRoleSessionExpiry'
import RequestsBoard from '../../components/RequestsBoard'

// Cash advance and leave requests filed by employees: the Branch Admin prepares them here.
function BranchEmployeeRequests() {
  return (
    <RequestsBoard
      role="branch_admin"
      intro="Employees file cash advance and leave requests from their phone app. Prepare them here; cash advances then go to the Store Manager, leave goes to TAFI Admin for certification."
    />
  )
}

// The branch's filing cabinet of 12 folders.
function BranchHrFiles({ onNavigate }) {
  return <HrFiles role="branch_admin" pages={tabs} onNavigate={onNavigate} />
}

const employeeNavigationSections = [
  {
    id: 'employee-records',
    label: 'Employee Records',
    items: [
      { name: 'Employee Info', label: 'Employee', component: BranchAdminEmployee, icon: Users },
      { name: 'Employee Requests', label: 'Requests & Forms', component: BranchEmployeeRequests, icon: FileSignature }
    ]
  },
  {
    id: 'attendance-leave',
    label: 'Attendance & Leave',
    items: [
      { name: 'Attendance monitoring', label: 'Employee Attendance', component: BranchAttendanceMonitoring, icon: CalendarDays },
      { name: 'Automatic facial attendance', label: 'Automatic Facial Attendance', component: BranchAutomaticFacialAttendance, icon: Camera },
      { name: 'Employee Leave Credits', label: 'Leave Credits', component: BranchEmployeeLeaveCredits, icon: CalendarCheck }
    ]
  }
]

const payrollNavigationSections = [
  {
    id: 'payroll-payslips',
    label: 'Payroll & Payslips',
    items: [
      { name: 'Branch payroll', label: 'Branch Payroll', component: BranchPayroll, icon: Wallet },
      { name: 'Employee Payslips', label: 'Payslips', component: BranchAdminPayslip, icon: Receipt }
    ]
  },
  {
    id: 'pay-adjustments',
    label: 'Pay Adjustments',
    items: [
      { name: 'Others Addition Pay', label: 'Other Addition Pay', component: BranchOtherAdditionPay, icon: PlusCircle },
      { name: 'Others Deduction Pay', label: 'Other Deduction Pay', component: BranchOtherDeduction, icon: MinusCircle },
      { name: 'Cash Advance Pay', label: 'Cash Advance', component: BranchCashAdvance, icon: CircleDollarSign }
    ]
  }
]

const salesNavigationSections = [
  {
    id: 'sales-activity',
    label: 'Sales Activity',
    items: [
      { name: 'Cash Receipts Journal', label: 'Cash Receipts Journal', component: BranchCashReceiptsJournal, icon: Receipt },
      { name: 'CRJ Receipts Upload', label: 'CRJ Receipts Upload', component: BranchCRJReceiptsUpload, icon: Upload },
      { name: 'Deposit', label: 'Deposit', component: BranchDeposit, icon: Wallet },
      { name: 'Branch Transactions', label: 'Transactions', component: BranchTransactions, icon: ClipboardList }
    ]
  },
  {
    id: 'sales-review',
    label: 'Sales Review',
    items: [
      { name: 'Discounts', label: 'Discounts', component: BranchAdminDiscounts, icon: Receipt },
      { name: 'Summary', label: 'Summary', component: BranchAdminSummaryCRJ, icon: ClipboardList }
    ]
  }
]

const inventoryNavigationSections = [
  {
    id: 'inventory',
    label: 'Inventory',
    items: [
      { name: 'Branch Inventory', label: 'Branch Inventory', component: BranchInventory, icon: Package },
      { name: 'Branch Sales Inventory', label: 'Branch Sales Inventory', component: BranchSalesInventory, icon: Package },
      { name: 'Stock Count', label: 'Stock Count', component: BranchStockCount, icon: ClipboardCheck }
    ]
  },
  {
    id: 'stock-records',
    label: 'Stock Records',
    items: [
      { name: 'Daily Inventory Log', label: 'Daily Inventory Log', component: BranchInventoryLog, icon: CalendarDays },
      { name: 'Branch Stock Card', label: 'Branch Stock Card', component: BranchStockCard, icon: ClipboardList },
      { name: 'Branch Stock Record', label: 'Branch Stock Record', component: BranchStockRecord, icon: ClipboardList }
    ]
  },
  {
    id: 'stock-requests',
    label: 'Stock Requests',
    items: [
      { name: 'Request Stock', label: 'Request Stock', component: BranchRequestStock, icon: ClipboardList }
    ]
  },
  {
    id: 'tuna-stocks',
    label: 'Tuna Stocks',
    items: [
      { name: 'Tuna Consumption', label: 'Weekly Tuna Consumption', component: BranchTunaConsumption, icon: Fish }
    ]
  }
]

// area: the part of the side menu, people (HR) or running the branch (Operations).
export const navigationGroups = [
  {
    id: 'hr',
    area: 'HR',
    label: 'Files',
    icon: FolderOpen,
    items: [
      { name: 'HR Files', label: 'Files', component: BranchHrFiles, icon: FolderOpen }
    ]
  },
  {
    id: 'employee-management',
    area: 'HR',
    label: 'Employee Management',
    icon: UserCog,
    sections: employeeNavigationSections,
    items: employeeNavigationSections.flatMap((section) => section.items)
  },
  {
    id: 'payroll-finance',
    area: 'HR',
    label: 'Payroll & Finance',
    icon: HandCoins,
    sections: payrollNavigationSections,
    items: payrollNavigationSections.flatMap((section) => section.items)
  },
   {
    id: 'sales',
    area: 'Operations',
    label: 'Sales',
    icon: ShoppingCart,
    sections: salesNavigationSections,
    items: salesNavigationSections.flatMap((section) => section.items)
  },
  {
    id: 'expense',
    area: 'Operations',
    label: 'Expense',
    icon: ReceiptText,
    items: [
      { name: 'Cash Disbursement Journal', label: 'Cash Disbursement Journal', component: BranchAdminExpenseCDJ, icon: Receipt },
      { name: 'Refund / Replacement', label: 'Refund / Replacement', component: BranchAdminRefundReplacement, icon: ClipboardList }
    ]
  },
  {
    id: 'inventory',
    area: 'Operations',
    label: 'Inventory',
    icon: Boxes,
    sections: inventoryNavigationSections,
    items: inventoryNavigationSections.flatMap((section) => section.items)
  }
]
const overviewTab = {
  name: 'Overview',
  label: 'Overview',
  component: BranchOverview,
  icon: Home
}
const tabs = [overviewTab, ...navigationGroups.flatMap((group) => group.items)]

export default function BranchAdminDashboard() {
  const { signOut } = useAuth()
  const [activeTab, setActiveTab] = useSessionStorageState(
    'tafi-branch-admin-dashboard-page',
    'Overview',
    tabs.map((tab) => tab.name)
  )
  const [branchAdmin] = useState(() => getWorkspaceProfile())
  const isSessionActive = useRoleSessionExpiry(branchAdmin, '/login')
  const branchName = branchAdmin?.branch_name || 'Branch'

  const ActiveComponent = tabs.find((tab) => tab.name === activeTab)?.component || BranchOverview

  if (!isSessionActive) return <Navigate to="/login" replace />

  return (
    <WorkspaceShell
      workspace="branch_admin"
      workspaceLabel="Branch Admin"
      contextTitle={branchName}
      contextSubtitle={branchAdmin?.branch_location}
      person={{ name: branchAdmin?.admin_name || 'Branch Admin', detail: branchAdmin?.admin_email }}
      overview={overviewTab}
      groups={navigationGroups}
      activeName={activeTab}
      onSelect={setActiveTab}
      quickLinks={[
        { href: '/attendance', label: 'Attendance tablet', icon: ScanFace },
        { href: '/scanner', label: 'Stock scanner', icon: ScanBarcode },
        { href: '/branch-app', label: 'Phone app', icon: Smartphone },
      ]}
      helpNote={<>Have a concern or a problem with the system? Please tell <strong className="text-slate-200">Ian G.</strong></>}
      onSignOut={signOut}
    >
      <a
        href="/branch-app"
        className="mb-4 flex items-center gap-3 rounded-2xl bg-slate-900 p-4 text-white shadow-sm md:hidden"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-400 text-slate-950"><Smartphone className="size-5" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">On your phone? Use the Branch Admin app</span>
          <span className="block text-xs text-slate-400">Requests and the daily inventory log, made for phones. Install it from there.</span>
        </span>
      </a>
      <ActiveComponent
        key={activeTab}
        branchName={branchName}
        branchAdmin={branchAdmin}
        canDeleteEntries={activeTab === 'Cash Receipts Journal'}
        canDeleteTransactions={activeTab === 'Branch Transactions'}
        onNavigate={setActiveTab}
      />
    </WorkspaceShell>
  )
}
