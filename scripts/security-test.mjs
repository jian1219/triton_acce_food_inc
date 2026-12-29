// End-to-end security test against the live Supabase project.
// Creates temporary accounts (emails ending in @security-test.invalid), checks that every
// protection works through the real API, then deletes everything it created.
//
//   npm run test:security

import { createClient } from '@supabase/supabase-js'
import pg from 'pg'

const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
const db = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } })
const run = Date.now().toString(36)
const password = `Test-${run}-Passw0rd`
const email = (name) => `${name}-${run}@security-test.invalid`

let failures = 0
function check(name, ok, detail = '') {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  -> ${detail}` : ''}`)
}
const newClient = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

async function signIn(address) {
  const client = newClient()
  const { error } = await client.auth.signInWithPassword({ email: address, password })
  if (error) return { client, error }
  const { data, error: startError } = await client.rpc('app_start_session')
  return { client, session: data, error: startError }
}

async function cleanup() {
  await db.query(`delete from public.branch where name like 'Security Test %'`)
  for (const table of ['tafi_admin', 'accountant', 'guest_account', 'super_admin']) {
    await db.query(`delete from public.${table} where email like '%@security-test.invalid'`)
  }
  await db.query(`delete from auth.users where email like '%@security-test.invalid'`)
  await db.query(`delete from public.app_audit_log where actor_email like '%@security-test.invalid' or target_label like '%@security-test.invalid' or target_label like 'Security Test %'`)
}

