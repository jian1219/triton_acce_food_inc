import {
  BadgeCheck, ClipboardList, HeartHandshake, Landmark, MessageSquareText, Package, ShoppingCart,
  TrendingUp, TriangleAlert, Users, UsersRound, Wrench,
} from 'lucide-react'

// The 12 folders in every branch's HR cabinet, the same in all branches.
// types: the kinds of document that belong in the folder ("Other" can always be typed).
// live: pages where the system already keeps records of this kind. tafi: page ids in
// tafiNavigation.js, branch: page names in Branch_admin_dashboard.jsx.
export const HR_FOLDERS = [
  {
    number: 1, name: 'Branch Meetings and Minutes', short: 'Meetings', icon: UsersRound,
    types: ['Staff meeting minutes', 'Meeting attendance', 'Meeting agenda'],
  },
  {
    number: 2, name: 'Daily and Monthly Operational Reports', short: 'Operational Reports', icon: ClipboardList,
    types: ['Daily operations report', 'Opening report', 'Closing report', 'Monthly operations report'],
    live: { tafi: ['branch-status'], branch: [] },
  },
  {
    number: 3, name: 'Sales and Cash Reports', short: 'Sales and Cash', icon: Landmark,
    types: ['Daily sales report', 'Cash count', 'Sales summary'],
    live: { tafi: ['sales-crj', 'sales-deposit', 'sales-summary'], branch: ['Cash Receipts Journal', 'Deposit', 'Summary'] },
  },
  {
    number: 4, name: 'Inventory and Stock Monitoring', short: 'Inventory', icon: Package,
    types: ['Physical inventory', 'Stock count', 'Wastage report'],
    live: { tafi: ['branch-stock', 'inventory-log'], branch: ['Branch Inventory', 'Stock Count', 'Daily Inventory Log'] },
  },
  {
    number: 5, name: 'Purchasing and Requisition Records', short: 'Purchasing', icon: ShoppingCart,
    types: ['Purchase request', 'Stock requisition'],
    live: { tafi: ['stock-requests', 'purchase-order'], branch: ['Request Stock'] },
  },
  {
    number: 6, name: 'Branch Personnel and Attendance Records', short: 'Personnel', icon: Users,
    types: ['DTR', 'Attendance monitoring', 'Staff schedule'],
    live: { tafi: ['employees', 'attendance', 'requests-forms'], branch: ['Employee Info', 'Attendance monitoring', 'Employee Requests'] },
  },
  {
    number: 7, name: 'Incident Reports and Branch Investigations', short: 'Incidents', icon: TriangleAlert,
    types: ['Branch incident report', 'Incident documentation', 'Investigation report'],
  },
  {
    number: 8, name: 'Branch Maintenance and Facilities', short: 'Maintenance', icon: Wrench,
    types: ['Repair request', 'Equipment maintenance'],
  },
  {
    number: 9, name: 'Customer Complaints and Feedback', short: 'Customer Feedback', icon: HeartHandshake,
    types: ['Customer complaint', 'Feedback form'],
  },
  {
    number: 10, name: 'Branch Correspondences and Requests', short: 'Correspondences', icon: MessageSquareText,
    types: ['Branch request', 'Letter to Head Office'],
  },
  {
    number: 11, name: 'Branch Compliance and Inspection Records', short: 'Compliance', icon: BadgeCheck,
    types: ['Sanitation inspection', 'Permit', 'Inspection report'],
  },
  {
    number: 12, name: 'Branch Performance Reports', short: 'Performance', icon: TrendingUp,
    types: ['Branch KPI', 'Monthly performance evaluation'],
  },
]

export const folderOf = (number) => HR_FOLDERS[number - 1]
export const folderCode = (number) => String(number).padStart(2, '0')

// "Tuna Republik Gingoog" is BR-002; the code always goes in front of the name.
export const branchTitle = (cabinet) => `${cabinet.code} ${cabinet.branch_name}`
