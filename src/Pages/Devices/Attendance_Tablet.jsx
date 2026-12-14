import { ScanFace } from 'lucide-react'
import DeviceGate from '../../components/DeviceGate'
import { useAuth } from '../../lib/auth'
import BranchAutomaticFacialAttendance from '../Branch_admin/Branch_automatic_facial_attendance'

// Separate link for the branch tablet: /attendance
// Signed in with an attendance-device account, the session can only reach the attendance
// functions of its own branch (enforced in the database). Branch Admins may also open it.
export default function AttendanceTablet() {
  const { signOut } = useAuth()
  return (
    <DeviceGate
      roles={['attendance_device', 'branch_admin']}
      icon={ScanFace}
      title="Face attendance"
      description="Sign in with this branch's tablet account to start automatic face recognition time-in and time-out."
      manifest="/attendance.webmanifest"
    >
      {(workspace) => (
        <main className="branch-attendance-tablet-page">
          <BranchAutomaticFacialAttendance
            key={workspace.profile.session_token}
            branchAdmin={workspace.profile}
            tabletLayout
            onTabletLogout={signOut}
          />
        </main>
      )}
    </DeviceGate>
  )
}
