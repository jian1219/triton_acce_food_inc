import { useCallback, useEffect, useState } from 'react'
import { Download, ExternalLink, MoreVertical, PlusSquare, Share, Smartphone } from 'lucide-react'
import { isInstalledApp } from '../lib/nativeApp'

// Installing a web app (Employee, Super Admin) on a phone. Browsers never let a website install itself: the
// person always confirms once. So right after a sign-in (password or QR) the browser's own install
// question opens by itself when the browser allows it; otherwise a sheet shows one Install button,
// or the steps for this browser. src/main.jsx keeps the browser's install offer.

const EMPLOYEE_LATER_KEY = 'triton-employee-install-later'
const LATER_MS = 24 * 60 * 60 * 1000
// Chrome makes its install offer only after about 30 seconds of use. No offer by then: show steps.
const NO_OFFER_MS = 35_000

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isAndroid = () => /Android/i.test(navigator.userAgent)
// Messenger, Facebook, Instagram and other apps open links in a small browser that cannot install.
const isInsideOtherApp = () => /FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|TikTok|musical_ly|; wv\)/i.test(navigator.userAgent)
// Opens this page in Chrome itself (Android only).
const chromeLink = () => `intent://${window.location.host}${window.location.pathname}#Intent;scheme=https;package=com.android.chrome;end`

const saidLater = (key) => {
  try { return Date.now() - Number(window.localStorage.getItem(key) || 0) < LATER_MS } catch { return false }
}
const rememberLater = (key) => {
  try { window.localStorage.setItem(key, String(Date.now())) } catch { /* private window: ask again next time */ }
}

// Chrome on Android can tell whether this app is already on the phone (related_applications in
// the app's manifest in public/).
const alreadyInstalled = async () => {
  try { return (await navigator.getInstalledRelatedApps?.())?.length > 0 } catch { return false }
}

// { offer, install }: install() shows the browser's question and returns 'accepted', 'dismissed',
// or 'blocked' when the browser wants a tap first (the offer can then still be used).
function useInstallOffer() {
  const [offer, setOffer] = useState(() => window.__tritonInstallPrompt ?? null)
  useEffect(() => {
    const update = () => setOffer(window.__tritonInstallPrompt ?? null)
    const installed = () => { window.__tritonInstallPrompt = null; update() }
    window.addEventListener('triton-installable', update)
    window.addEventListener('appinstalled', installed)
    return () => {
      window.removeEventListener('triton-installable', update)
      window.removeEventListener('appinstalled', installed)
    }
  }, [])
  const install = useCallback(async () => {
    const event = window.__tritonInstallPrompt
    if (!event) return 'blocked'
    try {
      await event.prompt()
    } catch {
      return 'blocked'
    }
    const choice = await event.userChoice.catch(() => null)
    window.__tritonInstallPrompt = null
    setOffer(null)
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed'
  }, [])
  return { offer, install }
}

function Step({ icon: Icon, children }) {
  return (
    <li className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon className="size-5" aria-hidden="true" /></span>
      <span>{children}</span>
    </li>
  )
}

const bigButton = 'flex w-full items-center justify-center gap-2 rounded-2xl bg-gold-400 px-5 py-4 text-base font-semibold text-brand-950'

// The Install button, or what to do in this browser.
function InstallSteps({ offer, onInstall }) {
  if (offer) {
    return <button type="button" onClick={onInstall} className={bigButton}><Download className="size-5" aria-hidden="true" /> Install app</button>
  }
  if (isInsideOtherApp()) {
    return isAndroid() ? (
      <div className="space-y-3 text-sm text-slate-600">
        <p>This page was opened inside another app, which cannot install it. Open it in Chrome and sign in there.</p>
        <a href={chromeLink()} className={bigButton}><ExternalLink className="size-5" aria-hidden="true" /> Open in Chrome</a>
      </div>
    ) : <p className="text-sm text-slate-600">This page was opened inside another app, which cannot install it. Open its menu, choose <b>Open in Safari</b>, and sign in there.</p>
  }
  if (isIos()) {
    return (
      <ol className="space-y-3 text-sm text-slate-700">
        <Step icon={Share}>Tap the <b>Share</b> button.</Step>
        <Step icon={PlusSquare}>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</Step>
        <Step icon={Smartphone}>Open the new <b>Triton</b> icon on your Home Screen and sign in once.</Step>
      </ol>
    )
  }
  return (
    <ol className="space-y-3 text-sm text-slate-700">
      <Step icon={MoreVertical}>Tap the browser menu, usually <b>⋮</b> at the top right.</Step>
      <Step icon={PlusSquare}>Choose <b>Install app</b> or <b>Add to Home screen</b>. You may need to scroll down.</Step>
      <Step icon={Smartphone}>Not there? Look for the <b>Triton</b> icon among your apps. It may already be installed.</Step>
    </ol>
  )
}

// After a sign-in, in a phone's browser. "Not now" hides it for a day.
export function InstallAppSheet({ name = 'Triton Employee', laterKey = EMPLOYEE_LATER_KEY }) {
  const { offer, install } = useInstallOffer()
  const [open, setOpen] = useState(false)
  const wanted = !isInstalledApp() && (isAndroid() || isIos())

  const later = useCallback(() => { rememberLater(laterKey); setOpen(false) }, [laterKey])
  const run = useCallback(async () => {
    const result = await install()
    if (result === 'blocked') setOpen(true)
    else later()
  }, [install, later])

  useEffect(() => {
    if (!wanted || saidLater(laterKey)) return undefined
    // The tap on "Sign in" still counts for a few seconds: ask right away, without another tap.
    if (offer) {
      if (navigator.userActivation?.isActive) run()
      else setOpen(true)
      return undefined
    }
    let cancelled = false
    const noOfferComing = isIos() || isInsideOtherApp()
    const timer = window.setTimeout(async () => {
      if (!(await alreadyInstalled()) && !cancelled && !saidLater(laterKey)) setOpen(true)
    }, noOfferComing ? 0 : NO_OFFER_MS)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [wanted, offer, run, laterKey])

  useEffect(() => {
    const close = () => setOpen(false)
    window.addEventListener('appinstalled', close)
    return () => window.removeEventListener('appinstalled', close)
  }, [])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-[65] flex items-end justify-center bg-slate-950/60">
      <div role="dialog" aria-modal="true" aria-labelledby="install-title"
        className="w-full max-w-md rounded-t-3xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl">
        <div className="mb-5 flex items-center gap-4">
          <img src="/tafi-attendance-icon-192.png" alt="" className="size-14 shrink-0 rounded-2xl ring-1 ring-slate-200" />
          <div>
            <h2 id="install-title" className="text-lg font-semibold text-slate-900">Install {name}</h2>
            <p className="text-sm text-slate-500">Open it from your home screen, like any other app.</p>
          </div>
        </div>
        <InstallSteps offer={offer} onInstall={run} />
        <button type="button" onClick={later} className="mt-3 w-full rounded-2xl px-5 py-3 text-sm font-medium text-slate-500 hover:bg-slate-50">Not now</button>
      </div>
    </div>
  )
}

// The same, always available on the Profile page.
export function InstallAppPanel() {
  const { offer, install } = useInstallOffer()
  return <InstallSteps offer={offer} onInstall={install} />
}