await db.connect()
try {
  await cleanup()

  // Bootstrap a temporary Super Admin directly in the database.
  const { rows: [{ id: saId }] } = await db.query(
    `select private.create_auth_user($1, extensions.crypt($2, extensions.gen_salt('bf')), 'Security Test SA', 'super_admin') as id`,
    [email('sa'), password])
  await db.query(`insert into public.app_user (auth_user_id, role, full_name, email) values ($1, 'super_admin', 'Security Test SA', $2)`, [saId, email('sa')])

  // 1. Signed-out visitors can do nothing.
  const anon = newClient()
  let r = await anon.rpc('tafi_admin_list_branches', { p_session_token: crypto.randomUUID() })
  check('anon cannot call workspace functions', r.error?.code === '42501', r.error?.message)
  r = await anon.rpc('super_admin_login', { p_email: email('sa'), p_password: password })
  check('old password login RPC is closed', Boolean(r.error), 'still callable')
  r = await anon.rpc('sa_overview')
  check('anon cannot open the control center', Boolean(r.error))

  // 2. Super Admin builds a branch and accounts.
  const sa = await signIn(email('sa'))
  check('super admin signs in with Supabase Auth', sa.session?.role === 'super_admin', sa.error?.message)
  r = await sa.client.rpc('sa_save_branch', { p_branch_id: null, p_name: `Security Test ${run}`, p_location: 'Test' })
  const branchId = r.data
  check('super admin creates a branch', Boolean(branchId), r.error?.message)

  const make = async (role, name, branch = null) => {
    const res = await sa.client.rpc('sa_create_account', { p_role: role, p_full_name: name, p_email: email(name), p_password: password, p_branch_id: branch })
    check(`super admin creates ${role}`, Boolean(res.data), res.error?.message)
    return res.data
  }
  r = await sa.client.rpc('sa_create_account', { p_role: 'tafi_admin', p_full_name: 'weak', p_email: email('weak'), p_password: 'short', p_branch_id: null })
  check('weak passwords are rejected', r.error?.code === '22023', r.error?.message)
  const taId = await make('tafi_admin', 'ta')
  await make('branch_admin', 'ba', branchId)
  await make('accountant', 'acc')
  await make('owner', 'own')
  await make('scanner_device', 'scan', branchId)
  await make('attendance_device', 'tab', branchId)

  // 3. Each role gets a working session for its own workspace.
  const ta = await signIn(email('ta'))
  const taToken = ta.session?.profile?.session_token
  r = await ta.client.rpc('tafi_admin_list_branches', { p_session_token: taToken })
  check('TAFI admin session works', !r.error, r.error?.message)
  r = await ta.client.rpc('sa_overview')
  check('TAFI admin cannot open the control center', r.error?.code === '42501', r.error?.message)

  const ba = await signIn(email('ba'))
  const baToken = ba.session?.profile?.session_token
  r = await ba.client.rpc('branch_admin_list_employees', { p_session_token: baToken })
  check('branch admin session works', !r.error, r.error?.message)
  check('branch admin is tied to their branch', ba.session?.branch_id === branchId)

  for (const [name, fn] of [['acc', null], ['own', null]]) {
    const s = await signIn(email(name))
    check(`${name === 'acc' ? 'accountant' : 'owner'} signs in`, Boolean(s.session?.profile?.session_token), s.error?.message ?? fn)
    if (name !== 'acc') continue
    // Not linked to an employee: My Info is off, and nobody else's requests show instead.
    for (const list of ['wf_list_cash_advance_requests', 'wf_list_leave_requests', 'emp_get_profile']) {
      r = await s.client.rpc(list)
      check(`unlinked accountant is refused by ${list}`, r.error?.code === '42501', r.error?.message ?? 'allowed')
    }
  }

  // 4. A stolen session token is useless to anyone else.
  r = await ba.client.rpc('tafi_admin_list_branches', { p_session_token: taToken })
  check('stolen TAFI token rejected for another user', Boolean(r.error), 'token accepted')
  r = await anon.rpc('branch_admin_list_employees', { p_session_token: baToken })
  check('stolen branch token rejected when signed out', Boolean(r.error), 'token accepted')

  // 5. Device accounts only reach their own scanner functions.
  const scan = await signIn(email('scan'))
  const scanToken = scan.session?.profile?.session_token
  r = await scan.client.rpc('branch_admin_list_inventory_ref', { p_session_token: scanToken })
  check('phone scanner can list scan items', !r.error, r.error?.message)
  r = await scan.client.rpc('branch_admin_list_employees', { p_session_token: scanToken })
  check('phone scanner cannot read employees', Boolean(r.error), 'allowed')
  r = await scan.client.rpc('branch_admin_get_attendance_mode', { p_session_token: scanToken, p_attendance_date: '2026-12-14' })
  check('phone scanner cannot use attendance', Boolean(r.error), 'allowed')

  const tab = await signIn(email('tab'))
  const tabToken = tab.session?.profile?.session_token
  r = await tab.client.rpc('branch_admin_get_attendance_mode', { p_session_token: tabToken, p_attendance_date: '2026-12-14' })
  check('attendance tablet can use attendance', !r.error, r.error?.message)
  r = await tab.client.rpc('branch_admin_list_inventory_ref', { p_session_token: tabToken })
  check('attendance tablet cannot touch inventory', Boolean(r.error), 'allowed')
  r = await tab.client.rpc('branch_admin_list_employees', { p_session_token: tabToken })
  check('attendance tablet cannot read employees', Boolean(r.error), 'allowed')

  // 6. Super Admin can cut access instantly.
  r = await sa.client.rpc('sa_set_account_active', { p_user: taId, p_active: false })
  check('super admin disables an account', !r.error, r.error?.message)
  r = await ta.client.rpc('tafi_admin_list_branches', { p_session_token: taToken })
  check('disabled account loses access immediately', Boolean(r.error), 'still works')
  const again = await signIn(email('ta'))
  check('disabled account cannot sign in', Boolean(again.error), 'signed in')
  r = await sa.client.rpc('sa_set_account_active', { p_user: saId, p_active: false })
  check('super admin cannot disable themselves', r.error?.code === '42501', r.error?.message)

  r = await sa.client.rpc('sa_audit_log', { p_limit: 50 })
  check('actions are recorded in the audit log', (r.data ?? []).some((e) => e.action === 'account_disabled'), r.error?.message)
} finally {
  await cleanup()
  await db.end()
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll security checks passed. Test data removed.')
  process.exitCode = failures ? 1 : 0
}
