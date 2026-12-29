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
	FolderOpen,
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

// The TAFI Admin pages, for the TAFI Admin dashboard and the Super Admin's TAFI menu.

// WorkspaceShell identifies pages by `name`
const page = (id, label, icon) => ({ id, name: id, label, icon })
const group = (id, label, icon, sections) => ({
	id, label, icon, sections, items: sections.flatMap((section) => section.items)
})

// The two parts of the side menu: about people, and about running the branches.
const area = (name, groups) => groups.map((item) => ({ ...item, area: name }))

export const navigationGroups = [
	...area('HR', [
		group('hr', 'Files', FolderOpen, [
			{ id: 'hr-all', label: 'Files', items: [
				page('hr-files', 'Files', FolderOpen)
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
		group('requests', 'Requests & Forms', FileSignature, [
			{ id: 'requests-all', label: 'Approvals & History', items: [
				page('requests-forms', 'Requests & Forms', FileSignature),
				page('branch-status', 'Branch Status', Activity)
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
		group('tafi-connect', 'TAFI Connect', Smartphone, [
			{ id: 'connect-all', label: 'TAFI Connect', items: [
				page('tafi-connect', 'TAFI Connect', Compass),
				page('employee-accounts', 'Employee Account', Users)
			] }
		])
	]),
	...area('Operations', [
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
				page('branch-stock', 'Branch Stock', Package),
				page('stock-requests', 'Branch Stock Requests', ClipboardList)
			] },
			{ id: 'orders-reports', label: 'Orders & Reports', items: [
				page('purchase-order', 'Purchase Order', ClipboardList),
				page('inventory-log', 'Branch Usage Log', ClipboardList)
			] }
		]),
		group('billing', 'Tuna & Royalty', Landmark, [
			{ id: 'billing-all', label: 'Tuna Stocks & Royalty Fee', items: [
				page('tuna-consumption', 'Tuna Consumption', Fish),
				page('royalty-fee', 'Royalty Fee Billing', Landmark)
			] }
		])
	])
]
export const overviewPage = page('overview', 'Overview', Home)
export const pageIds = [overviewPage.id, ...navigationGroups.flatMap((g) => g.items.map((item) => item.id))]
export const salesPageIds = ['sales-crj', 'sales-deposit', 'sales-transactions', 'sales-discounts', 'sales-summary', 'sales-monthly']
