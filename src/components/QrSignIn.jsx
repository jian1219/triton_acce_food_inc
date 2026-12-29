import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Download, Loader2, PlusSquare, QrCode, Share, Smartphone, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/client'
import useInstallableApp from '../lib/useInstallableApp'
import { BrandMark } from './ui'
import { isInstalledApp } from '../lib/nativeApp'

// QR sign-in for the Employee, Branch Admin, Store Manager, TAFI Admin and Accountant phone apps and
// the branch attendance tablet (codes made in Super Admin > QR sign-in; migrations 20261218380000,
// 20261218390000, 20261218400000 and 20261229120000). A code works any number
// of times until it expires (2 hours by default). The QR opens <app path>?c=<code>, or it is read
// with the "Scan QR code" button on an app's sign-in screen (ScanQrButton below). A code scanned in
// another role's app moves to the right app.
//
// Android and computers: the code is used right away, then the app offers to install itself (the
// installed app shares the browser's sign-in). iPhone: an app added to the Home Screen does not
// share Safari's sign-in, so the page asks to "Add to Home Screen" first; the added app opens with
// the code (its manifest's start_url carries it) and signs in there. Safari can still be used.

// The apps a QR code can sign into, by account role.
export const QR_APPS = {
  employee: { path: '/employee', manifest: '/employee.webmanifest', name: 'Triton Employee', label: 'Employee app' },
  branch_admin: { path: '/branch-app', manifest: '/branch-admin.webmanifest', name: 'Triton Branch Admin', label: 'Branch Admin app' },
  store_manager: { path: '/store-manager', manifest: '/store-manager.webmanifest', name: 'Triton Store Manager', label: 'Store Manager app' },
  tafi_admin: { path: '/tafi-app', manifest: '/tafi-app.webmanifest', name: 'Triton TAFI Admin', label: 'TAFI Admin app' },
  accountant: { path: '/accountant-app', manifest: '/accountant-app.webmanifest', name: 'Triton Accountant', label: 'Accountant app' },
  attendance_device: { path: '/attendance', manifest: '/attendance.webmanifest', name: 'Triton Attendance', label: 'Attendance tablet' },
}

const installFlag = (role) => `triton-${role}-show-install`
// code -> the one sign-in attempt for it (see the signing effect).
const redeeming = new Map()

export const qrCodeFromUrl = () => new URLSearchParams(window.location.search).get('c')

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = isInstalledApp

const dropCodeFromUrl = () => window.history.replaceState(null, '', window.location.pathname)

const STATUS_TEXT = {
  invalid: 'This QR code is not valid.',
  replaced: 'This QR code was replaced by a newer one or cancelled.',
  expired: 'This QR code has expired.',
  off: 'This QR code is turned off. Ask the Super Admin to turn it on.',
  disabled: 'This account is disabled.',
}

function Screen({ children }) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-5 pt-[max(2rem,env(safe-area-inset-top))] pb-[var(--bottom-clear)] text-white">
      <div className="pointer-events-none absolute -top-40 left-1/2 size-[560px] -translate-x-1/2 rounded-full bg-gold-400/20 blur-3xl" />
      <header className="relative"><BrandMark size="sm" /></header>
      <main className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">{children}</main>
    </div>
  )
}

