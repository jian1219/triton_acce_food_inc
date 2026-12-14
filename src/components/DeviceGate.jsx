import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Lock } from 'lucide-react'
import { FullScreenLoader, useAuth } from '../lib/auth'
import SignInForm from './SignInForm'
import { BrandMark } from './ui'

// Installs the page as its own app (home-screen icon) on tablets and phones.
function useInstallableApp(manifestHref, themeColor) {
  useEffect(() => {
    const link = document.createElement('link')
    link.rel = 'manifest'
    link.href = manifestHref
    document.head.appendChild(link)
    const meta = document.createElement('meta')
    meta.name = 'theme-color'
    meta.content = themeColor
    document.head.appendChild(meta)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((error) => console.error('Service worker registration failed.', error))
    }
    return () => {
      link.remove()
      meta.remove()
    }
  }, [manifestHref, themeColor])
}

// Shows a device sign-in screen until an allowed account is signed in, then renders children.
export default function DeviceGate({ roles, icon: Icon, title, description, manifest, children }) {
  const { status, workspace } = useAuth()
  useInstallableApp(manifest, '#020617')

  if (status === 'loading') return <FullScreenLoader label="Checking this device…" />
  if (status === 'ready' && workspace && roles.includes(workspace.role)) return children(workspace)

  const wrongAccount = status === 'ready' && workspace && !roles.includes(workspace.role)

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-slate-950 px-5 py-8">
      <div className="pointer-events-none absolute -top-40 left-1/2 size-[560px] -translate-x-1/2 rounded-full bg-amber-500/15 blur-3xl" />
      <header className="relative flex items-center justify-between">
        <BrandMark size="sm" />
        <Link to="/" className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white">
          <ArrowLeft className="size-3.5" /> Portal
        </Link>
      </header>
      <main className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
        <span className="grid size-16 place-items-center rounded-3xl bg-amber-400 text-slate-950 shadow-xl shadow-amber-500/20">
          <Icon className="size-8" aria-hidden="true" />
        </span>
        <h1 className="mt-6 text-3xl font-semibold tracking-tight text-white">{title}</h1>
        <p className="mt-2 text-sm text-slate-400">{description}</p>
        <div className="mt-8 rounded-3xl bg-white p-6 shadow-2xl">
          {wrongAccount ? (
            <WrongAccount />
          ) : (
            <SignInForm allowedRoles={roles} submitLabel="Unlock device" />
          )}
        </div>
        <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-slate-500">
          <Lock className="size-3" /> Device accounts are created by the Super Admin.
        </p>
      </main>
    </div>
  )
}

function WrongAccount() {
  const { workspace, signOut } = useAuth()
  return (
    <div className="space-y-4 text-center">
      <p className="text-sm text-slate-600">
        You are signed in as <span className="font-medium text-slate-900">{workspace.email}</span>, which cannot be used on this screen.
      </p>
      <button type="button" onClick={signOut} className="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800">
        Sign out and use a device account
      </button>
    </div>
  )
}
