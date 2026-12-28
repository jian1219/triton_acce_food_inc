import { Link } from 'react-router-dom'
import { ArrowLeft, Lock } from 'lucide-react'
import { FullScreenLoader, useAuth } from '../lib/auth'
import SignInForm from './SignInForm'
import { BrandMark } from './ui'
import useInstallableApp from '../lib/useInstallableApp'
import { isNativeApp } from '../lib/nativeApp'
import logoImage from '../images/Tafi logo transparent.png'

// Shows a device sign-in screen until an allowed account is signed in, then renders children.
export default function DeviceGate({
  roles, icon: Icon, title, description, manifest, appTitle, children,
  submitLabel = 'Unlock device', footnote = 'Device accounts are created by the Super Admin.', wrongAccountLabel = 'Sign out and use a device account',
  belowSignIn = null, plain = false, // plain: the light sign-in page of the Employee app
}) {
  const { status, workspace } = useAuth()
  useInstallableApp(manifest, '#0a4a4b', appTitle)

  if (status === 'loading') return <FullScreenLoader label="Checking this device…" />
  if (status === 'ready' && workspace && roles.includes(workspace.role)) return children(workspace)

  const wrongAccount = status === 'ready' && workspace && !roles.includes(workspace.role)

  if (plain) {
    return (
      <div className="flex min-h-screen flex-col bg-white px-6 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[var(--bottom-clear)]">
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center">
          <img src={logoImage} alt="Triton ACCE Food Inc." className="h-24 w-40 self-start object-cover" />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-2 text-base text-slate-600">{description}</p>
          <div className="mt-8">
            {wrongAccount ? <WrongAccount label={wrongAccountLabel} /> : (
              <>
                <SignInForm allowedRoles={roles} submitLabel={submitLabel} />
                {belowSignIn}
              </>
            )}
          </div>
        </main>
        <p className="mx-auto mt-8 max-w-sm text-center text-sm text-slate-500">{footnote}</p>
      </div>
    )
  }

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-5 pt-8 pb-[var(--bottom-clear)]">
      <div className="pointer-events-none absolute -top-40 left-1/2 size-[560px] -translate-x-1/2 rounded-full bg-gold-400/20 blur-3xl" />
      <header className="relative flex items-center justify-between">
        <BrandMark size="sm" />
        {/* The store app is only the employee app: no way out to the website's portal. */}
        {!isNativeApp() && (
          <Link to="/" className="inline-flex items-center gap-1 text-xs text-brand-100/75 hover:text-white">
            <ArrowLeft className="size-3.5" /> Portal
          </Link>
        )}
      </header>
      <main className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
        <span className="grid size-16 place-items-center rounded-3xl bg-gold-400 text-brand-950 shadow-xl shadow-gold-600/25">
          <Icon className="size-8" aria-hidden="true" />
        </span>
        <h1 className="mt-6 text-3xl font-semibold tracking-tight text-white">{title}</h1>
        <p className="mt-2 text-sm text-brand-100/75">{description}</p>
        <div className="mt-8 rounded-3xl bg-white p-6 shadow-2xl">
          {wrongAccount ? (
            <WrongAccount label={wrongAccountLabel} />
          ) : (
            <>
              <SignInForm allowedRoles={roles} submitLabel={submitLabel} />
              {belowSignIn}
            </>
          )}
        </div>
        <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-brand-100/60">
          <Lock className="size-3" /> {footnote}
        </p>
      </main>
    </div>
  )
}

function WrongAccount({ label }) {
  const { workspace, signOut } = useAuth()
  return (
    <div className="space-y-4 text-center">
      <p className="text-sm text-slate-600">
        You are signed in as <span className="font-medium text-slate-900">{workspace.email}</span>, which cannot be used on this screen.
      </p>
      <button type="button" onClick={signOut} className="w-full rounded-xl bg-brand-700 px-4 py-3 text-sm font-semibold text-white hover:bg-brand-600">
        {label}
      </button>
    </div>
  )
}
