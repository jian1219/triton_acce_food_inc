import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, FullScreenLoader, RequireRole } from './lib/auth'
import { ConfirmationProvider } from './lib/ConfirmationProvider'
import Portal from './Pages/Portal'
import Login from './Pages/Login'
import AppUpdater from './components/AppUpdater'

// Workspaces load on demand, so the login screen and the device screens stay small and fast.
const load = {
  control: () => import('./Pages/Super_Admin/Control_Center'),
  tafi: () => import('./Pages/TAFI_Admin/TAFI_Dashboard'),
  branchAdmin: () => import('./Pages/Branch_admin/Branch_admin_dashboard'),
  accountant: () => import('./Pages/Accountant/Accountant_Dashboard'),
  guest: () => import('./Pages/Owner/Guest_Dashboard'),
  attendance: () => import('./Pages/Devices/Attendance_Tablet'),
  scanner: () => import('./Pages/Devices/Phone_Scanner'),
  storeManager: () => import('./Pages/Store_Manager/Store_Manager_Dashboard'),
  employee: () => import('./Pages/Employee_Account/Employee_App'),
  branchApp: () => import('./Pages/Branch_Admin_App/Branch_Admin_App'),
  tafiApp: () => import('./Pages/TAFI_Admin_App/TAFI_Admin_App'),
  superAdminApp: () => import('./Pages/Super_Admin/Super_Admin_App'),
  accountantApp: () => import('./Pages/Accountant_App/Accountant_App'),
}
const ControlCenter = lazy(load.control)
const TafiDashboard = lazy(load.tafi)
const BranchAdminDashboard = lazy(load.branchAdmin)
const AccountantDashboard = lazy(load.accountant)
const GuestDashboard = lazy(load.guest)
const AttendanceTablet = lazy(load.attendance)
const PhoneScanner = lazy(load.scanner)
const StoreManagerDashboard = lazy(load.storeManager)
const EmployeeApp = lazy(load.employee)
const BranchAdminApp = lazy(load.branchApp)
const TafiAdminApp = lazy(load.tafiApp)
const SuperAdminApp = lazy(load.superAdminApp)
const AccountantApp = lazy(load.accountantApp)

// The page being opened starts downloading now, before React draws anything, so a refresh
// reaches it sooner (the lazy() above then gets the same, already loading, module).
const loadForPath = {
  '/control': load.control, '/tafi-dashboard': load.tafi, '/branch-admin-dashboard': load.branchAdmin,
  '/accountant-dashboard': load.accountant, '/guest-dashboard': load.guest, '/attendance': load.attendance,
  '/scanner': load.scanner, '/store-manager': load.storeManager, '/employee': load.employee,
  '/branch-app': load.branchApp, '/tafi-app': load.tafiApp, '/admin-app': load.superAdminApp,
  '/accountant-app': load.accountantApp,
}
// eslint-disable-next-line react-refresh/only-export-components
export const routeReady = (loadForPath[window.location.pathname.replace(/\/+$/, '')]?.() ?? Promise.resolve()).catch(() => {})

// Addresses used by tafi_system. They keep working and lead to the new secure sign-in.
const retiredLoginPaths = [
  '/accountant-login', '/tafi-admin-login', '/branch-admin-login', '/guest-login', '/super-admin-login',
]

function FacesTabRedirect() {
  window.sessionStorage.setItem('tafi-admin-app-tab', 'faces')
  return <Navigate to="/tafi-app" replace />
}

function App() {
  return (
    <AuthProvider>
      <ConfirmationProvider>
        <BrowserRouter>
          <Suspense fallback={<FullScreenLoader label="Loading workspace…" />}>
            <Routes>
              <Route path="/" element={<Portal />} />
              <Route path="/login" element={<Login />} />

              <Route path="/control" element={<RequireRole roles={['super_admin']}><ControlCenter /></RequireRole>} />
              <Route path="/tafi-dashboard" element={<TafiDashboard />} />
              <Route path="/branch-admin-dashboard" element={<RequireRole roles={['branch_admin']}><BranchAdminDashboard /></RequireRole>} />
              <Route path="/accountant-dashboard" element={<RequireRole roles={['accountant']}><AccountantDashboard /></RequireRole>} />
              <Route path="/guest-dashboard" element={<RequireRole roles={['owner']}><GuestDashboard /></RequireRole>} />
              <Route path="/store-manager" element={<StoreManagerDashboard />} />

              {/* Device links: each has its own sign-in screen. */}
              <Route path="/attendance" element={<AttendanceTablet />} />
              <Route path="/scanner" element={<PhoneScanner />} />
              <Route path="/employee" element={<EmployeeApp />} />
              <Route path="/branch-app" element={<BranchAdminApp />} />
              <Route path="/tafi-app" element={<TafiAdminApp />} />
              <Route path="/admin-app" element={<SuperAdminApp />} />
              <Route path="/accountant-app" element={<AccountantApp />} />
              {/* The separate Face Enroll app is now the "Faces" tab of the TAFI Admin app. */}
              <Route path="/enroll" element={<FacesTabRedirect />} />

              {retiredLoginPaths.map((path) => (
                <Route key={path} path={path} element={<Navigate to="/login" replace />} />
              ))}
              <Route path="/super-admin-dashboard" element={<Navigate to="/control" replace />} />
              <Route path="/branch-attendance-tablet" element={<Navigate to="/attendance" replace />} />
              <Route path="/branch-attendance-tablet-login" element={<Navigate to="/attendance" replace />} />
              <Route path="/counter-scanner-login" element={<Navigate to="/scanner" replace />} />
              <Route path="/counter-scanner-dashboard" element={<Navigate to="/scanner" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
          <AppUpdater />
        </BrowserRouter>
      </ConfirmationProvider>
    </AuthProvider>
  )
}

export default App
