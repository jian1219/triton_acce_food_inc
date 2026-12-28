import { ShieldCheck } from 'lucide-react'
import DeviceGate from '../../components/DeviceGate'
import { InstallAppSheet } from '../../components/InstallApp'
import ControlCenter from './Control_Center'

// The Super Admin's phone app (/admin-app): the Control Center's own pages with a phone layout
// (Super_Admin_Phone_Frame), without the TAFI pages and Branches & devices. Unlike the other phone
// apps it keeps the 12-hour sign-in limit: this account controls every other account.
export default function SuperAdminApp() {
  return (
    <DeviceGate
      roles={['super_admin']}
      icon={ShieldCheck}
      title="Super Admin"
      description="Accounts, sign-in, attendance, face enrollment and records from your phone."
      manifest="/super-admin.webmanifest"
      appTitle="Triton Super Admin"
      submitLabel="Sign in"
      footnote="Only the Super Admin account can sign in here."
      wrongAccountLabel="Sign out and use the Super Admin account"
    >
      {() => (
        <>
          <ControlCenter phoneApp />
          <InstallAppSheet name="Triton Super Admin" laterKey="triton-super-admin-install-later" />
        </>
      )}
    </DeviceGate>
  )
}
