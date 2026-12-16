import { supabase } from './client'

// The workspace (role, branch and the server-issued session token) for this browser tab.
// It lives in sessionStorage, so closing the tab drops it; the Supabase Auth session itself
// is kept by supabase-js and is checked again before a new workspace session is started.
const WORKSPACE_KEY = 'triton-workspace'

// Absolute limit: after this long since the password was entered, the user must sign in again,
// no matter how often the Supabase token has been refreshed.
export const MAX_SIGN_IN_AGE_MS = 12 * 60 * 60 * 1000

export const ROLE_HOME = {
  super_admin: '/control',
  tafi_admin: '/tafi-dashboard',
  branch_admin: '/branch-admin-dashboard',
  accountant: '/accountant-dashboard',
  owner: '/guest-dashboard',
  store_manager: '/store-manager',
  employee: '/employee',
  attendance_device: '/attendance',
  scanner_device: '/scanner',
}

// Roles with a phone app: signing in on a phone opens it instead of the laptop dashboard.
const PHONE_HOME = { branch_admin: '/branch-app', tafi_admin: '/tafi-app' }

export function homeForRole(role) {
  const isPhone = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches
  return (isPhone && PHONE_HOME[role]) || ROLE_HOME[role]
}

export const ROLE_LABEL = {
  super_admin: 'Super Admin',
  tafi_admin: 'TAFI Admin',
  branch_admin: 'Branch Admin',
  accountant: 'Accountant',
  owner: 'Owner',
  store_manager: 'Store Manager',
  employee: 'Employee',
  attendance_device: 'Attendance tablet',
  scanner_device: 'Stock scanner phone',
}

// Parsed once per stored value, so callers get the same object on every render.
let cachedRaw = null
let cachedWorkspace = null

export function readWorkspace() {
  try {
    const raw = window.sessionStorage.getItem(WORKSPACE_KEY)
    if (raw !== cachedRaw) {
      cachedRaw = raw
      cachedWorkspace = raw ? JSON.parse(raw) : null
    }
    const workspace = cachedWorkspace
    if (!workspace) return null
    const expiresAt = Date.parse(workspace.profile?.session_expires_at ?? '')
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null
    return workspace
  } catch {
    return null
  }
}

export function writeWorkspace(workspace) {
  if (workspace) window.sessionStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace))
  else window.sessionStorage.removeItem(WORKSPACE_KEY)
}

// Legacy dashboards read their profile (session_token, names, branch) through this.
export function getWorkspaceProfile() {
  return readWorkspace()?.profile ?? null
}

// Branch devices run unattended all day; they are not forced to sign in again every 12 hours.
// Their server session lasts 30 days and is renewed by the app; the Super Admin can end it anytime.
export const DEVICE_ROLES = ['attendance_device', 'scanner_device']

export function isSignInTooOld(user) {
  if (DEVICE_ROLES.includes(user?.app_metadata?.app_role)) return false
  const signedInAt = Date.parse(user?.last_sign_in_at ?? '')
  return !Number.isFinite(signedInAt) || Date.now() - signedInAt > MAX_SIGN_IN_AGE_MS
}

export async function startWorkspace(userId) {
  const { data, error } = await supabase.rpc('app_start_session', {
    p_user_agent: navigator.userAgent,
  })
  if (error) return { workspace: null, error }
  const workspace = { ...data, user_id: userId }
  writeWorkspace(workspace)
  return { workspace, error: null }
}

// Ends the workspace session on the server and signs this device out of Supabase Auth.
export async function signOutWorkspace(sessionToken) {
  const token = sessionToken ?? readWorkspace()?.profile?.session_token ?? null
  writeWorkspace(null)
  try {
    await supabase.rpc('app_end_session', { p_session_token: token })
  } catch (error) {
    console.error('Unable to end the workspace session.', error)
  }
  const { error } = await supabase.auth.signOut({ scope: 'local' })
  return { data: null, error }
}
