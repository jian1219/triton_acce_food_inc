import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, FullScreenLoader, RequireRole } from './lib/auth'
import { ConfirmationProvider } from './lib/ConfirmationProvider'
import Portal from './Pages/Portal'
import Login from './Pages/Login'
import AppUpdater from './components/AppUpdater'

// Workspaces load on demand, so the login screen and the device screens stay small and fast.
const ControlCenter = lazy(() => import('./Pages/Super_Admin/Control_Center'))
const TafiDashboard = lazy(() => import('./Pages/TAFI_Admin/TAFI_Dashboard'))
const BranchAdminDashboard = lazy(() => import('./Pages/Branch_admin/Branch_admin_dashboard'))
const AccountantDashboard = lazy(() => import('./Pages/Accountant/Accountant_Dashboard'))
const GuestDashboard = lazy(() => import('./Pages/Owner/Guest_Dashboard'))
const AttendanceTablet = lazy(() => import('./Pages/Devices/Attendance_Tablet'))
const PhoneScanner = lazy(() => import('./Pages/Devices/Phone_Scanner'))
const StoreManagerDashboard = lazy(() => import('./Pages/Store_Manager/Store_Manager_Dashboard'))
const EmployeeApp = lazy(() => import('./Pages/Employee_Account/Employee_App'))
const BranchAdminApp = lazy(() => import('./Pages/Branch_Admin_App/Branch_Admin_App'))
const TafiAdminApp = lazy(() => import('./Pages/TAFI_Admin_App/TAFI_Admin_App'))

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
