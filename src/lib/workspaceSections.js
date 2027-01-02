// The tabs and boxes inside the pages that the Super Admin can hide one by one in
// Super Admin > Workspace pages. A hidden one is stored next to the hidden pages
// (workspace_hidden_page) as "<component>#<tab or box>", so a "#" marks a section, not a page.
//
// To add one: put it here, and put data-part="<key>" on its tab button or box. A page with tabs
// also reads its open tab through useShownTab, so a hidden tab is never the open one.

const block = (kind, id, title, entries, under) => ({
  kind,
  id,
  title,
  // Set when these only exist inside a tab: they are listed only while that tab is shown.
  under,
  items: Object.entries(entries).map(([key, label]) => ({ key: `${id}#${key}`, id: key, label })),
})
const tabs = (id, entries, { title = 'Tabs in this page', under } = {}) => block('tabs', id, title, entries, under)
const parts = (id, title, entries, under) => block('parts', id, title, entries, under)

const attendanceTabs = { daily: 'Daily Attendance', weekly: 'Weekly Records', monthly: 'All Month Records' }
const stockRecordTabs = { stockIn: 'Stock In Records', stockOut: 'Stock Out Records', summary: 'COGS' }
const movementTabs = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', items: 'Per item' }
const requestTabs = tabs('requests', { action: 'Needs my action', cash_advance: 'Cash advance', leave: 'Leave', all: 'All history' })
const deductionTabs = tabs('deductions', { hdmf: 'HDMF Loan', undertime: 'Undertime Deduction', others: 'Others' })
const apLedgerTabs = tabs('ap-ledger', { ap_listing: 'AP Listing', supplier_masterlist: 'Supplier Masterlist' })
const branchCdjTabs = tabs('branch-cdj', { journal: 'Journal Entries', 'daily-summary': 'Daily Summary', 'monthly-summary': 'Monthly Summary' })
const tunaTabs = tabs('tuna', { branches: 'All branches', detail: 'Branch detail', year: 'Year overview', prices: 'Price list' })
const transactionTabs = tabs('transactions', { gcash: 'GCash', foodPanda: 'Food Panda' })
const crjSummaryTabs = tabs('crj-summary', { daily: 'Daily Summary', monthly: 'Monthly Summary' })
const crjReadTabs = tabs('crj', { journal: 'Journal Entries', targets: 'Targets' })
const stockOverviewParts = (under) => parts('stock-overview', 'Parts of Overview', {
  glance: 'Totals at the top', calendar: 'Receiving calendar', items: 'All items (combined)',
}, under)
const branchAnalyticsParts = (title, under) => parts('branch-analytics', title, {
  compare: 'Month vs month', target: 'Target achieved', 'sales-expense': 'Sales & Expense',
}, under)

