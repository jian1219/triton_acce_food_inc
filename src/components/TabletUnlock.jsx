import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, ChevronRight, Loader2, ScanQrCode, TriangleAlert, X } from 'lucide-react'
import { QrScanner } from './QrSignIn'
import { supabase } from '../lib/client'
import { cx } from './ui'

// Tablet QR unlock (migration 20261218450000_tablet_qr_unlock): the attendance tablet's Manager
// screen shows a QR with /tafi-app?unlock=<code>. Scanning it with "Unlock a tablet" in the TAFI
// Admin, Branch Admin or Store Manager phone app (or opening the link) approves it, and the tablet
// unlocks by itself. Branch Admin and Store Manager may unlock only their own branch's tablet.
const UNLOCK_CODE = /^[A-Za-z0-9_-]{20,100}$/
const UNLOCK_APPS = ['/tafi-app', '/branch-app', '/store-manager']

export function unlockCodeFrom(text) {
  const value = (text ?? '').trim()
  try {
    const url = new URL(value, window.location.origin)
    const code = url.searchParams.get('unlock')
    if (UNLOCK_APPS.some((path) => url.pathname.startsWith(path)) && code && UNLOCK_CODE.test(code)) return code
  } catch {
    // not a link
  }
  return null
}

export function useTabletUnlock() {
  const [state, setState] = useState(null) // { status: busy | ok | error, text }
  const approve = useCallback(async (code) => {
    setState({ status: 'busy', text: 'Unlocking the tablet…' })
    const { data, error } = await supabase.rpc('tablet_qr_unlock_approve', { p_code: code })
    if (error) setState({ status: 'error', text: error.message })
    else {
      navigator.vibrate?.(60)
      setState({ status: 'ok', text: `${data} tablet unlocked for 10 minutes. You can enroll faces on it now.` })
    }
  }, [])
  // Opened from the tablet QR link (?unlock=<code>).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const code = params.get('unlock')
    if (!code) return
    window.history.replaceState(null, '', window.location.pathname)
    if (UNLOCK_CODE.test(code)) approve(code)
  }, [approve])
  return { state, approve, clear: () => setState(null) }
}

export function UnlockNotice({ state, onClose }) {
  if (!state) return null
  const Icon = state.status === 'busy' ? Loader2 : state.status === 'ok' ? CheckCircle2 : TriangleAlert
  return (
    <div className={cx('mb-4 flex items-start gap-3 rounded-3xl p-4 text-sm shadow-sm ring-1',
      state.status === 'ok' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
        : state.status === 'error' ? 'bg-rose-50 text-rose-800 ring-rose-200' : 'bg-white text-slate-700 ring-slate-200')}>
      <Icon className={cx('mt-0.5 size-5 shrink-0', state.status === 'busy' && 'animate-spin')} />
      <p className="min-w-0 flex-1">{state.text}</p>
      {state.status !== 'busy' && <button type="button" onClick={onClose} aria-label="Close"><X className="size-4" /></button>}
    </div>
  )
}

export function UnlockTabletButton({ onClick }) {
  return (
    <button type="button" onClick={onClick}
      className="flex w-full items-center gap-4 rounded-3xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200/70 active:scale-[0.99]">
      <span className="grid size-12 place-items-center rounded-2xl bg-gold-100 text-gold-700"><ScanQrCode className="size-6" /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-slate-900">Unlock a tablet</span>
        <span className="block text-xs text-slate-500">Scan the QR on the attendance tablet&apos;s Manager screen</span>
      </span>
      <ChevronRight className="size-5 text-slate-300" />
    </button>
  )
}

export function TabletUnlockScanner({ onCode, onClose }) {
  return (
    <QrScanner
      title="Scan the tablet's unlock QR"
      help="Tap Manager on the attendance tablet, then point the camera at its QR code."
      wrong="That is not a tablet unlock QR code."
      parse={unlockCodeFrom}
      onClose={onClose}
      onCode={onCode}
    />
  )
}

// The whole thing in one card, for the Branch Admin and Store Manager home screens.
export function TabletUnlockCard() {
  const unlock = useTabletUnlock()
  const [scanning, setScanning] = useState(false)
  return (
    <div>
      <UnlockNotice state={unlock.state} onClose={unlock.clear} />
      <UnlockTabletButton onClick={() => setScanning(true)} />
      {scanning && (
        <TabletUnlockScanner
          onClose={() => setScanning(false)}
          onCode={(code) => { setScanning(false); unlock.approve(code) }}
        />
      )}
    </div>
  )
}
