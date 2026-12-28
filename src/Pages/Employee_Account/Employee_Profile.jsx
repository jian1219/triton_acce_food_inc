import { useState } from 'react'
import { Briefcase, IdCard, KeyRound, LogOut, PhoneCall, UserRound } from 'lucide-react'
import { Alert, Button, Field, PasswordInput } from '../../components/ui'
import { supabase } from '../../lib/client'
import { formatDate, peso } from '../../lib/workflowApi'
import { isInstalledApp } from '../../lib/nativeApp'
import { InstallAppPanel } from '../../components/InstallApp'
import { Panel, Row } from './employeeUi'
import EmployeeAttendance from './Employee_Attendance'
import PhoneNotifications from '../../components/PhoneNotifications'
import { MySignature } from '../../components/SignaturePad'

function ChangePassword() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState({ tone: 'red', text: '' })

  const submit = async (event) => {
    event.preventDefault()
    if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      return setMessage({ tone: 'red', text: 'Use at least 10 characters with letters and numbers.' })
    }
    if (password !== confirm) return setMessage({ tone: 'red', text: 'The two passwords do not match.' })
    setBusy(true)
    const { error } = await supabase.rpc('app_change_own_password', { p_new_password: password })
    setBusy(false)
    if (error) return setMessage({ tone: 'red', text: error.message })
    setPassword('')
    setConfirm('')
    setMessage({ tone: 'green', text: 'Password changed. Use the new password next time you sign in.' })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="New password" htmlFor="new-password"><PasswordInput id="new-password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" /></Field>
      <Field label="Type it again" htmlFor="confirm-password"><PasswordInput id="confirm-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" /></Field>
      <Alert tone={message.tone}>{message.text}</Alert>
      <Button type="submit" tone="dark" icon={KeyRound} loading={busy} className="w-full">Change password</Button>
    </form>
  )
}

function Titled({ icon: Icon, children }) {
  return (
    <span className="flex items-center gap-3">
      <span className="grid size-9 place-items-center rounded-xl bg-brand-100 text-brand-700"><Icon className="size-5" aria-hidden="true" /></span>
      {children}
    </span>
  )
}

export default function EmployeeProfile({ profile, onSignOut, notifications = false }) {
  return (
    <div className="space-y-4">
      <Panel title={<Titled icon={Briefcase}>Employment</Titled>}>
        <dl className="divide-y divide-slate-100">
          <Row label="Employee ID" value={profile.employee_code} />
          <Row label="Position" value={profile.position} />
          <Row label="Branch" value={profile.branch_name} />
          <Row label="Employment type" value={profile.employment_classification} />
          <Row label="Daily rate" value={profile.daily_rate ? peso(profile.daily_rate) : ''} />
          <Row label="Date hired" value={profile.hire_date ? formatDate(profile.hire_date) : ''} />
          <Row label="Probationary since" value={profile.probationary_start_date ? formatDate(profile.probationary_start_date) : ''} />
          <Row label="Regular since" value={profile.regular_start_date ? formatDate(profile.regular_start_date) : ''} />
        </dl>
      </Panel>

      <div id="attendance" className="scroll-mt-20"><EmployeeAttendance /></div>

      <Panel title={<Titled icon={UserRound}>Personal information</Titled>}>
        <dl className="divide-y divide-slate-100">
          <Row label="Address" value={profile.address} />
          <Row label="Birthday" value={profile.birthday ? formatDate(profile.birthday, { dateStyle: 'long' }) : ''} />
          <Row label="Place of birth" value={profile.place_of_birth} />
          <Row label="Gender" value={profile.gender} />
          <Row label="Civil status" value={profile.civil_status} />
          <Row label="Phone" value={profile.phone} />
          <Row label="Email" value={profile.email} />
        </dl>
      </Panel>

      <Panel title={<Titled icon={IdCard}>Government IDs</Titled>}>
        <dl className="divide-y divide-slate-100">
          <Row label="TIN" value={profile.tin_number} />
          <Row label="SSS" value={profile.sss_number} />
          <Row label="Pag-IBIG" value={profile.pagibig_number} />
          <Row label="PhilHealth" value={profile.philhealth_number} />
        </dl>
      </Panel>

      <Panel title={<Titled icon={PhoneCall}>Emergency contact</Titled>}>
        <dl className="divide-y divide-slate-100">
          <Row label="Name" value={profile.emergency_contact_name} />
          <Row label="Number" value={profile.emergency_contact_number} />
          <Row label="Relationship" value={profile.emergency_contact_relationship} />
        </dl>
        <p className="mt-2 text-xs text-slate-500">Something wrong? Ask your Branch Admin to update your record.</p>
      </Panel>

      {!isInstalledApp() && <Panel title="Install the app"><InstallAppPanel /></Panel>}

      {notifications && <Panel title="Phone notifications"><PhoneNotifications /></Panel>}
      <Panel title="My signature"><MySignature /></Panel>
      <Panel title="Password">
        <p className="mb-3 text-xs text-slate-500">Signed in as {profile.account_email}</p>
        <ChangePassword />
      </Panel>

      {/* The Store Manager dashboard has Sign out in its top bar, so it passes no onSignOut. */}
      {onSignOut && <Button tone="subtle" icon={LogOut} className="w-full" onClick={onSignOut}>Sign out</Button>}
    </div>
  )
}
