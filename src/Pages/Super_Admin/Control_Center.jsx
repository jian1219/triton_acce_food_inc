import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity, BadgeCheck, ChevronDown, Building2, CalendarCheck, Calculator, Camera, Check, CircleDollarSign, Clock3, Copy, Crown, History, IdCard, KeyRound, LayoutDashboard, LogOut,
  Menu, MonitorSmartphone, PanelLeft, PanelRight, Smartphone, Pencil, Plus, Power, QrCode, RefreshCw, ScanBarcode, ScanFace, Search, ShieldCheck, Store, UserCheck, Images,
  Trash2, UserRound, Users, Wallet, Wand2, X,
} from 'lucide-react'
import {
  Alert, Badge, BrandMark, Button, Card, EmptyState, Field, Input, Modal, PasswordInput, Select, cx,
  formatDateTime, timeAgo,
} from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { controlApi, generatePassword, passwordProblem } from '../../lib/controlApi'
import { ROLE_LABEL } from '../../lib/session'
import AttendanceScans from './Attendance_Scans'
import RemoteEnrollment from './Remote_Enrollment'
import EnrolledFaces from './Enrolled_Faces'
import CameraPhotos from './Camera_Photos'
import BulkEmployeeAccounts from './Bulk_Employee_Accounts'
import LoginQrCodes from './Login_QR_Codes'
import PhoneAttendance from './Phone_Attendance'
import ShiftSchedules from './Shift_Schedules'
import AssignShifts from './Assign_Shifts'
import { ShiftUnlockNotice } from './Shift_Lock'
import { BranchSection, TafiSection, TafiSideNav, isBranchSection, isTafiSection, tafiSideTitle } from './Tafi_Side'
import ManagerFaceEnroll from './Manager_Face_Enroll'
import PhoneFrame from './Super_Admin_Phone_Frame'
import WorkspacePages from './Workspace_Pages'
import { readableSection } from '../../lib/workspaceSections'
import InventoryEditor from './Inventory_Editor'

// The Super Admin's own employee record, the same pages as the employee phone app.
const MyInfo = lazy(() => import('../Store_Manager/Store_Manager_My_Info'))

const ROLE_META = {
  super_admin: { icon: Crown, tone: 'violet' },
  tafi_admin: { icon: Building2, tone: 'blue' },
  branch_admin: { icon: Store, tone: 'green' },
  store_manager: { icon: BadgeCheck, tone: 'green' },
  employee: { icon: IdCard, tone: 'slate' },
  accountant: { icon: Calculator, tone: 'amber' },
  owner: { icon: UserRound, tone: 'slate' },
  attendance_device: { icon: ScanFace, tone: 'blue' },
  scanner_device: { icon: ScanBarcode, tone: 'amber' },
}
const PEOPLE_ROLES = ['tafi_admin', 'branch_admin', 'store_manager', 'accountant', 'owner', 'super_admin', 'employee']
const DEVICE_ROLES = ['attendance_device', 'scanner_device']
// Employee accounts take their branch from the employee record, so they are not listed here.
const BRANCH_ROLES = ['branch_admin', 'store_manager', ...DEVICE_ROLES]
const ROLE_LINK = { attendance_device: '/attendance', scanner_device: '/scanner', employee: '/employee', store_manager: '/login' }

// The sidebar: Overview, then groups of related pages that fold open and shut.
const NAV_GROUPS = [
  { id: 'overview', items: [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }] },
  {
    id: 'people', label: 'People & sign-in', icon: Users,
    items: [
      { id: 'accounts', label: 'People & access', icon: Users },
      { id: 'qr', label: 'QR sign-in', icon: QrCode },
      { id: 'sessions', label: 'Active sessions', icon: Activity },
      { id: 'workspace-pages', label: 'Workspace pages', icon: PanelLeft },
    ],
  },
  {
    id: 'branches', label: 'Branches & devices', icon: Store,
    items: [
      { id: 'branches', label: 'Branches', icon: Store },
      { id: 'devices', label: 'Devices', icon: MonitorSmartphone },
    ],
  },
  {
    id: 'attendance', label: 'Attendance', icon: Clock3,
    items: [
      { id: 'scans', label: 'Attendance scans', icon: Camera },
      { id: 'phone-attendance', label: 'Phone attendance', icon: Smartphone },
      { id: 'assign-shifts', label: 'Assign shift', icon: UserCheck },
      { id: 'shifts', label: 'Shift schedules', icon: Clock3 },
    ],
  },
  {
    id: 'faces', label: 'Face enrollment', icon: ScanFace,
    items: [
      { id: 'faces', label: 'Enrolled faces', icon: UserCheck },
      { id: 'enroll', label: 'Remote enrollment', icon: ScanFace },
      { id: 'manager-enroll', label: 'Manager enrollment', icon: ScanFace },
    ],
  },
  {
    id: 'records', label: 'Records', icon: History,
    items: [
      { id: 'photos', label: 'Camera photos', icon: Images },
      { id: 'audit', label: 'Audit log', icon: History },
    ],
  },
  {
    id: 'my-info', label: 'My Info', icon: IdCard,
    items: [
      { id: 'my-summary', label: 'My Summary', icon: IdCard },
      { id: 'my-payslip', label: 'My Payslip', icon: Wallet },
      { id: 'my-cash-advance', label: 'My Cash Advance', icon: CircleDollarSign },
      { id: 'my-leave', label: 'My Leave', icon: CalendarCheck },
      { id: 'my-profile', label: 'My Profile', icon: UserRound },
    ],
  },
]
// Employee app page -> Control Center section
const MY_INFO_PAGES = { home: 'my-summary', payslip: 'my-payslip', cash: 'my-cash-advance', leave: 'my-leave', profile: 'my-profile' }
const NAV = NAV_GROUPS.flatMap((group) => group.items)
const groupOf = (section) => NAV_GROUPS.find((group) => group.items.some((item) => item.id === section))?.id

const AUDIT_LABEL = {
  sign_in: 'Signed in', sign_out: 'Signed out', account_created: 'Account created', account_updated: 'Account updated',
  account_disabled: 'Account disabled', account_enabled: 'Account enabled', password_reset: 'Password reset',
  password_changed: 'Password changed', sessions_revoked: 'Signed out everywhere', branch_created: 'Branch created',
  branch_updated: 'Branch updated', store_wifi_rule_set: 'Store WiFi rule changed', store_wifi_added: 'Store WiFi added', store_wifi_removed: 'Store WiFi removed', workspace_page_hidden: 'Hidden in workspace', workspace_page_shown: 'Shown again in workspace', account_deleted: 'Account deleted',
  facial_punch_deleted: 'Attendance scan deleted', employee_timed_out: 'Employee timed out by Super Admin', day_shift_changed: 'Shift of a day changed', branch_stock_requested: 'Stock requested for a branch', branch_delivery_confirmed: 'Delivery confirmed for a branch', delivery_date_changed: 'Delivery date changed', stock_received_date_changed: 'Stock received date changed', face_enrollment_requested: 'Face enrollment sent to tablet',
  face_enrollment_cancelled: 'Face enrollment cancelled', face_enrollment_deleted: 'Face enrollment deleted',
  login_code_created: 'QR sign-in code made', login_code_used: 'Signed in with QR code', login_code_revoked: 'QR sign-in code cancelled', face_enrolled_by_phone: 'Face enrolled with the phone app', camera_photo_deleted: 'Camera photo deleted', tablet_unlocked_by_qr: 'Attendance tablet unlocked by QR', phone_face_attendance: 'Face attendance from phone', phone_face_attendance_set: 'Phone attendance hours changed', attendance_shift_added: 'Shift added', attendance_shift_changed: 'Shift times changed', attendance_shift_removed: 'Shift removed', attendance_shifts_copied: 'Shifts copied to all branches', assigned_shift_changed: 'Assigned shift changed', assigned_shifts_unlocked: 'Assigned shifts unlocked', assigned_shifts_locked: 'Assigned shifts locked', assigned_shifts_unlock_denied: 'Shift unlock not approved', attendance_time_accepted: 'Time request accepted', attendance_time_rejected: 'Time request rejected', attendance_scan_rules_changed: 'Scan time rules changed', manager_face_enroll_set: 'Manager face enrollment turned on/off',
  inventory_item_updated: 'Inventory item edited', tafi_stock_levels_updated: 'TAFI stock levels edited',
  tafi_barcode_count_corrected: 'TAFI barcode count corrected', tafi_stock_batch_updated: 'TAFI stock batch edited',
  branch_inventory_updated: 'Branch inventory edited',
}