// Shown instead of the app while a code in the URL is checked and used. onDone() continues to the
// normal app (signed in, or at its sign-in screen).
export default function QrSignIn({ role, code, onDone }) {
  const app = QR_APPS[role]
  const { status: authStatus, workspace, signIn, signOut } = useAuth()
  const ios = isIos()
  const standalone = isStandalone()
  const waitForInstall = ios && !standalone
  // iPhone: the Home Screen app must start with the code, so its manifest carries it.
  useInstallableApp(
    waitForInstall ? `/.netlify/functions/app-manifest?app=${role}&c=${encodeURIComponent(code)}` : app.manifest,
    '#0a4a4b',
    app.name,
  )

  const [step, setStep] = useState('checking') // checking | install | signing | problem
  const [person, setPerson] = useState(null)
  const [problem, setProblem] = useState('')
  const [useSafari, setUseSafari] = useState(false)

  useEffect(() => {
    if (authStatus === 'loading') return undefined
    let cancelled = false
    ;(async () => {
      const { data, error } = await supabase.rpc('qr_login_peek', { p_code: code })
      if (cancelled) return
      const peek = data?.[0]
      if (error || !peek) {
        setProblem(error?.message || 'This QR code could not be checked. Check the internet connection and scan again.')
        setStep('problem')
        return
      }
      if (peek.status !== 'ok') {
        // The Home Screen app reopens with its (used) code: if already signed in, just continue.
        if (authStatus === 'ready' && workspace?.role === role) {
          dropCodeFromUrl()
          onDone()
          return
        }
        setProblem(STATUS_TEXT[peek.status] ?? 'This QR code cannot be used.')
        setStep('problem')
        return
      }
      // A code for another role's account: open that app with it.
      if (peek.role && peek.role !== role && QR_APPS[peek.role]) {
        window.location.replace(`${QR_APPS[peek.role].path}?c=${encodeURIComponent(code)}`)
        return
      }
      setPerson(peek)
      setStep(waitForInstall && !useSafari ? 'install' : 'signing')
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, authStatus === 'loading', useSafari])

  useEffect(() => {
    if (step !== 'signing') return undefined
    let cancelled = false
    // A code works once, so the sign-in runs once per code even if this effect runs again.
    if (!redeeming.has(code)) {
      redeeming.set(code, (async () => {
        if (authStatus === 'ready' && workspace) await signOut()
        const { data, error } = await supabase.rpc('qr_login_redeem', { p_code: code })
        const ticket = data?.[0]
        if (error || !ticket) return { error: error?.message || 'This QR code could not be used.' }
        const result = await signIn(ticket.email, ticket.one_time_password, [role])
        await supabase.rpc('qr_login_finish') // puts the account's own password back
        return result.error ? { error: `${result.error} Ask the Super Admin for a new QR code.` } : {}
      })())
    }
    redeeming.get(code).then((result) => {
      if (cancelled) return
      if (result.error) {
        setProblem(result.error)
        setStep('problem')
        return
      }
      if (!isStandalone()) window.sessionStorage.setItem(installFlag(role), '1')
      dropCodeFromUrl()
      onDone()
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  if (step === 'checking' || step === 'signing') {
    return (
      <Screen>
        <div className="flex flex-col items-center text-center">
          <Loader2 className="size-8 animate-spin text-gold-300" aria-hidden="true" />
          <p className="mt-4 text-lg font-semibold">{step === 'signing' ? `Signing in${person?.full_name ? ` ${person.full_name}` : ''}…` : 'Checking your QR code…'}</p>
        </div>
      </Screen>
    )
  }

  if (step === 'problem') {
    return (
      <Screen>
        <span className="grid size-14 place-items-center rounded-2xl bg-rose-500/20 text-rose-200"><AlertTriangle className="size-7" /></span>
        <h1 className="mt-5 text-2xl font-semibold">QR sign-in didn&apos;t work</h1>
        <p className="mt-2 text-brand-100/80">{problem}</p>
        <p className="mt-2 text-sm text-brand-100/70">Ask the Super Admin for a new QR code, or sign in with your email and password.</p>
        <button type="button" onClick={() => { dropCodeFromUrl(); onDone() }}
          className="mt-8 rounded-2xl bg-gold-400 px-5 py-3 font-semibold text-brand-950">Sign in with email instead</button>
      </Screen>
    )
  }

  // iPhone in Safari: add to the Home Screen first, then open the app from there.
  return (
    <Screen>
      <p className="text-sm text-brand-100/75">Hi{person?.full_name ? ',' : ''}</p>
      <h1 className="text-2xl font-semibold leading-tight">{person?.full_name ?? 'Welcome'}</h1>
      {person?.branch_name && <p className="text-sm text-gold-200">{person.branch_name}</p>}
      <div className="mt-6 rounded-3xl bg-white p-5 text-slate-800 shadow-2xl">
        <p className="font-semibold text-slate-900">Install the app first</p>
        <ol className="mt-3 space-y-3 text-sm">
          <li className="flex gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Share className="size-4" /></span><span>Tap the <b>Share</b> button at the bottom of Safari.</span></li>
          <li className="flex gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><PlusSquare className="size-4" /></span><span>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</span></li>
          <li className="flex gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Smartphone className="size-4" /></span><span>Open <b>{app.name}</b> from your Home Screen. You are signed in automatically.</span></li>
        </ol>
        <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">If the app opens at the sign-in screen instead, tap <b>Scan QR code</b> there and scan this code again.</p>
      </div>
      <button type="button" onClick={() => setUseSafari(true)} className="mt-5 text-sm text-brand-100/80 underline underline-offset-4">
        Use it in Safari instead (the app on the Home Screen will ask for a password)
      </button>
    </Screen>
  )
}

// After a QR sign-in in the browser: a banner that installs the app (Android / Chrome) or explains
// how (iPhone / others). Closes for good once dismissed or installed.
export function InstallAppBanner({ role }) {
  const [show, setShow] = useState(() => window.sessionStorage.getItem(installFlag(role)) === '1' && !isStandalone())
  const [prompt, setPrompt] = useState(() => window.__tritonInstallPrompt ?? null)

  useEffect(() => {
    const onReady = () => setPrompt(window.__tritonInstallPrompt ?? null)
    const onInstalled = () => close()
    window.addEventListener('triton-installable', onReady)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('triton-installable', onReady)
      window.removeEventListener('appinstalled', onInstalled)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function close() {
    window.sessionStorage.removeItem(installFlag(role))
    setShow(false)
  }

  if (!show) return null

  const install = async () => {
    if (!prompt) return
    prompt.prompt()
    await prompt.userChoice.catch(() => null)
    window.__tritonInstallPrompt = null
    setPrompt(null)
    close()
  }

  return (
    <div className="fixed inset-x-0 top-0 z-[65] flex justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <div role="dialog" aria-label="Install the app" className="flex w-full max-w-md items-start gap-3 rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-slate-200">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[linear-gradient(160deg,#0b5556,#073a3b)] text-gold-300"><Download className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900">Install the {QR_APPS[role]?.name} app</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {prompt
              ? 'Add it to your phone so it opens like an app, signed in.'
              : isIos()
                ? 'Tap Share, then Add to Home Screen. (On iPhone the installed app asks for your password once.)'
                : 'Open your browser menu and choose "Install app" or "Add to Home screen".'}
          </p>
          {prompt && (
            <button type="button" onClick={install} className="mt-3 rounded-xl bg-gold-400 px-4 py-2 text-sm font-semibold text-brand-950">Install app</button>
          )}
        </div>
        <button type="button" onClick={close} className="grid size-8 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-slate-100" aria-label="Not now">
          <X className="size-4" />
        </button>
      </div>
    </div>
  )
}

// A code from a scanned QR: one of our app links (/employee?c=..., /branch-app?c=...), or the bare code.
export function codeFromScan(text) {
  const value = (text ?? '').trim()
  if (/^[A-Za-z0-9_-]{20,100}$/.test(value)) return value
  try {
    const url = new URL(value, window.location.origin)
    const code = url.searchParams.get('c')
    if (Object.values(QR_APPS).some((a) => url.pathname.startsWith(a.path)) && code && /^[A-Za-z0-9_-]{20,100}$/.test(code)) return code
  } catch {
    // not a link
  }
  return null
}

// Full-screen camera that reads a QR code. parse(text) returns what onCode gets, or null for a QR
// that is not ours (default: a sign-in code).
export function QrScanner({
  onCode, onClose, parse = codeFromScan, title = 'Scan your QR sign-in code',
  help = 'Point the camera at the QR code on your card.', wrong = 'That QR code is not a Triton sign-in code.',
}) {
  const videoRef = useRef(null)
  const [error, setError] = useState('')
  const [hint, setHint] = useState('')
  // The camera starts once; the latest callbacks are read through a ref, so a parent re-render
  // (e.g. a live refresh behind the scanner) does not restart it.
  const latest = useRef({ onCode, parse, wrong })
  latest.current = { onCode, parse, wrong }

  useEffect(() => {
    let controls = null
    let stopped = false
    ;(async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError('The camera needs the app to be opened over https.')
        return
      }
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser')
        if (stopped) return // closed (or React's dev double start) before the camera opened
        const reader = new BrowserQRCodeReader()
        controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' } } },
          videoRef.current,
          (result) => {
            if (!result || stopped) return
            const code = latest.current.parse(result.getText())
            if (!code) {
              setHint(latest.current.wrong)
              return
            }
            stopped = true
            navigator.vibrate?.(40)
            controls?.stop()
            latest.current.onCode(code)
          },
        )
        if (stopped) controls.stop()
      } catch (err) {
        setError(/denied|NotAllowed/i.test(String(err?.name ?? err?.message))
          ? 'Camera permission was blocked. Allow the camera for this app in the phone settings, then try again.'
          : `Could not start the camera: ${err?.message ?? err}`)
      }
    })()
    return () => {
      stopped = true
      controls?.stop()
    }
  }, [])

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-slate-950 text-white" role="dialog" aria-modal="true" aria-label="Scan QR code">
      <div className="flex items-center gap-3 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <p className="flex-1 text-sm font-semibold">{title}</p>
        <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-white/10" aria-label="Close camera"><X className="size-5" /></button>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <video ref={videoRef} className="absolute inset-0 size-full object-cover" playsInline muted />
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="size-64 rounded-3xl shadow-[0_0_0_9999px_rgba(2,6,23,0.55)] ring-4 ring-gold-400" />
        </div>
      </div>
      <div className="px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center">
        {error
          ? <p className="text-sm text-rose-300">{error}</p>
          : <p className="text-sm text-slate-300">{hint || help}</p>}
      </div>
    </div>
  )
}

// "Scan QR code" on an app's sign-in screen.
export function ScanQrButton({ onCode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="my-4 flex items-center gap-3 text-xs text-slate-400">
        <span className="h-px flex-1 bg-slate-200" /> or <span className="h-px flex-1 bg-slate-200" />
      </div>
      <button type="button" onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-3 text-sm font-semibold text-white hover:bg-brand-600">
        <QrCode className="size-5" aria-hidden="true" /> Scan QR code
      </button>
      <p className="mt-2 text-center text-xs text-slate-500">Got a QR sign-in card? Scan it to sign in without a password.</p>
      {open && <QrScanner onCode={(code) => { setOpen(false); onCode(code) }} onClose={() => setOpen(false)} />}
    </>
  )
}

// Wraps an app: runs a QR sign-in when the URL has ?c=<code>, otherwise renders children(scan), where
// scan(code) starts one (pass it to ScanQrButton).
export function QrGate({ role, children }) {
  const [code, setCode] = useState(qrCodeFromUrl)
  if (code) return <QrSignIn role={role} code={code} onDone={() => setCode(null)} />
  return (
    <>
      {/* The Employee and Accountant apps have their own install sheet, after any sign-in (InstallApp.jsx). */}
      {!['employee', 'accountant'].includes(role) && <InstallAppBanner role={role} />}
      {children(setCode)}
    </>
  )
}
