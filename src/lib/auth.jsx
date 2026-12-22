/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { supabase } from './client'
import { BrandMark } from '../components/ui'
import {
  ROLE_HOME,
  isSignInTooOld,
  readWorkspace,
  signOutWorkspace,
  startWorkspace,
  writeWorkspace,
} from './session'

const AuthContext = createContext(null)

export function friendlyAuthError(error) {
  const message = error?.message ?? String(error ?? '')
  if (/invalid login credentials/i.test(message)) return 'Incorrect email or password.'
  if (/banned/i.test(message)) return 'This account is disabled. Contact the Super Admin.'
  if (/rate limit|too many/i.test(message)) return 'Too many sign-in attempts. Wait a few minutes and try again.'
  if (/failed to fetch|network/i.test(message)) return 'Cannot reach the server. Check the internet connection.'
  return message || 'Something went wrong. Try again.'
}

export function AuthProvider({ children }) {
  // After a refresh this tab's saved workspace is used at once, so the page draws right away
  // instead of showing a loading screen first. It is checked against the Supabase sign-in just
  // below and dropped if that fails; the server also checks the session token on every request.
  const [state, setState] = useState(() => {
    const cached = readWorkspace()
    return cached
      ? { status: 'ready', workspace: cached, error: '' }
      : { status: 'loading', workspace: null, error: '' }
  })

  const finishSignedOut = useCallback((error = '') => {
    writeWorkspace(null)
    setState({ status: 'signed-out', workspace: null, error })
  }, [])

  // Restore the session when the app opens or the tab is reloaded.
  useEffect(() => {
    let active = true
    ;(async () => {
      const { data } = await supabase.auth.getSession()
      const user = data.session?.user
      if (!user) return active && finishSignedOut()
      if (isSignInTooOld(user)) {
        await signOutWorkspace()
        return active && finishSignedOut('Your session ended. Please sign in again.')
      }
      const cached = readWorkspace()
      if (cached && cached.user_id === user.id) {
        // Already showing it (see the first state); keep the same state object.
        return active && setState((current) => (current.status === 'ready' && current.workspace === cached
          ? current
          : { status: 'ready', workspace: cached, error: '' }))
      }
      // A different account than the saved workspace: hide it while the right one starts.
      if (active) setState({ status: 'loading', workspace: null, error: '' })
      const { workspace, error } = await startWorkspace(user.id)
      if (!active) return
      if (error) {
        await signOutWorkspace()
        return finishSignedOut(friendlyAuthError(error))
      }
      setState({ status: 'ready', workspace, error: '' })
    })()

    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') finishSignedOut()
    })
    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [finishSignedOut])

  // Enforce the 12-hour limit while the app stays open.
  useEffect(() => {
    if (state.status !== 'ready') return undefined
    const check = async () => {
      const { data } = await supabase.auth.getSession()
      if (!data.session || isSignInTooOld(data.session.user)) {
        await signOutWorkspace()
        finishSignedOut('Your session ended. Please sign in again.')
        return
      }
      if (!readWorkspace()) {
        // The workspace session ran out but the sign-in is still valid (e.g. a branch tablet
        // after 30 days): start a new one instead of signing out.
        const { workspace, error } = await startWorkspace(data.session.user.id)
        if (error || !workspace) {
          await signOutWorkspace()
          finishSignedOut('Your session ended. Please sign in again.')
          return
        }
        setState({ status: 'ready', workspace, error: '' })
      }
    }
    const timer = window.setInterval(check, 60_000)
    window.addEventListener('focus', check)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
    }
  }, [state.status, finishSignedOut])

  const signIn = useCallback(async (email, password, allowedRoles) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    if (error) return { error: friendlyAuthError(error) }
    const { workspace, error: startError } = await startWorkspace(data.user.id)
    if (startError) {
      await signOutWorkspace()
      return { error: friendlyAuthError(startError) }
    }
    if (allowedRoles && !allowedRoles.includes(workspace.role)) {
      await signOutWorkspace()
      return { error: 'This account cannot be used on this screen.' }
    }
    setState({ status: 'ready', workspace, error: '' })
    return { workspace }
  }, [])

  const signOut = useCallback(async () => {
    await signOutWorkspace()
    finishSignedOut()
  }, [finishSignedOut])

  const value = useMemo(() => ({ ...state, signIn, signOut }), [state, signIn, signOut])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}