function RoleBadge({ role }) {
  const meta = ROLE_META[role] ?? ROLE_META.owner
  const Icon = meta.icon
  return <Badge tone={meta.tone}><Icon className="size-3" aria-hidden="true" />{ROLE_LABEL[role] ?? role}</Badge>
}

function StatusDot({ active }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 text-xs font-medium', active ? 'text-emerald-700' : 'text-rose-600')}>
      <span className={cx('size-1.5 rounded-full', active ? 'bg-emerald-500' : 'bg-rose-500')} />
      {active ? 'Active' : 'Disabled'}
    </span>
  )
}

function describeDevice(userAgent) {
  if (!userAgent) return 'Unknown device'
  const os = /Android/i.test(userAgent) ? 'Android' : /iPhone|iPad/i.test(userAgent) ? 'iOS' : /Windows/i.test(userAgent) ? 'Windows' : /Mac OS/i.test(userAgent) ? 'macOS' : 'Other'
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /Chrome\//.test(userAgent) ? 'Chrome' : /Firefox\//.test(userAgent) ? 'Firefox' : /Safari\//.test(userAgent) ? 'Safari' : 'Browser'
  return `${browser} on ${os}`
}

// ---------------------------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------------------------

function AccountModal({ open, mode, account, presetRole, presetBranchId, branches, onClose, onSaved }) {
  const editing = mode === 'edit'
  const [form, setForm] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState(null)
  const [employees, setEmployees] = useState(null)
  const [employeeQuery, setEmployeeQuery] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    setCreated(null)
    setEmployeeQuery('')
    setEmployees(null) // an account deleted since the last time frees its employee
    setForm(editing
      ? { role: account.role, fullName: account.full_name, email: account.email, branchId: account.branch_id ?? '', employeeId: undefined, password: '' }
      : { role: presetRole ?? 'tafi_admin', fullName: '', email: '', branchId: presetBranchId ?? branches[0]?.branch_id ?? '', employeeId: '', password: generatePassword() })
  }, [open, editing, account, presetRole, presetBranchId, branches])

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }))
  const needsBranch = BRANCH_ROLES.includes(form.role)
  const isDevice = DEVICE_ROLES.includes(form.role)
  const isEmployee = form.role === 'employee'
  const isStoreManager = form.role === 'store_manager'
  const isBranchAdmin = form.role === 'branch_admin'
  const isTafiAdmin = form.role === 'tafi_admin'
  const isAccountant = form.role === 'accountant'
  const isSuperAdmin = form.role === 'super_admin'
  // Employee accounts must pick an employee; Store Manager, Branch Admin, TAFI Admin, Accountant and Super Admin accounts may (it gives them "My Info").
  const canLinkEmployee = isStoreManager || isBranchAdmin || isTafiAdmin || isAccountant || isSuperAdmin
  const showEmployeePicker = (isEmployee && !editing) || canLinkEmployee

  // Employee list for the picker, loaded the first time it is needed.
  useEffect(() => {
    if (!open || !showEmployeePicker || employees) return
    let cancelled = false
    controlApi.listEmployees()
      .then((rows) => { if (!cancelled) setEmployees(rows ?? []) })
      .catch((err) => { if (!cancelled) { setEmployees([]); setError(err.message) } })
    return () => { cancelled = true }
  }, [open, showEmployeePicker, employees])

  // The employee this account is linked to already (editing a Store Manager).
  const linkedEmployeeId = editing
    ? (employees ?? []).find((e) => e.account_user_id === account?.auth_user_id)?.employee_id ?? ''
    : ''
  const selectedEmployeeId = form.employeeId ?? linkedEmployeeId

  const availableEmployees = useMemo(() => {
    const q = employeeQuery.trim().toLowerCase()
    return (employees ?? [])
      .filter((e) => (!e.account_user_id || e.employee_id === selectedEmployeeId) && e.employment_status === 'active')
      .filter((e) => e.employee_id === selectedEmployeeId || !q || `${e.employee_name} ${e.employee_code ?? ''} ${e.branch_name}`.toLowerCase().includes(q))
  }, [employees, employeeQuery, selectedEmployeeId])

  const pickEmployee = (event) => {
    const chosen = (employees ?? []).find((e) => e.employee_id === event.target.value)
    setForm((f) => ({
      ...f,
      employeeId: event.target.value,
      // Fill the details from the employee list; editing keeps the sign-in email unless it is empty.
      fullName: chosen?.employee_name ?? f.fullName,
      email: editing ? f.email || chosen?.employee_email || '' : chosen?.employee_email || f.email,
      branchId: canLinkEmployee && needsBranch && chosen && !editing ? chosen.branch_id : f.branchId,
    }))
  }

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (!editing) {
      const problem = passwordProblem(form.password)
      if (problem) return setError(`Password: ${problem}`)
    }
    if (needsBranch && !form.branchId) return setError('Choose a branch.')
    if (!editing && isEmployee && !form.employeeId) return setError('Choose the employee this account belongs to.')
    setBusy(true)
    try {
      if (editing) {
        await controlApi.updateAccount({ userId: account.auth_user_id, ...form })
        if (canLinkEmployee && form.employeeId !== undefined && form.employeeId !== linkedEmployeeId) {
          await controlApi.linkEmployee(account.auth_user_id, form.employeeId || null)
          setEmployees(null)
        }
        onSaved('Account updated.')
        onClose()
      } else {
        await controlApi.createAccount(form)
        setCreated({ email: form.email.trim().toLowerCase(), password: form.password, role: form.role })
        if (form.employeeId) setEmployees(null)
        onSaved(null)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (created) {
    const link = ROLE_LINK[created.role] ?? '/login'
    return (
      <Modal open={open} onClose={onClose} title="Account ready" description="Share these sign-in details privately. The password is not shown again."
        footer={<Button onClick={onClose}>Done</Button>}>
        <CredentialCard rows={[['Sign-in link', `${window.location.origin}${link}`], ['Email', created.email], ['Password', created.password]]} />
        {created.role === 'store_manager' && (
          <p className="mt-3 text-xs text-slate-500">They sign in at this link and open the Store Manager dashboard. If you linked their employee record, their profile, payslip, cash advance and leave are under "My Info", so they do not need a separate employee account.</p>
        )}
        {created.role === 'branch_admin' && (
          <p className="mt-3 text-xs text-slate-500">On a phone the sign-in opens the Branch Admin app. If you linked their employee record, its "Me" tab has their own profile, payslip, cash advance and leave, so they do not need a separate employee account.</p>
        )}
        {created.role === 'tafi_admin' && (
          <p className="mt-3 text-xs text-slate-500">On a phone the sign-in opens the TAFI Admin app (requests, royalty receipts). If you linked their employee record, its "Me" tab has their own profile, payslip, cash advance and leave.</p>
        )}
        {created.role === 'accountant' && (
          <p className="mt-3 text-xs text-slate-500">They sign in at this link and open the Accountant dashboard; on a phone it opens the Accountant app. If you linked their employee record, their own profile, payslip, cash advance and leave are under "My Info" ("Me" in the phone app).</p>
        )}
        {created.role === 'owner' && (
          <p className="mt-3 text-xs text-slate-500">They sign in at this link and open the Owner dashboard: every TAFI Admin page for all branches, for viewing only. They cannot add, edit or delete anything. The one thing they decide is the last step of leave requests.</p>
        )}
        {created.role === 'super_admin' && (
          <p className="mt-3 text-xs text-slate-500">They sign in at this link and open the Control Center. If you linked their employee record, their own profile, payslip, cash advance and leave are under "My Info".</p>
        )}
        {created.role === 'employee' && (
          <p className="mt-3 text-xs text-slate-500">Open the link on the employee's phone, sign in, then use "Add to Home screen" to install the app. They can change the password in their Profile tab.</p>
        )}
      </Modal>
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit account' : isDevice ? 'Add device' : isEmployee ? 'Add employee app account' : 'Add person'}
      description={editing ? `${ROLE_LABEL[form.role] ?? ''} account` : 'They sign in with this email and password.'}
      footer={<>
        <Button tone="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="account-form" loading={busy}>{editing ? 'Save changes' : 'Create account'}</Button>
      </>}
    >
      <form id="account-form" onSubmit={submit} className="space-y-4">
        <Alert>{error}</Alert>
        {!editing && (
          <Field label="Role" htmlFor="acc-role">
            <Select id="acc-role" value={form.role ?? ''} onChange={set('role')}>
              <optgroup label="People">
                {PEOPLE_ROLES.filter((r) => r !== 'employee').map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </optgroup>
              <optgroup label="Employee app">
                <option value="employee">{ROLE_LABEL.employee}</option>
              </optgroup>
              <optgroup label="Devices">
                {DEVICE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </optgroup>
            </Select>
          </Field>
        )}
        {showEmployeePicker && (
          <Field
            label={isStoreManager ? 'Store Manager (from the employee list)' : isBranchAdmin ? 'Branch Admin (from the employee list)' : isTafiAdmin ? 'TAFI Admin (from the employee list)' : isAccountant ? 'Accountant (from the employee list)' : isSuperAdmin ? 'Super Admin (from the employee list)' : 'Employee'}
            htmlFor="acc-employee"
            hint={isStoreManager
              ? 'Pick the manager to fill in the name, email and branch. Linking gives them their own profile, payslip, cash advance and leave in the Store Manager dashboard. Only active employees without an account are listed.'
              : isBranchAdmin
                ? 'Optional. Linking gives the Branch Admin their own profile, payslip, cash advance and leave in the "Me" tab of the phone app. Only active employees without an account are listed.'
                : isTafiAdmin
                  ? 'Optional. Linking gives the TAFI Admin their own profile, payslip, cash advance and leave in the "Me" tab of the phone app. Only active employees without an account are listed.'
                  : isAccountant
                    ? 'Optional. Linking gives the Accountant their own profile, payslip, cash advance and leave under "My Info" in the Accountant dashboard. Only active employees without an account are listed.'
                    : isSuperAdmin
                      ? 'Optional. Linking gives the Super Admin their own profile, payslip, cash advance and leave under "My Info" in the Control Center. Only active employees without an account are listed.'
                : 'Only active employees without an app account are listed. Branch follows the employee record.'}
          >
            <Input value={employeeQuery} onChange={(e) => setEmployeeQuery(e.target.value)} placeholder="Search name, code or branch" className="mb-2" aria-label="Search employees" />
            <Select id="acc-employee" value={selectedEmployeeId} onChange={pickEmployee} required={isEmployee}>
              <option value="">{employees === null ? 'Loading employees...' : canLinkEmployee ? 'Not linked to an employee' : availableEmployees.length ? 'Choose an employee' : 'No employees without an account'}</option>
              {availableEmployees.map((e) => (
                <option key={e.employee_id} value={e.employee_id}>{e.employee_name}{e.employee_code ? ` (${e.employee_code})` : ''} · {e.branch_name}</option>
              ))}
            </Select>
            {canLinkEmployee && employees !== null && !selectedEmployeeId && availableEmployees.length === 0 && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
                {employeeQuery.trim() ? 'No free employee matches your search.' : 'Every active employee already has an account.'} An
                employee can have one account only: to link someone who has an Employee app account, delete that account first
                (attendance, payslips, leave and cash advances stay; signatures made with it on past requests are removed), then come back here.
              </p>
            )}
          </Field>
        )}
        <Field label={isDevice ? 'Device name' : 'Full name'} htmlFor="acc-name" hint={isDevice ? 'For example: Gingoog front-desk tablet' : undefined}>
          <Input id="acc-name" required value={form.fullName ?? ''} onChange={set('fullName')} />
        </Field>
        <Field label="Email (used to sign in)" htmlFor="acc-email" hint={isDevice ? 'Any unique address, e.g. gingoog.tablet@tritonacce.com' : undefined}>
          <Input id="acc-email" type="email" required value={form.email ?? ''} onChange={set('email')} />
        </Field>
        {needsBranch && (
          <Field label="Branch" htmlFor="acc-branch">
            <Select id="acc-branch" value={form.branchId ?? ''} onChange={set('branchId')} required>
              {branches.length === 0 && <option value="">Create a branch first</option>}
              {branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
            </Select>
          </Field>
        )}
        {!editing && (
          <Field label="Password" htmlFor="acc-password" hint="A strong password was generated. You can change it.">
            <div className="flex gap-2">
              <div className="flex-1"><PasswordInput id="acc-password" value={form.password ?? ''} onChange={set('password')} /></div>
              <Button tone="subtle" icon={Wand2} onClick={() => setForm((f) => ({ ...f, password: generatePassword() }))} aria-label="Generate password" />
            </div>
          </Field>
        )}
        {isDevice && (
          <Alert tone="amber">
            {form.role === 'attendance_device'
              ? 'This login can only run face attendance for its branch. It cannot open payroll, sales or inventory.'
              : 'This login can only scan stock in and out for its branch. It cannot see employees, payroll or sales.'}
          </Alert>
        )}
      </form>
    </Modal>
  )
}

function CredentialCard({ rows }) {
  const [copied, setCopied] = useState('')
  const copy = async (label, value) => {
    await navigator.clipboard.writeText(value)
    setCopied(label)
    window.setTimeout(() => setCopied(''), 1500)
  }
  return (
    <dl className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="truncate font-mono text-sm text-slate-900">{value}</dd>
          </div>
          <Button tone="ghost" className="px-2" icon={copied === label ? Check : Copy} onClick={() => copy(label, value)} aria-label={`Copy ${label}`} />
        </div>
      ))}
    </dl>
  )
}

function ResetPasswordModal({ account, onClose, onSaved }) {
  const [password, setPassword] = useState(() => generatePassword())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    const problem = passwordProblem(password)
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    try {
      await controlApi.resetPassword(account.auth_user_id, password)
      setDone(true)
      onSaved(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={Boolean(account)}
      onClose={onClose}
      title={done ? 'Password changed' : 'Reset password'}
      description={done ? 'They were signed out everywhere and must use the new password.' : `${account?.full_name} · ${account?.email}`}
      footer={done
        ? <Button onClick={onClose}>Done</Button>
        : <><Button tone="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="reset-form" loading={busy}>Set new password</Button></>}
    >
      {done ? (
        <CredentialCard rows={[['Email', account.email], ['New password', password]]} />
      ) : (
        <form id="reset-form" onSubmit={submit} className="space-y-4">
          <Alert>{error}</Alert>
          <Field label="New password" htmlFor="reset-password" hint="At least 10 characters with letters and numbers.">
            <div className="flex gap-2">
              <div className="flex-1"><PasswordInput id="reset-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
              <Button tone="subtle" icon={Wand2} onClick={() => setPassword(generatePassword())} aria-label="Generate password" />
            </div>
          </Field>
        </form>
      )}
    </Modal>
  )
}

// Who runs a branch: its Branch Admins and Store Managers, shown on the Branches cards.
// Tapping a person opens their account to edit.
function BranchTeam({ team, onEdit }) {
  const groups = [
    { role: 'branch_admin', label: 'Branch Admin', icon: Store },
    { role: 'store_manager', label: 'Store Manager', icon: BadgeCheck },
  ]
  return (
    <dl className="mt-4 space-y-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
      {groups.map(({ role, label, icon: Icon }) => {
        const people = team?.[role] ?? []
        return (
          <div key={role}>
            <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <Icon className="size-3.5" aria-hidden="true" /> {label}{people.length > 1 ? 's' : ''}
            </dt>
            {people.length === 0 ? (
              <dd className="mt-1 text-sm text-rose-600">None assigned yet</dd>
            ) : people.map((person) => (
              <dd key={person.auth_user_id} className="mt-1">
                <button type="button" onClick={() => onEdit(person)} title="Edit account"
                  className="group flex w-full min-w-0 items-center gap-2 rounded-lg px-1 py-0.5 text-left hover:bg-white">
                  <span className={cx('grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-bold',
                    person.is_active ? 'bg-slate-900 text-amber-400' : 'bg-slate-200 text-slate-500')}>
                    {person.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cx('block truncate text-sm font-medium', person.is_active ? 'text-slate-900' : 'text-slate-400 line-through')}>
                      {person.full_name}
                    </span>
                    <span className="block truncate text-xs text-slate-500">{person.email}</span>
                  </span>
                  {!person.is_active && <Badge tone="slate">Disabled</Badge>}
                  <Pencil className="size-3.5 shrink-0 text-slate-300 opacity-0 transition group-hover:opacity-100" aria-hidden="true" />
                </button>
              </dd>
            ))}
          </div>
        )
      })}
    </dl>
  )
}

function BranchModal({ open, branch, onClose, onSaved }) {
  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setName(branch?.branch_name ?? '')
    setLocation(branch?.branch_location ?? '')
    setError('')
  }, [open, branch])

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await controlApi.saveBranch({ branchId: branch?.branch_id, name, location })
      onSaved(branch ? 'Branch updated.' : 'Branch created. Add its Branch Admin next.')
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={branch ? 'Edit branch' : 'Add branch'}
      footer={<><Button tone="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="branch-form" loading={busy}>Save branch</Button></>}>
      <form id="branch-form" onSubmit={submit} className="space-y-4">
        <Alert>{error}</Alert>
        <Field label="Branch name" htmlFor="branch-name"><Input id="branch-name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Location" htmlFor="branch-location"><Input id="branch-location" value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
      </form>
    </Modal>
  )
}

function ConfirmModal({ request, onClose }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [typed, setTyped] = useState('')
  useEffect(() => { setError(''); setTyped('') }, [request])
  if (!request) return null
  // Some actions (like delete) ask the Super Admin to type a word first.
  const blocked = Boolean(request.confirmText) && typed.trim().toUpperCase() !== request.confirmText
  const run = async () => {
    setBusy(true)
    setError('')
    try {
      await request.action()
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open title={request.title} description={request.description} onClose={onClose}
      footer={<><Button tone="ghost" onClick={onClose}>Cancel</Button><Button tone={request.tone ?? 'danger'} loading={busy} disabled={blocked} onClick={run}>{request.confirmLabel}</Button></>}>
      <Alert>{error}</Alert>
      {!error && <p className="text-sm text-slate-600">{request.body}</p>}
      {request.confirmText && (
        <div className="mt-4">
          <Field label={`Type ${request.confirmText} to confirm`} htmlFor="confirm-text">
            <Input id="confirm-text" value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" autoFocus />
          </Field>
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------------------------

function StatCard({ icon: Icon, label, value, sub }) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <span className="grid size-9 place-items-center rounded-xl bg-slate-900 text-amber-400"><Icon className="size-4" aria-hidden="true" /></span>
      </div>
      <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">{value ?? '—'}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </Card>
  )
}

function Overview({ overview, accounts, audit, onNavigate }) {
  const byRole = overview?.accounts ?? {}
  const people = PEOPLE_ROLES.reduce((sum, r) => sum + (byRole[r]?.total ?? 0), 0)
  const devices = DEVICE_ROLES.reduce((sum, r) => sum + (byRole[r]?.total ?? 0), 0)
  const disabled = accounts.filter((a) => !a.is_active).length

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard icon={Users} label="People" value={people} sub={`${disabled} disabled account${disabled === 1 ? '' : 's'}`} />
        <StatCard icon={Store} label="Branches" value={overview?.branches} />
        <StatCard icon={MonitorSmartphone} label="Devices" value={devices} sub="Tablets and scanner phones" />
        <StatCard icon={Activity} label="Signed in now" value={overview?.active_sessions} sub={`${overview?.sign_ins_today ?? 0} sign-ins today`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h3 className="font-semibold text-slate-900">Access by role</h3>
            <Button tone="ghost" onClick={() => onNavigate('accounts')}>Manage</Button>
          </div>
          <ul className="divide-y divide-slate-100">
            {[...PEOPLE_ROLES, ...DEVICE_ROLES].map((role) => {
              const stats = byRole[role] ?? { total: 0, active: 0 }
              const pct = stats.total ? Math.round((stats.active / stats.total) * 100) : 0
              return (
                <li key={role} className="flex items-center gap-4 px-5 py-3">
                  <div className="w-36 sm:w-44"><RoleBadge role={role} /></div>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="w-24 text-right text-sm tabular-nums text-slate-600">{stats.active}/{stats.total} active</p>
                </li>
              )
            })}
          </ul>
        </Card>

        <Card>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h3 className="font-semibold text-slate-900">Recent activity</h3>
            <Button tone="ghost" onClick={() => onNavigate('audit')}>View all</Button>
          </div>
          {audit.length === 0 ? <EmptyState icon={History} title="No activity yet" /> : (
            <ul className="divide-y divide-slate-100">
              {audit.slice(0, 8).map((entry) => (
                <li key={entry.id} className="px-5 py-3">
                  <p className="text-sm text-slate-900"><span className="font-medium">{AUDIT_LABEL[entry.action] ?? entry.action}</span>{entry.target_label && <span className="text-slate-500"> · {readableSection(entry.target_label)}</span>}</p>
                  <p className="text-xs text-slate-500">{entry.actor_email ?? 'System'} · {timeAgo(entry.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

// Store Manager / Branch Admin / TAFI Admin / Accountant / Super Admin "My Info" (own profile, payslip, cash advance, leave) is on when the account is linked to an employee.
function MyInfoStatus({ account, linkedEmployee, onEdit }) {
  if (!['store_manager', 'branch_admin', 'tafi_admin', 'accountant', 'super_admin'].includes(account.role)) return null
  return linkedEmployee ? (
    <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
      <Check className="size-3" aria-hidden="true" /> My Info on · {linkedEmployee.employee_name}
    </p>
  ) : (
    <button type="button" onClick={() => onEdit(account)} className="mt-1 inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100">
      <IdCard className="size-3" aria-hidden="true" /> My Info off · Link employee
    </button>
  )
}

function AccountActions({ account, self, onEdit, onReset, onToggle, onRevoke, onDelete }) {
  return (
    <div className="flex justify-end gap-1">
      <Button tone="ghost" className="px-2" icon={Pencil} title="Edit" aria-label={`Edit ${account.full_name}`} onClick={() => onEdit(account)} />
      <Button tone="ghost" className="px-2" icon={KeyRound} title="Reset password" aria-label={`Reset password for ${account.full_name}`} onClick={() => onReset(account)} />
      <Button tone="ghost" className="px-2" icon={LogOut} title="Sign out everywhere" aria-label={`Sign out ${account.full_name} everywhere`} onClick={() => onRevoke(account)} />
      {!self && (
        <Button tone="ghost" className={cx('px-2', account.is_active ? 'text-rose-600 hover:bg-rose-50 hover:text-rose-700' : 'text-emerald-600 hover:bg-emerald-50')}
          icon={Power} title={account.is_active ? 'Disable' : 'Enable'} aria-label={`${account.is_active ? 'Disable' : 'Enable'} ${account.full_name}`} onClick={() => onToggle(account)} />
      )}
      {!self && (
        <Button tone="ghost" className="px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
          icon={Trash2} title="Delete account" aria-label={`Delete ${account.full_name}`} onClick={() => onDelete(account)} />
      )}
    </div>
  )
}

function AccountsTable({ accounts, currentUserId, onEdit, onReset, onToggle, onRevoke, onDelete, showBranch = true, employeeByUser = {} }) {
  const handlers = { onEdit, onReset, onToggle, onRevoke, onDelete }
  if (accounts.length === 0) return <EmptyState icon={Users} title="No accounts here yet" />
  return (
    <>
      {/* Phones: a card for each account. */}
      <ul className="divide-y divide-slate-100 md:hidden">
        {accounts.map((a) => {
          const self = a.auth_user_id === currentUserId
          return (
            <li key={a.auth_user_id} className={cx('space-y-2 px-4 py-3.5', !a.is_active && 'opacity-60')}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-slate-900">{a.full_name}{self && <span className="ml-2 text-xs text-slate-400">(you)</span>}</p>
                  <p className="break-all text-xs text-slate-500">{a.email}</p>
                </div>
                <span className="shrink-0"><RoleBadge role={a.role} /></span>
              </div>
              <p className="text-xs text-slate-500">{showBranch && `${a.branch_name ?? 'All branches'} · `}Last seen {timeAgo(a.last_seen_at)}</p>
              <MyInfoStatus account={a} linkedEmployee={employeeByUser[a.auth_user_id]} onEdit={onEdit} />
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm"><StatusDot active={a.is_active} /></span>
                <AccountActions account={a} self={self} {...handlers} />
              </div>
            </li>
          )
        })}
      </ul>
      <div className="hidden overflow-x-auto md:block">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <th className="px-5 py-3">Name</th>
              <th className="px-5 py-3">Role</th>
              {showBranch && <th className="px-5 py-3">Branch</th>}
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3">Last seen</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {accounts.map((a) => {
              const self = a.auth_user_id === currentUserId
              return (
                <tr key={a.auth_user_id} className={cx('hover:bg-slate-50/70', !a.is_active && 'opacity-60')}>
                  <td className="px-5 py-3">
                    <p className="font-medium text-slate-900">{a.full_name}{self && <span className="ml-2 text-xs text-slate-400">(you)</span>}</p>
                    <p className="text-xs text-slate-500">{a.email}</p>
                    <MyInfoStatus account={a} linkedEmployee={employeeByUser[a.auth_user_id]} onEdit={onEdit} />
                  </td>
                  <td className="px-5 py-3"><RoleBadge role={a.role} /></td>
                  {showBranch && <td className="px-5 py-3 text-slate-600">{a.branch_name ?? <span className="text-slate-400">All branches</span>}</td>}
                  <td className="px-5 py-3"><StatusDot active={a.is_active} />{Number(a.active_sessions) > 0 && <span className="ml-2 text-xs text-slate-400">· online</span>}</td>
                  <td className="px-5 py-3 text-slate-600" title={formatDateTime(a.last_seen_at)}>{timeAgo(a.last_seen_at)}</td>
                  <td className="px-5 py-3">
                    <AccountActions account={a} self={self} {...handlers} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------------------------

// The phone app (/admin-app) has these groups only.
const PHONE_GROUPS = NAV_GROUPS.filter((group) => group.id !== 'branches')
const PHONE_SECTIONS = PHONE_GROUPS.flatMap((group) => group.items.map((item) => item.id))

const isWideScreen = () => window.matchMedia('(min-width: 1280px)').matches

// phoneApp: the Super Admin app, the same pages in a phone layout (Super_Admin_App.jsx).
export default function ControlCenter({ phoneApp = false }) {
  const { workspace, signOut } = useAuth()
  const sectionKey = phoneApp ? 'triton-admin-app-section' : 'triton-control-section'
  const [section, setSection] = useState(() => {
    const saved = window.sessionStorage.getItem(sectionKey) || 'overview'
    return phoneApp && !PHONE_SECTIONS.includes(saved) ? 'overview' : saved
  })
  const [navOpen, setNavOpen] = useState(false)
  // The right menu: remembered on wide screens; on smaller ones it covers the page, so it starts closed.
  const [tafiOpen, setTafiOpen] = useState(() => isWideScreen() && window.localStorage.getItem('triton-control-tafi-open') === '1')
  const [tafiRefresh, setTafiRefresh] = useState(0)
  const showTafi = (open) => {
    if (isWideScreen()) window.localStorage.setItem('triton-control-tafi-open', open ? '1' : '0')
    setTafiOpen(open)
  }
  const openTafiPage = (id) => {
    setSection(id)
    if (!isWideScreen()) setTafiOpen(false)
    window.scrollTo({ top: 0 })
  }
  // Folded-open sidebar groups: the current page's group starts open.
  const [openGroups, setOpenGroups] = useState(() => new Set([groupOf(section)].filter(Boolean)))
  const toggleGroup = (id) => setOpenGroups((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const [data, setData] = useState({ overview: null, accounts: [], branches: [], sessions: [], audit: [], employees: [] })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [accountModal, setAccountModal] = useState(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [resetFor, setResetFor] = useState(null)
  const [branchModal, setBranchModal] = useState(null)
  const [confirm, setConfirm] = useState(null)

  const currentUserId = workspace?.user_id

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const [overview, accounts, branches, sessions, audit, employees] = await Promise.all([
        controlApi.overview(), controlApi.listAccounts(), controlApi.listBranches(), controlApi.listSessions(), controlApi.auditLog(),
        controlApi.listEmployees().catch(() => []),
      ])
      setData({ overview, accounts: accounts ?? [], branches: branches ?? [], sessions: sessions ?? [], audit: audit ?? [], employees: employees ?? [] })
    } catch (err) {
      setLoadError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => { window.sessionStorage.setItem(sectionKey, section) }, [sectionKey, section])
  useEffect(() => {
    if (!notice) return undefined
    const timer = window.setTimeout(() => setNotice(''), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const onSaved = (message) => {
    if (message) setNotice(message)
    load()
  }

  const people = useMemo(() => {
    const q = query.trim().toLowerCase()
    return data.accounts
      .filter((a) => PEOPLE_ROLES.includes(a.role))
      .filter((a) => roleFilter === 'all' || a.role === roleFilter)
      .filter((a) => !q || `${a.full_name} ${a.email} ${a.branch_name ?? ''}`.toLowerCase().includes(q))
  }, [data.accounts, query, roleFilter])

  const devices = data.accounts.filter((a) => DEVICE_ROLES.includes(a.role))
  // Each branch's Branch Admins and Store Managers, for the Branches cards (active ones first).
  const teamByBranch = useMemo(() => {
    const teams = {}
    for (const account of data.accounts) {
      if (!account.branch_id || !['branch_admin', 'store_manager'].includes(account.role)) continue
      const team = (teams[account.branch_id] ??= { branch_admin: [], store_manager: [] })
      team[account.role].push(account)
    }
    const order = (a, b) => Number(b.is_active) - Number(a.is_active) || a.full_name.localeCompare(b.full_name)
    Object.values(teams).forEach((team) => { team.branch_admin.sort(order); team.store_manager.sort(order) })
    return teams
  }, [data.accounts])
  const employeeByUser = useMemo(() => Object.fromEntries(
    data.employees.filter((e) => e.account_user_id).map((e) => [e.account_user_id, e])
  ), [data.employees])

  const actions = {
    onEdit: (account) => setAccountModal({ mode: 'edit', account }),
    onReset: (account) => setResetFor(account),
    onToggle: (account) => setConfirm({
      title: account.is_active ? `Disable ${account.full_name}?` : `Enable ${account.full_name}?`,
      body: account.is_active
        ? 'They are signed out immediately on every device and cannot sign in until you enable the account again.'
        : 'They will be able to sign in again with their current password.',
      confirmLabel: account.is_active ? 'Disable account' : 'Enable account',
      tone: account.is_active ? 'danger' : 'primary',
      action: async () => {
        await controlApi.setActive(account.auth_user_id, !account.is_active)
        onSaved(account.is_active ? 'Account disabled and signed out.' : 'Account enabled.')
      },
    }),
    onRevoke: (account) => setConfirm({
      title: `Sign out ${account.full_name} everywhere?`,
      body: 'Every open session on every device ends now. They can sign in again with their password.',
      confirmLabel: 'Sign out everywhere',
      action: async () => {
        await controlApi.revokeSessions(account.auth_user_id)
        onSaved('Signed out everywhere.')
      },
    }),
    onDelete: (account) => setConfirm({
      title: `Delete ${account.full_name}?`,
      body: `The sign-in ${account.email} is removed for good and they are signed out on every device. `
        + 'Past records stay (approvals keep their names, the employee record is not touched). '
        + 'To stop access only for a while, use Disable instead.',
      confirmLabel: 'Delete account',
      confirmText: 'DELETE',
      action: async () => {
        await controlApi.deleteAccount(account.auth_user_id)
        onSaved('Account deleted.')
      },
    }),
  }

  const onTafiPage = isTafiSection(section)
  const onBranchPage = isBranchSection(section)
  const onSidePage = onTafiPage || onBranchPage
  const myInfoPage = Object.keys(MY_INFO_PAGES).find((page) => MY_INFO_PAGES[page] === section)
  const myAccount = data.accounts.find((account) => account.auth_user_id === currentUserId)
  const myInfoOff = Boolean(myAccount) && data.employees.length > 0 && !employeeByUser[currentUserId]
  const refresh = () => {
    if (onSidePage || myInfoPage) setTafiRefresh((count) => count + 1)
    if (!onSidePage) load()
  }
  const title = NAV.find((n) => n.id === section)?.label ?? tafiSideTitle(section)

  const openSection = (id) => {
    setSection(id)
    window.scrollTo({ top: 0 })
  }

  // The open page.
  const pageBody = (
    <>
      {section !== 'shifts' && <ShiftUnlockNotice onOpen={() => openSection('shifts')} />}

      {myInfoPage && myInfoOff && (
        <Card>
          <EmptyState icon={IdCard} title="My Info is off">
            Link your account to your own employee record to see your payslip, attendance, cash advance and leave here.
          </EmptyState>
          <div className="-mt-8 pb-10 text-center">
            <Button icon={IdCard} onClick={() => actions.onEdit(myAccount)}>Link my employee record</Button>
          </div>
        </Card>
      )}
      {myInfoPage && !myInfoOff && (
        <Suspense fallback={<p className="text-sm text-slate-500" role="status">Loading…</p>}>
          <MyInfo key={tafiRefresh} page={myInfoPage} onNavigate={openSection} requesterRole="employee" tabFor={MY_INFO_PAGES} />
        </Suspense>
      )}

      {section === 'overview' && (
        <Overview overview={data.overview} accounts={data.accounts} audit={data.audit} onNavigate={openSection} />
      )}

      {section === 'accounts' && (
        <Card>
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email or branch" className="pl-10" />
            </div>
            <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
              {['all', ...PEOPLE_ROLES].map((r) => (
                <button key={r} type="button" onClick={() => setRoleFilter(r)}
                  className={cx('rounded-lg px-3 py-1.5 text-xs font-medium transition', roleFilter === r ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>
                  {r === 'all' ? 'All' : ROLE_LABEL[r]}
                </button>
              ))}
            </div>
          </div>
          <AccountsTable accounts={people} currentUserId={currentUserId} employeeByUser={employeeByUser} {...actions} />
        </Card>
      )}

      {section === 'branches' && (
        data.branches.length === 0 ? (
          <Card><EmptyState icon={Store} title="No branches yet">Add your first branch, then create its Branch Admin and devices.</EmptyState></Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.branches.map((b) => (
              <Card key={b.branch_id} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">{b.branch_name}</p>
                    <p className="text-sm text-slate-500">{b.branch_location || 'No location set'}</p>
                  </div>
                  <Button tone="ghost" className="px-2" icon={Pencil} aria-label={`Edit ${b.branch_name}`} onClick={() => setBranchModal({ branch: b })} />
                </div>
                <div className="mt-4 flex gap-2">
                  <Badge tone={Number(b.admins) ? 'green' : 'red'}>{b.admins} admin{Number(b.admins) === 1 ? '' : 's'}</Badge>
                  <Badge tone="blue">{b.devices} device{Number(b.devices) === 1 ? '' : 's'}</Badge>
                </div>
                <BranchTeam team={teamByBranch[b.branch_id]} onEdit={actions.onEdit} />

                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                  <Button tone="subtle" icon={Store} className="text-xs" onClick={() => setAccountModal({ mode: 'create', presetRole: 'branch_admin', presetBranchId: b.branch_id })}>Add admin</Button>
                  <Button tone="subtle" icon={BadgeCheck} className="text-xs" onClick={() => setAccountModal({ mode: 'create', presetRole: 'store_manager', presetBranchId: b.branch_id })}>Add store manager</Button>
                  <Button tone="subtle" icon={ScanFace} className="text-xs" onClick={() => setAccountModal({ mode: 'create', presetRole: 'attendance_device', presetBranchId: b.branch_id })}>Add tablet</Button>
                  <Button tone="subtle" icon={ScanBarcode} className="text-xs" onClick={() => setAccountModal({ mode: 'create', presetRole: 'scanner_device', presetBranchId: b.branch_id })}>Add phone</Button>
                </div>
              </Card>
            ))}
          </div>
        )
      )}

      {section === 'devices' && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {[
              { role: 'attendance_device', icon: ScanFace, title: 'Face attendance tablets', link: '/attendance', text: 'Open this link on the branch tablet and sign in with the tablet account.' },
              { role: 'scanner_device', icon: ScanBarcode, title: 'Stock scanner phones', link: '/scanner', text: 'Open this link on the phone and sign in with the scanner account.' },
            ].map(({ role, icon: Icon, title: cardTitle, link, text }) => (
              <Card key={role} className="flex items-start gap-4 p-5">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-900 text-amber-400"><Icon className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-900">{cardTitle}</p>
                  <p className="mt-0.5 text-sm text-slate-500">{text}</p>
                  <p className="mt-2 truncate font-mono text-xs text-slate-700">{window.location.origin}{link}</p>
                </div>
                <Button icon={Plus} onClick={() => setAccountModal({ mode: 'create', presetRole: role })}>Add</Button>
              </Card>
            ))}
          </div>
          <Card>
            <AccountsTable accounts={devices} currentUserId={currentUserId} {...actions} />
          </Card>
        </>
      )}

      {section === 'scans' && <AttendanceScans branches={data.branches} />}
      {section === 'phone-attendance' && <PhoneAttendance />}
      {section === 'assign-shifts' && <AssignShifts />}
      {section === 'shifts' && <ShiftSchedules />}
      {section === 'faces' && <EnrolledFaces branches={data.branches} />}
      {section === 'photos' && <CameraPhotos branches={data.branches} />}
      {section === 'enroll' && <RemoteEnrollment branches={data.branches} />}
      {section === 'manager-enroll' && <ManagerFaceEnroll />}
      {section === 'workspace-pages' && <WorkspacePages />}
      {section === 'inventory-editor' && <InventoryEditor />}
      {onBranchPage && <BranchSection key={tafiRefresh} />}
      {onTafiPage && <TafiSection key={tafiRefresh} section={section} onSelect={openTafiPage} />}
      {section === 'qr' && <LoginQrCodes accounts={data.accounts} employees={data.employees} branches={data.branches} />}

      {section === 'sessions' && (
        <Card>
          {data.sessions.length === 0 ? <EmptyState icon={Activity} title="Nobody is signed in to a workspace right now" /> : (
            <>
              <ul className="divide-y divide-slate-100 md:hidden">
                {data.sessions.map((s) => (
                  <li key={s.session_token} className="space-y-1.5 px-4 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-slate-900">{s.full_name}</p>
                        <p className="break-all text-xs text-slate-500">{s.email}</p>
                      </div>
                      <span className="shrink-0"><RoleBadge role={s.role} /></span>
                    </div>
                    <p className="text-xs text-slate-500">{describeDevice(s.user_agent)}{s.scope !== 'full' && ` · ${s.scope} only`} · started {timeAgo(s.created_at)}</p>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">Ends {formatDateTime(s.expires_at)}</p>
                      <Button tone="ghost" className="px-2 text-rose-600 hover:bg-rose-50" icon={LogOut}
                        onClick={() => actions.onRevoke({ auth_user_id: s.auth_user_id, full_name: s.full_name })}>Sign out</Button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-3">Who</th><th className="px-5 py-3">Role</th><th className="px-5 py-3">Device</th>
                      <th className="px-5 py-3">Started</th><th className="px-5 py-3">Ends</th><th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.sessions.map((s) => (
                      <tr key={s.session_token} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3"><p className="font-medium text-slate-900">{s.full_name}</p><p className="text-xs text-slate-500">{s.email}</p></td>
                        <td className="px-5 py-3"><RoleBadge role={s.role} />{s.scope !== 'full' && <Badge tone="amber" className="ml-1">{s.scope} only</Badge>}</td>
                        <td className="px-5 py-3 text-slate-600">{describeDevice(s.user_agent)}</td>
                        <td className="px-5 py-3 text-slate-600">{timeAgo(s.created_at)}</td>
                        <td className="px-5 py-3 text-slate-600">{formatDateTime(s.expires_at)}</td>
                        <td className="px-5 py-3 text-right">
                          <Button tone="ghost" className="text-rose-600 hover:bg-rose-50" icon={LogOut}
                            onClick={() => actions.onRevoke({ auth_user_id: s.auth_user_id, full_name: s.full_name })}>Sign out</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}

      {section === 'audit' && (
        <Card>
          {data.audit.length === 0 ? <EmptyState icon={History} title="No activity recorded yet" /> : (
            <ul className="divide-y divide-slate-100">
              {data.audit.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:gap-4">
                  <span className="w-44 shrink-0 text-xs text-slate-500 tabular-nums">{formatDateTime(entry.created_at)}</span>
                  <span className="flex-1 text-sm text-slate-900">
                    <span className="font-medium">{AUDIT_LABEL[entry.action] ?? entry.action}</span>
                    {entry.target_label && <span className="text-slate-500"> · {readableSection(entry.target_label)}</span>}
                    {entry.details?.role && <span className="ml-2"><RoleBadge role={entry.details.role} /></span>}
                  </span>
                  <span className="text-xs text-slate-500">by {entry.actor_email ?? 'System'}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  )

  const dialogs = (
    <>
      <BulkEmployeeAccounts
        open={bulkOpen}
        branches={data.branches}
        existingEmails={data.accounts.map((a) => a.email).filter(Boolean)}
        onClose={() => setBulkOpen(false)}
        onDone={onSaved}
      />

      <AccountModal
        open={Boolean(accountModal)}
        mode={accountModal?.mode}
        account={accountModal?.account}
        presetRole={accountModal?.presetRole}
        presetBranchId={accountModal?.presetBranchId}
        branches={data.branches}
        onClose={() => setAccountModal(null)}
        onSaved={onSaved}
      />
      {resetFor && <ResetPasswordModal key={resetFor.auth_user_id} account={resetFor} onClose={() => setResetFor(null)} onSaved={onSaved} />}
      <BranchModal open={Boolean(branchModal)} branch={branchModal?.branch} onClose={() => setBranchModal(null)} onSaved={onSaved} />
      <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />
    </>
  )

  if (phoneApp) {
    return (
      <>
        <PhoneFrame groups={PHONE_GROUPS} section={section} onSelect={openSection} title={title} workspace={workspace}
          onSignOut={signOut} onRefresh={refresh} loading={loading} notice={notice}
          actions={section === 'accounts' && (
            <>
              <Button icon={Plus} onClick={() => setAccountModal({ mode: 'create' })}>Add person</Button>
              <Button tone="subtle" icon={IdCard} onClick={() => setAccountModal({ mode: 'create', presetRole: 'employee' })}>Add employee</Button>
              <Button tone="subtle" icon={Users} onClick={() => setBulkOpen(true)}>Add many employees</Button>
            </>
          )}>
          <Alert>{loadError}</Alert>
          {pageBody}
        </PhoneFrame>
        {dialogs}
      </>
    )
  }

  return (
    <div className="min-h-screen bg-slate-100/70">
      {/* Sidebar */}
      <aside className={cx(
        'fixed inset-y-0 left-0 z-40 flex w-72 flex-col bg-slate-950 px-4 pb-4 pt-6 transition-transform lg:z-30 lg:w-64 lg:translate-x-0',
        navOpen ? 'translate-x-0' : '-translate-x-full',
      )}>
        <div className="flex items-center justify-between px-2">
          <BrandMark size="sm" />
          <button type="button" className="rounded-lg p-1 text-slate-400 lg:hidden" onClick={() => setNavOpen(false)} aria-label="Close menu"><X className="size-5" /></button>
        </div>
        <div className="mt-6 shrink-0 rounded-xl bg-gradient-to-br from-amber-400/15 to-transparent px-3 py-3 ring-1 ring-amber-400/20">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300"><ShieldCheck className="size-3.5" /> Control center</p>
          <p className="mt-1 text-xs text-slate-400">Full control of accounts, branches and devices.</p>
        </div>
        <button type="button" onClick={() => { showTafi(!tafiOpen); setNavOpen(false) }} aria-expanded={tafiOpen} aria-controls="tafi-side-menu"
          className={cx('mt-3 flex w-full shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition',
            tafiOpen ? 'bg-gold-400 text-brand-950 hover:bg-gold-300' : 'bg-brand-700 text-white hover:bg-brand-600')}>
          <Building2 className={cx('size-4 shrink-0', !tafiOpen && 'text-gold-300')} aria-hidden="true" />
          <span className="flex-1">TAFI Admin</span>
          <PanelRight className="size-4 shrink-0" aria-hidden="true" />
        </button>
        <nav className="-mx-1 mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto px-1 pb-2 [scrollbar-width:thin]" aria-label="Control center">
          {NAV_GROUPS.map((group) => {
            const navButton = ({ id, label, icon: Icon }, nested) => (
              <button
                key={id}
                type="button"
                onClick={() => { setSection(id); setNavOpen(false) }}
                className={cx(
                  'flex w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition',
                  nested ? 'py-2' : 'py-2.5',
                  section === id ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white',
                )}
                aria-current={section === id ? 'page' : undefined}
              >
                <Icon className={cx('size-4 shrink-0', section === id && 'text-amber-400')} aria-hidden="true" />
                <span className="truncate">{label}</span>
                {id === 'sessions' && data.sessions.length > 0 && (
                  <span className="ml-auto rounded-full bg-emerald-500/15 px-2 text-xs text-emerald-300">{data.sessions.length}</span>
                )}
              </button>
            )
            if (!group.label) return group.items.map((item) => navButton(item, false))
            const open = openGroups.has(group.id)
            const active = groupOf(section) === group.id
            const GroupIcon = group.icon
            return (
              <div key={group.id}>
                <button type="button" onClick={() => toggleGroup(group.id)} aria-expanded={open}
                  className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition hover:bg-white/5',
                    active ? 'text-white' : 'text-slate-400 hover:text-white')}>
                  <GroupIcon className={cx('size-4 shrink-0', active && 'text-amber-400')} aria-hidden="true" />
                  <span className="flex-1 truncate text-left">{group.label}</span>
                  <ChevronDown className={cx('size-4 shrink-0 text-slate-500 transition', open && 'rotate-180')} aria-hidden="true" />
                </button>
                {open && (
                  <div className="mb-1 ml-5 space-y-0.5 border-l border-white/10 pl-2">
                    {group.items.map((item) => navButton(item, true))}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
        <div className="shrink-0 border-t border-white/10 pt-4">
          <div className="flex items-center gap-3 px-2">
            <span className="grid size-9 place-items-center rounded-full bg-amber-400 text-sm font-bold text-slate-950">
              {(workspace?.full_name ?? '?').slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">{workspace?.full_name}</p>
              <p className="truncate text-xs text-slate-400">{workspace?.email}</p>
            </div>
            <button type="button" onClick={signOut} className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white" aria-label="Sign out" title="Sign out">
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </aside>
      {navOpen && <div className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden" onClick={() => setNavOpen(false)} />}

      <TafiSideNav section={section} onSelect={openTafiPage} open={tafiOpen} onClose={() => showTafi(false)} />

      {/* Main */}
      <div className={cx('transition-[padding] duration-200 lg:pl-64', tafiOpen && 'xl:pr-64')}>
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200/80 bg-white/80 px-5 py-4 backdrop-blur lg:px-8">
          <button type="button" className="rounded-lg p-1.5 text-slate-600 lg:hidden" onClick={() => setNavOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold tracking-tight text-slate-900">{title}</h1>
            <p className="text-xs text-slate-500">{onTafiPage ? 'TAFI Admin page, opened by the Super Admin' : onBranchPage ? 'Branch Admin page, opened by the Super Admin' : 'Super Admin · Triton ACCE Food Inc.'}</p>
          </div>
          <Button tone="subtle" icon={RefreshCw} onClick={refresh} loading={loading} className="hidden sm:inline-flex">Refresh</Button>
          {section === 'accounts' && <Button tone="subtle" icon={Users} onClick={() => setBulkOpen(true)} className="hidden sm:inline-flex">Add many employees</Button>}
          {section === 'accounts' && <Button tone="subtle" icon={IdCard} onClick={() => setAccountModal({ mode: 'create', presetRole: 'employee' })} className="hidden sm:inline-flex">Add employee</Button>}
          {section === 'accounts' && <Button icon={Plus} onClick={() => setAccountModal({ mode: 'create' })}>Add person</Button>}
          {section === 'branches' && <Button icon={Plus} onClick={() => setBranchModal({ branch: null })}>Add branch</Button>}
          <button type="button" className="inline-flex items-center gap-2 rounded-xl bg-brand-800 px-3 py-2.5 text-sm font-semibold text-white xl:hidden" onClick={() => showTafi(true)}>
            <Building2 className="size-4 text-gold-300" aria-hidden="true" /> TAFI
          </button>
        </header>

        <main className={cx('min-w-0 space-y-5 px-5 py-6', !onSidePage && 'lg:px-8')}>
          <Alert>{loadError}</Alert>
          <Alert tone="green">{notice}</Alert>
          {pageBody}
        </main>
      </div>

      {dialogs}
    </div>
  )
}