// { [workspace]: { [page name]: blocks } }. The page names are the ones in each dashboard's sidebar.
export const WORKSPACE_SECTIONS = {
  tafi_admin: {
    overview: [
      tabs('tafi-overview', { report: 'Sales & Expense Report', 'branch-analytics': 'Branch Analytics', 'workspace-info': 'Alerts & Tasks' }),
      parts('finance-report', 'Parts of Sales & Expense Report', {
        insights: 'Highlights',
        branches: 'Branch comparison',
        'expense-by-branch': 'Expenses by branch',
        'sales-by-branch': 'Net sales by branch',
        categories: 'Where the money went',
        accounts: 'Expense accounts',
      }, 'tafi-overview#report'),
      branchAnalyticsParts('Parts of Branch Analytics', 'tafi-overview#branch-analytics'),
      parts('alerts', 'Parts of Alerts & Tasks', {
        'tafi-alert-requests': 'Stock requests',
        'tafi-alert-time': 'Time requests',
        'tafi-alert-out': 'Out of stock',
        'tafi-alert-low': 'Low stock',
        'tafi-alert-price': 'Price not set',
        'tafi-alert-missing': 'Missing entries',
      }, 'tafi-overview#workspace-info'),
    ],
    'requests-forms': [requestTabs],
    attendance: [tabs('tafi-attendance', { ...attendanceTabs, history: 'Submitted History', access: 'Period Access' })],
    'automatic-facial-attendance': [parts('tafi-faces', 'Parts of this page', { 'time-requests': 'Time adjustment requests', today: 'Today’s attendance', enroll: 'Enroll employee on tablet' })],
    'leave-credits': [tabs('tafi-leave', { credits: 'Earned Credits', requests: 'Filed Leave Request', records: 'Filed Leaves Records', employeeHistory: 'Employee Leave History' })],
    'payroll-all': [parts('payroll-all', 'Parts of this page', { finished: 'Finished payrolls' })],
    'other-additions': [tabs('tafi-additions', { holiday_regular_pay: 'Holiday Regular Pay', overtime_pay: 'Overtime Pay', special_nonworking_holiday: 'Special Non-working Holiday' })],
    'other-deductions': [deductionTabs],
    contributions: [tabs('contributions', { amounts: 'Employee Amounts', schedule: 'Monthly Schedule' })],
    'sales-crj': [crjReadTabs],
    'sales-transactions': [transactionTabs],
    'sales-summary': [crjSummaryTabs],
    'branch-cdj': [branchCdjTabs],
    'ap-subsidiary-ledger': [apLedgerTabs],
    'tuna-consumption': [tunaTabs],
    'stock-inventory': [
      tabs('stock-inventory', {
        overview: 'Overview',
        stock: 'Stock on hand',
        batches: 'Batches (FIFO)',
        stockCard: 'Stock Card',
        barcodes: 'Barcodes',
        records: 'Stock Records',
        barcodeGenerator: 'Barcode Generator',
      }),
      stockOverviewParts('stock-inventory#overview'),
      tabs('stock-records', stockRecordTabs, { title: 'Tabs in Stock Records', under: 'stock-inventory#records' }),
    ],
    'branch-stock': [
      tabs('branch-stock', { inventory: 'Inventory Stock', count: 'Stock Count', records: 'Stock Records' }),
      tabs('movements', { ...movementTabs, branches: 'By branch', records: 'All records' }, { title: 'Tabs in Stock Records', under: 'branch-stock#records' }),
    ],
    'stock-requests': [tabs('stock-requests', {
      calendar: 'Overview',
      requests: 'Stock Requests',
      review: 'Review Requests',
      deliver: 'Purchase Order Request Form',
      transform: 'Inventory Transfer Form',
      missing: 'Missing Items',
    })],
    'inventory-log': [tabs('tafi-usage-log', { daily: 'Daily Usage History', monthly: 'Monthly Usage', form: 'Printable Usage Form (PDF)' })],
    'tafi-connect': [
      tabs('tafi-connect', { discovery: 'Discovery', announcements: 'Announcement', memo: 'Memo', 'employee-posts': 'Employee Posts' }),
      parts('connect-discovery', 'Parts of Discovery', { about: 'TAFI About', board: 'Board of Directors' }, 'tafi-connect#discovery'),
    ],
    'employee-accounts': [tabs('employee-accounts', { account: 'Account', 'cash-advance': 'Cash Advance', 'leave-request': 'Leave Request', 'incident-report': 'Incident Report' })],
  },
  accountant: {
    overview: [
      tabs('accountant-overview', { dashboard: 'Accounting dashboard', analytics: 'Branch analytics' }),
      parts('accounting', 'Parts of Accounting dashboard', {
        totals: 'Totals at the top',
        daily: 'Daily sales vs target',
        target: 'Target achieved by branch',
        branches: 'Branches table',
      }, 'accountant-overview#dashboard'),
      branchAnalyticsParts('Parts of Branch analytics', 'accountant-overview#analytics'),
    ],
    inventory: [tabs('accountant-inventory', { 'inventory-info': 'TRITON Inventory Info', 'tafi-stock': 'TAFI Stock', 'branch-stock': 'Branch Inventory' })],
    barcode: [
      tabs('accountant-barcode', { overview: 'Overview', prices: 'Batches (FIFO)', barcodes: 'Barcoded Stocks', records: 'Stock Records', 'stock-card': 'Inventory Stock Card' }),
      stockOverviewParts('accountant-barcode#overview'),
      tabs('accountant-stock-records', stockRecordTabs, { title: 'Tabs in Stock Records', under: 'accountant-barcode#records' }),
    ],
    'inventory-log': [tabs('accountant-usage-log', { daily: 'Branch Daily Usage History', monthly: 'Monthly Usage' })],
    'sales-crj': [crjReadTabs],
    'sales-transactions': [transactionTabs],
    'sales-summary': [crjSummaryTabs],
    'branch-cdj': [branchCdjTabs],
    'ap-subsidiary-ledger': [apLedgerTabs],
    'tuna-consumption': [tunaTabs],
  },
  branch_admin: {
    Overview: [
      parts('branch-overview', 'Parts of this page', { shortcuts: 'Shortcut buttons', count: 'Stock count reminder from TAFI', daily: 'Daily check (missing records)' }),
      branchAnalyticsParts('Sales Performance, Sales & Expense'),
    ],
    'Employee Requests': [requestTabs],
    'Attendance monitoring': [tabs('branch-attendance', attendanceTabs)],
    'Employee Leave Credits': [tabs('branch-leave', { credits: 'Earned Credits', requests: 'Filed Leave Request', records: 'Filed Leaves Records' })],
    'Others Deduction Pay': [deductionTabs],
    'Cash Receipts Journal': [tabs('crj', { entry: 'Cash Receipt entry', journal: 'Journal Entries', targets: 'Targets' })],
    'CRJ Receipts Upload': [parts('crj-upload', 'Parts of this page', { add: 'Add receipt images', history: 'Receipt image history' })],
    Deposit: [tabs('deposit', { entry: 'Deposit Entry', records: 'Deposit Records' })],
    'Branch Transactions': [transactionTabs],
    Summary: [crjSummaryTabs],
    'Branch Inventory': [
      tabs('branch-inventory', { main: 'Main Inventory', ref: 'Ref Inventory' }),
      tabs('ref-history', { in: 'Stock In', out: 'Stock Out' }, { title: 'Tabs in Ref Stock History', under: 'branch-inventory#ref' }),
    ],
    'Branch Sales Inventory': [tabs('menu-sales', { daily: 'Daily sales', usage: 'Sales vs usage', menu: 'Menu & recipes' })],
    'Daily Inventory Log': [tabs('branch-usage-log', { daily: 'Daily Inventory Use', history: 'Daily Usage History', monthly: 'Monthly Usage' })],
    'Branch Stock Record': [tabs('movements', { ...movementTabs, records: 'All records' })],
    'Request Stock': [tabs('request-stock', { request: 'Request Stock', 'my-requests': 'My Request Stock', receive: 'Receive Deliveries', records: 'HOITF Records' })],
    'Tuna Consumption': [parts('branch-tuna', 'Parts of this page', { week: 'Week table', month: 'Month summary' })],
    'Cash Disbursement Journal': [tabs('branch-expense', { journal: 'Journal entries', summary: 'Daily Summary' })],
  },
}