// Shown only when loading takes longer than this: a quick refresh (session and files already
// here) goes straight to the page instead of blinking a loading screen.
const LOADER_DELAY_MS = 400

// Laptop dashboards by address. On a phone these addresses show the phone apps instead.
const DASHBOARD_NAMES = {
  '/control': 'Super Admin', '/tafi-dashboard': 'TAFI Admin', '/branch-admin-dashboard': 'Branch Admin',
  '/accountant-dashboard': 'Accountant', '/guest-dashboard': 'Owner', '/store-manager': 'Store Manager',
}
function dashboardBeingOpened() {
  if (typeof window === 'undefined' || window.matchMedia?.('(max-width: 767px)').matches) return null
  // Only when this tab is signed in; otherwise the sign-in screen is coming, not a dashboard.
  if (!readWorkspace()) return null
  return DASHBOARD_NAMES[window.location.pathname.replace(/\/+$/, '')] ?? null
}

// Light, branded loading screen for the laptop dashboards (shown at once, no delay).
export function WorkspaceLoader({ label = 'Loading…' }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f5f9f8] px-6" role="status" aria-live="polite">
      <div className="flex flex-col items-center text-center">
        <BrandMark size="lg" tone="dark" />
        <span className="mt-8 size-10 animate-spin rounded-full border-[3px] border-brand-100 border-t-brand-600" aria-hidden="true" />
        <p className="mt-4 text-sm font-medium text-slate-700">{label}</p>
        <p className="mt-1 text-xs text-slate-500">Getting your workspace ready</p>
      </div>
    </div>
  )
}

export function FullScreenLoader({ label = 'Securing your session…' }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), LOADER_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [])
  // On a laptop dashboard (index.html put the ws-theme class on early) the loader keeps the
  // dashboard's own background, so the screen does not change colour; elsewhere it is dark.
  const light = typeof document !== 'undefined' && document.documentElement.classList.contains('ws-theme')
  // A signed-in laptop dashboard keeps showing its frame (styles in index.html) while loading.
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('ws-boot')) {
    return <div id="boot-shell" aria-hidden="true"><div className="boot-side" /><div className="boot-head" /></div>
  }
  // Opening a laptop dashboard (e.g. right after signing in): a light loading screen at once,
  // like the sign-in page and the dashboard around it, instead of a dark empty screen.
  const opening = dashboardBeingOpened()
  if (opening) return <WorkspaceLoader label={`Opening ${opening}…`} />
  return (
    <div className={`grid min-h-screen place-items-center ${light ? 'text-slate-500' : 'bg-slate-950 text-slate-300'}`}>
      {visible && (
        <div className="flex flex-col items-center gap-4">
          <span className={`size-10 animate-spin rounded-full border-2 ${light ? 'border-slate-200 border-t-brand-600' : 'border-slate-700 border-t-amber-400'}`} />
          <p className="text-sm tracking-wide">{label}</p>
        </div>
      )}
    </div>
  )
}

// Renders children only for signed-in users whose role is in `roles`.
export function RequireRole({ roles, loginPath = '/login', children }) {
  const { status, workspace } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <FullScreenLoader />
  if (status !== 'ready' || !workspace) {
    return <Navigate to={loginPath} replace state={{ from: location.pathname }} />
  }
  if (!roles.includes(workspace.role)) return <Navigate to={ROLE_HOME[workspace.role] ?? '/'} replace />
  return children
}
