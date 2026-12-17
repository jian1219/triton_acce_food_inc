import { useEffect, useRef, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'

/* global __APP_BUILD__ */
const CURRENT_BUILD = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : 'dev'
const CHECK_EVERY = 2 * 60 * 1000
// A new version is put in by itself only when nobody is in the middle of something:
// the app comes back after being in the background a while, or nobody touched it for a while.
const AWAY_LONG_ENOUGH = 5 * 60 * 1000
const IDLE_LONG_ENOUGH = 10 * 60 * 1000

async function latestBuild() {
  const response = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
  if (!response.ok) return null
  const data = await response.json().catch(() => null)
  return typeof data?.build === 'string' ? data.build : null
}

function isTyping() {
  const el = document.activeElement
  if (!el) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

function reloadOnce() {
  // Guards against a reload loop if the server keeps answering with an older file for a moment.
  const key = 'triton-app-update-reload'
  const last = Number(sessionStorage.getItem(key) || 0)
  if (Date.now() - last < 60 * 1000) return
  sessionStorage.setItem(key, String(Date.now()))
  window.location.reload()
}

// Keeps every open web page and phone app on the newest version without a manual refresh.
export default function AppUpdater() {
  const [ready, setReady] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const lastActivity = useRef(0)
  const hiddenAt = useRef(null)
  const readyRef = useRef(false)

  useEffect(() => {
    // After a deploy the old page may ask for files that no longer exist: load the new version.
    const onPreloadError = (event) => {
      event.preventDefault()
      reloadOnce()
    }
    window.addEventListener('vite:preloadError', onPreloadError)
    return () => window.removeEventListener('vite:preloadError', onPreloadError)
  }, [])

  useEffect(() => {
    if (!import.meta.env.PROD) return undefined
    let stopped = false
    lastActivity.current = Date.now()

    const check = async () => {
      if (stopped || readyRef.current || !navigator.onLine) return
      try {
        const build = await latestBuild()
        if (build && build !== CURRENT_BUILD && !stopped) {
          readyRef.current = true
          setReady(true)
        }
      } catch {
        // Offline or the server is busy: try again next time.
      }
    }

    const markActive = () => { lastActivity.current = Date.now() }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now()
        return
      }
      const away = hiddenAt.current ? Date.now() - hiddenAt.current : 0
      hiddenAt.current = null
      if (readyRef.current && away >= AWAY_LONG_ENOUGH) reloadOnce()
      else check().then(() => {
        if (readyRef.current && away >= AWAY_LONG_ENOUGH) reloadOnce()
      })
    }
    const idleTimer = window.setInterval(() => {
      if (readyRef.current && Date.now() - lastActivity.current >= IDLE_LONG_ENOUGH && !isTyping()) reloadOnce()
    }, 30 * 1000)
    const checkTimer = window.setInterval(check, CHECK_EVERY)
    const activity = ['pointerdown', 'keydown', 'touchstart', 'wheel']
    activity.forEach((name) => window.addEventListener(name, markActive, { passive: true }))
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', check)
    check()

    return () => {
      stopped = true
      window.clearInterval(idleTimer)
      window.clearInterval(checkTimer)
      activity.forEach((name) => window.removeEventListener(name, markActive))
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', check)
    }
  }, [])

  if (!ready || dismissed) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1000] flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div role="status" className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-4 py-3 text-white shadow-2xl ring-1 ring-gold-400/40">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gold-400 text-brand-950">
          <RefreshCw className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">A new version is ready</p>
          <p className="text-xs text-brand-100">Update now, or it updates by itself when you are not using it.</p>
        </div>
        <button type="button" onClick={() => window.location.reload()} className="shrink-0 rounded-full bg-gold-400 px-3.5 py-1.5 text-sm font-semibold text-brand-950 hover:bg-gold-300">
          Update
        </button>
        <button type="button" onClick={() => setDismissed(true)} aria-label="Later" className="shrink-0 rounded-full p-1 text-brand-100 hover:bg-white/10 hover:text-white">
          <X className="size-4" />
        </button>
      </div>
    </div>
  )
}
