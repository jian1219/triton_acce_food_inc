import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Fingerprint, KeyRound, ShieldCheck, Timer } from 'lucide-react'
import SignInForm from '../components/SignInForm'
import { BrandMark } from '../components/ui'
import { FullScreenLoader, WorkspaceLoader, useAuth } from '../lib/auth'
import { ROLE_LABEL, homeForRole } from '../lib/session'

const WEB_ROLES = ['super_admin', 'tafi_admin', 'branch_admin', 'accountant', 'owner', 'store_manager', 'employee']

const assurances = [
  { icon: ShieldCheck, title: 'One verified identity', text: 'Every person signs in with their own account. No shared passwords.' },
  { icon: Fingerprint, title: 'Role-based access', text: 'You only see the workspace and branch your role allows.' },
  { icon: Timer, title: 'Automatic sign-out', text: 'Sessions end after 12 hours, or the moment an account is disabled.' },
]

export default function Login() {
  const { status, workspace } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  if (status === 'loading') return <FullScreenLoader />
  if (status === 'ready' && workspace) {
    // The router keeps showing this screen until the workspace's code has downloaded, so it
    // shows the loader (not an empty page, which looked like a blink after signing in).
    return (
      <>
        <WorkspaceLoader label={`Opening ${ROLE_LABEL[workspace.role] ?? 'your workspace'}…`} />
        <Navigate to={location.state?.from && location.state.from !== '/login' ? location.state.from : homeForRole(workspace.role)} replace />
      </>
    )
  }

  return (
    <div className="grid min-h-screen bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-32 -top-32 size-[520px] rounded-full bg-gold-400/25 blur-3xl" />
          <div className="absolute -bottom-40 right-0 size-[480px] rounded-full bg-brand-300/15 blur-3xl" />
          <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:48px_48px]" />
        </div>
        <div className="relative"><BrandMark size="lg" /></div>
        <div className="relative max-w-lg">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold-300">Secure workspace</p>
          <h1 className="mt-4 text-4xl font-semibold leading-tight tracking-tight text-white xl:text-5xl">
            Every branch, every team,<br />one protected platform.
          </h1>
          <ul className="mt-10 space-y-5">
            {assurances.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 text-gold-300 ring-1 ring-gold-300/25">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block font-medium text-white">{title}</span>
                  <span className="block text-sm text-brand-100/75">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-brand-100/60">© {new Date().getFullYear()} Triton ACCE Food Inc. Authorized personnel only.</p>
      </aside>

      <main className="flex items-center justify-center bg-[#f5f9f8] px-5 py-12 lg:rounded-l-[2.5rem]">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden"><BrandMark tone="dark" /></div>
          <span className="grid size-12 place-items-center rounded-2xl bg-brand-700 text-gold-300 shadow-lg shadow-brand-900/25">
            <KeyRound className="size-6" aria-hidden="true" />
          </span>
          <h2 className="mt-6 text-2xl font-semibold tracking-tight text-slate-900">Sign in to your workspace</h2>
          <p className="mt-2 text-sm text-slate-500">
            Use the email and password the Super Admin gave you. Your workspace opens automatically.
          </p>
          <div className="mt-8">
            <SignInForm
              allowedRoles={WEB_ROLES}
              onSignedIn={(ws) => navigate(homeForRole(ws.role), { replace: true })}
            />
          </div>
          <p className="mt-8 text-center text-xs text-slate-500">
            Forgot your password? Ask the Super Admin to reset it.
          </p>
        </div>
      </main>
    </div>
  )
}