// The Owner has the TAFI Admin's pages, for viewing. Filing a leave request is not there for them.
WORKSPACE_SECTIONS.owner = {
  ...WORKSPACE_SECTIONS.tafi_admin,
  'leave-credits': WORKSPACE_SECTIONS.tafi_admin['leave-credits']
    .map((entry) => ({ ...entry, items: entry.items.filter((item) => item.id !== 'requests') })),
}

// { [workspace]: { [tabs id]: [tab ids] } }
const TAB_IDS = Object.fromEntries(Object.entries(WORKSPACE_SECTIONS).map(([workspace, pages]) => [
  workspace,
  Object.fromEntries(Object.values(pages).flat()
    .filter((entry) => entry.kind === 'tabs')
    .map((entry) => [entry.id, entry.items.map((item) => item.id)])),
]))

export const isSectionKey = (name) => name.includes('#')

// The tab to open: the chosen one, or the first shown one when the chosen one is hidden.
export function shownTab(workspace, tabsId, chosen, hidden) {
  if (!hidden.has(`${tabsId}#${chosen}`)) return chosen
  return TAB_IDS[workspace]?.[tabsId]?.find((id) => !hidden.has(`${tabsId}#${id}`)) ?? chosen
}

const LABELS = new Map(Object.values(WORKSPACE_SECTIONS).flatMap((pages) => Object.entries(pages).flatMap(
  ([page, blocks]) => blocks.flatMap((entry) => entry.items.map((item) => [item.key, { page, label: item.label }])),
)))
// "stock-inventory#stockCard" in the activity log reads as "Stock Card (stock-inventory)".
export const readableSection = (name) => {
  const found = LABELS.get(name)
  return found ? `${found.label} (${found.page})` : name
}
