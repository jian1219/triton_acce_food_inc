import { lazy, Suspense, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { CalendarCheck, CalendarDays, CircleDollarSign, ClipboardCheck, Fish, Home, IdCard, LayoutGrid, UserRound, Users, Wallet } from 'lucide-react'
import WorkspaceShell from '../../components/WorkspaceShell'
import RequestsBoard from '../../components/RequestsBoard'
import { useAuth } from '../../lib/auth'
import { getWorkspaceProfile } from '../../lib/session'
import DeviceGate from '../../components/DeviceGate'
import { QrGate, ScanQrButton } from '../../components/QrSignIn'
import useRoleSessionExpiry from '../../lib/useRoleSessionExpiry'
import useSessionStorageState from '../../lib/useSessionStorageState'
import BranchAdminEmployee from '../Branch_admin/Branch_admin_employee'
import BranchTunaConsumption from '../Branch_admin/Branch_Tuna_Consumption'
import StoreManagerOverview from './Store_Manager_Overview'
import StoreManagerAttendance from './Store_Manager_Attendance'
import { MyCashAdvance, MyLeave, MyPayslip, MyProfile, MySummary } from './Store_Manager_My_Info'

// On a phone screen the app uses the same layout as the Branch Admin phone app.
const StoreManagerPhoneApp = lazy(() => import('./Store_Manager_App'))
const isPhoneScreen = () => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches

function StoreManagerRequests() {
  return (
    <RequestsBoard
      role="store_manager"
      intro="Approve cash advances the Branch Admin prepared, and leave requests the TAFI Admin certified. Download the signed forms as PDF."
    />
  )
}

function StoreManagerEmployees(props) {
  return <BranchAdminEmployee {...props} readOnly />
}

function StoreManagerTuna(props) {
  return <BranchTunaConsumption {...props} readOnly />
}

const overviewTab = { name: 'Overview', label: 'Overview', component: StoreManagerOverview, icon: Home }
const navigationGroups = [
  {
    id: 'my-info',
    label: 'My Info',
    icon: IdCard,
    items: [
      { name: 'My Summary', label: 'My Summary', component: MySummary, icon: LayoutGrid },
      { name: 'My Profile', label: 'My Profile', component: MyProfile, icon: UserRound },
      { name: 'My Payslip', label: 'My Payslip', component: MyPayslip, icon: Wallet },
      { name: 'My Cash Advance', label: 'My Cash Advance', component: MyCashAdvance, icon: CircleDollarSign },
      { name: 'My Leave', label: 'My Leave', component: MyLeave, icon: CalendarCheck },
    ],
  },
  {
    id: 'approvals',
    label: 'Approvals',
    icon: ClipboardCheck,
    items: [
      { name: 'Requests', label: 'Cash Advance & Leave Requests', component: StoreManagerRequests, icon: ClipboardCheck },
    ],
  },
  {
    id: 'people',
    label: 'Employees',
    icon: Users,
    items: [
      { name: 'Employees', label: 'Employee Information', component: StoreManagerEmployees, icon: Users },
      { name: 'Attendance', label: 'Attendance', component: StoreManagerAttendance, icon: CalendarDays },
    ],
  },
  {
    id: 'stocks',
    label: 'Tuna Stocks',
    icon: Fish,
    items: [
      { name: 'Tuna Consumption', label: 'Weekly Tuna Consumption', component: StoreManagerTuna, icon: Fish },
    ],
  },
]
const tabs = [overviewTab, ...navigationGroups.flatMap((group) => group.items)]

function StoreManagerDashboard() {
  const { signOut } = useAuth()
  const [profile] = useState(() => getWorkspaceProfile())
  const isSessionActive = useRoleSessionExpiry(profile, '/login')
  const [activeTab, setActiveTab] = useSessionStorageState('tafi-store-manager-page', 'Overview', tabs.map((tab) => tab.name))
  const branchName = profile?.branch_name || 'Branch'
  const ActiveComponent = tabs.find((tab) => tab.name === activeTab)?.component ?? StoreManagerOverview

  if (!isSessionActive) return <Navigate to="/login" replace />

  return (
    <WorkspaceShell
      workspaceLabel="Store Manager"
      contextTitle={branchName}
      contextSubtitle={profile?.branch_location}
      person={{ name: profile?.admin_name || 'Store Manager', detail: profile?.admin_email }}
      overview={overviewTab}
      groups={navigationGroups}
      activeName={activeTab}
      onSelect={setActiveTab}
      helpNote={<>Install this page as an app: open the browser menu and choose <strong className="text-slate-200">Install app</strong> or <strong className="text-slate-200">Add to Home screen</strong>.</>}
      onSignOut={signOut}
      signOutInHeader
    >
      <ActiveComponent key={activeTab} branchName={branchName} branchAdmin={profile} onNavigate={setActiveTab} />
    </WorkspaceShell>
  )
}

// Signs in inside /store-manager so the installed Store Manager app never leaves its own scope.
export default function StoreManagerApp() {
  return (
    <QrGate role="store_manager">{(scan) => (
    <DeviceGate
      roles={['store_manager']}
      icon={ClipboardCheck}
      title="Store Manager"
      description="Approve requests and see your branch's employees and today's attendance."
      manifest="/store-manager.webmanifest"
      appTitle="Triton Store Manager"
      submitLabel="Sign in"
      footnote="Your account is created by the Super Admin. Forgot your password? Ask the Super Admin to reset it."
      wrongAccountLabel="Sign out and use a Store Manager account"
      belowSignIn={<ScanQrButton onCode={scan} />}
    >
      {() => (isPhoneScreen()
        ? <Suspense fallback={<p className="p-6 text-sm text-slate-500">Loading…</p>}><StoreManagerPhoneApp /></Suspense>
        : <StoreManagerDashboard />)}
    </DeviceGate>
    )}</QrGate>
  )
}
