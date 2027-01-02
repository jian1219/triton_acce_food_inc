import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowLeftRight, Camera, CheckCircle2, Clock3, Expand, Loader2, ScanFace, Search, ShieldCheck,
  Shrink, Timer, UserRoundX, Users, Wifi, WifiOff, X,
} from 'lucide-react'
import DeviceGate from '../../components/DeviceGate'
import { QrGate, ScanQrButton } from '../../components/QrSignIn'
import { BrandMark, Button, cx } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { writeWorkspace } from '../../lib/session'
import { combineFaceEmbeddings, findFaceMatch, findFrameCandidate } from '../../lib/localFaceRecognition'
import ManagerDrawer from './attendance/ManagerDrawer'
import { ENROLL_STEPS, captureEnrollment, useFaceCamera } from './attendance/faceCapture'
import { NEXT_TEXT, RESULT_TEXT, STATUS_TEXT, beep, manilaTime, manilaToday, overtimeAction, overtimeHours, tabletApi } from './attendance/tabletApi'
import { LIVE, useLiveRefresh } from '../../lib/liveUpdates'

const SCAN_COOLDOWN_MS = 60_000 // the same person is not scanned twice within a minute
const ERROR_COOLDOWN_MS = 20_000
const OVERTIME_SCAN_SECONDS = 20 // after tapping Overtime, how long the tablet waits for a face
const TIME_OUTS = ['half_day', 'present', 'present_late']
const OVERTIME_CARD_SECONDS = 15 // the Overtime button closes on its own

// The database writes scan windows as '2026-12-28 10:45:00'; show them as '10:45 AM'.
const friendlyError = (message) => String(message ?? '').replace(/\d{4}-\d{2}-\d{2} (\d{2}):(\d{2})(:\d{2}(\.\d+)?)?/g, (_, h, m) =>
  new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, Number(h), Number(m))))
const MIN_FACE_WIDTH = 0.16 // face must fill this much of the frame (walking past far away is ignored)
// Accuracy: only match a face turned at most this much from the camera (side views match poorly),
// and only save after this many frames in a row agree. Those frames are then averaged into one
// steadier template and matched again, so one lucky frame cannot punch the wrong person.
const MAX_MATCH_YAW = 0.35
const CONFIRM_FRAMES = 3
// Daily learning: only very sure matches teach the tablet today's look.
const LEARN_MIN_SIMILARITY = 0.6
const LEARN_MIN_MARGIN = 0.2
const SETTINGS_KEY = 'tafi-attendance-tablet-settings'

const TONES = {
  green: { ring: 'ring-emerald-400', bg: 'bg-emerald-500', soft: 'bg-emerald-500/15 text-emerald-300', icon: CheckCircle2 },
  amber: { ring: 'ring-amber-400', bg: 'bg-amber-500', soft: 'bg-amber-500/15 text-amber-300', icon: Clock3 },
  red: { ring: 'ring-rose-400', bg: 'bg-rose-500', soft: 'bg-rose-500/15 text-rose-300', icon: AlertTriangle },
  slate: { ring: 'ring-slate-400', bg: 'bg-slate-600', soft: 'bg-white/10 text-slate-300', icon: CheckCircle2 },
}

function loadSettings() {
  try {
    return { autoScan: true, sound: true, ...JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || '{}') }
  } catch {
    return { autoScan: true, sound: true }
  }
}

const SESSION_ERROR = /session is invalid or expired|invalid or expired/i
const RECOVER_KEY = 'tafi-kiosk-last-recover'

// The tablet's session ended on the server: drop it and reload, so the app starts a fresh one
// (the device sign-in itself stays). At most once every 2 minutes, so it cannot loop.
function recoverSession() {
  const last = Number(window.sessionStorage.getItem(RECOVER_KEY) || 0)
  if (Date.now() - last < 120_000) return false
  window.sessionStorage.setItem(RECOVER_KEY, String(Date.now()))
  writeWorkspace(null)
  window.location.reload()
  return true
}

// Small portrait JPEG of what the camera sees right now (mirrored, like the screen), for the
// scan log. About 240 x 320 px, ~10-20 KB.
function snapshotOf(video, { width = 240, height = 320, quality = 0.7 } = {}) {
  try {
    if (!video?.videoWidth) return null
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    const scale = Math.max(width / video.videoWidth, height / video.videoHeight)
    const dw = video.videoWidth * scale
    const dh = video.videoHeight * scale
    ctx.translate(width, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(video, (width - dw) / 2, (height - dh) / 2, dw, dh)
    return canvas.toDataURL('image/jpeg', quality)
  } catch {
    return null
  }
}

const initialsOf = (name = '') => name.replace(/,/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

// Keep the tablet screen on while the kiosk is open.
function useWakeLock(active) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return undefined
    let lock = null
    let cancelled = false
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request('screen')
      } catch {
        lock = null
      }
      if (cancelled) lock?.release().catch(() => {})
    }
    const onVisible = () => { if (document.visibilityState === 'visible') request() }
    request()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      lock?.release().catch(() => {})
    }
  }, [active])
}

function ClockFace({ compact = false }) {
  const now = useClock()
  const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).format(now)
  const seconds = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', second: '2-digit' }).format(now).padStart(2, '0')
  const date = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'long', month: 'long', day: 'numeric' }).format(now)
  return (
    <div>
      <p className={cx('font-semibold tracking-tight text-white tabular-nums drop-shadow', compact ? 'text-4xl lg:text-5xl' : 'text-5xl sm:text-6xl')}>
        {time}<span className={cx('ml-1 text-white/60', compact ? 'text-lg' : 'text-2xl')}>{seconds}</span>
      </p>
      <p className="mt-1 text-sm font-medium text-white/80 drop-shadow">{date}</p>
    </div>
  )
}

function ResultCard({ result, onClose }) {
  const tone = TONES[result.tone] ?? TONES.slate
  const Icon = tone.icon
  return (
    <div className="absolute inset-0 z-20 grid place-items-center bg-slate-950/70 p-6 backdrop-blur-sm" role="status" aria-live="assertive">
      <div className={cx('w-full max-w-md rounded-[2rem] bg-brand-900 p-8 text-center text-white shadow-2xl ring-4', tone.ring)}>
        <span className={cx('mx-auto grid size-24 place-items-center rounded-full text-3xl font-bold text-white', tone.bg)}>
          {result.name ? initialsOf(result.name) : <Icon className="size-12" />}
        </span>
        {result.name && <p className="mt-5 text-2xl font-semibold">{result.name}</p>}
        <p className={cx('mx-auto mt-3 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-base font-semibold', tone.soft)}>
          <Icon className="size-5" /> {result.title}
        </p>
        {result.time && <p className="mt-4 text-5xl font-semibold tabular-nums">{result.time}</p>}
        {result.note && <p className="mt-4 text-sm text-slate-300">{result.note}</p>}
        {result.next && <p className="mt-2 text-xs uppercase tracking-wider text-slate-400">{result.next}</p>}
        <button type="button" onClick={onClose} className="mt-6 text-xs text-slate-500 underline-offset-2 hover:underline">Close</button>
      </div>
    </div>
  )
}

// The employee has already timed out: their name and one big Overtime button in the middle.
function OvertimeCard({ overtime, busy, onPress, onClose }) {
  const [left, setLeft] = useState(OVERTIME_CARD_SECONDS)
  useEffect(() => {
    if (busy) return undefined
    const timer = window.setTimeout(() => (left > 1 ? setLeft(left - 1) : onClose()), 1000)
    return () => window.clearTimeout(timer)
  }, [left, busy, onClose])
  const ending = overtime.action === 'out'
  return (
    <div className="absolute inset-0 z-20 grid place-items-center overflow-y-auto bg-slate-950/80 p-5 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Overtime ${overtime.name}`}>
      <div className="w-full max-w-md rounded-[2rem] bg-brand-900 p-6 text-center text-white shadow-2xl ring-4 ring-gold-400 sm:p-8">
        <p className="text-sm font-semibold uppercase tracking-wider text-gold-300">{ending ? 'Overtime is running' : 'Already timed out'}</p>
        <p className="mt-2 text-2xl font-semibold">{overtime.name}</p>
        {ending && <p className="mt-2 text-base text-slate-300">Overtime time in: <span className="font-semibold text-white">{manilaTime(overtime.startedAt)}</span></p>}
        <button type="button" onClick={onPress} disabled={busy}
          className="mt-6 flex w-full flex-col items-center gap-2 rounded-3xl bg-gold-400 px-5 py-7 text-brand-950 shadow-lg transition hover:bg-gold-300 active:scale-[0.98] disabled:opacity-70">
          {busy ? <Loader2 className="size-10 animate-spin" /> : <Timer className="size-10" />}
          <span className="text-2xl font-bold">{ending ? 'Overtime time out' : 'Overtime'}</span>
          <span className="text-lg font-semibold">{overtime.name}</span>
        </button>
        <p className="mt-4 text-sm text-slate-300">{ending ? 'Tap the button to end your overtime.' : 'Working overtime? Tap the button to start.'}</p>
        <button type="button" onClick={onClose} disabled={busy} className="mt-4 rounded-full bg-white/10 px-6 py-3 text-sm font-semibold hover:bg-white/15 disabled:opacity-60">Not now ({left})</button>
      </div>
    </div>
  )
}

// The Overtime button was tapped: the next face is for overtime, not for a normal time in / out.
function OvertimeScanBar({ busy, hint, onClose }) {
  const [left, setLeft] = useState(OVERTIME_SCAN_SECONDS)
  useEffect(() => {
    if (busy) return undefined
    const timer = window.setTimeout(() => (left > 1 ? setLeft(left - 1) : onClose()), 1000)
    return () => window.clearTimeout(timer)
  }, [left, busy, onClose])
  return (
    <div className="absolute inset-x-4 bottom-4 z-10 rounded-3xl bg-brand-900 p-5 text-center text-white shadow-2xl ring-4 ring-gold-400" role="status">
      <p className="flex items-center justify-center gap-2 text-2xl font-bold text-gold-300"><Timer className="size-7" /> Overtime</p>
      <p className="mt-1 text-lg font-semibold">Look at the camera</p>
      <p className="mt-1 min-h-5 text-sm text-slate-300">{hint || 'For employees who have finished their shift'}</p>
      <button type="button" onClick={onClose} disabled={busy} className="mt-3 rounded-full bg-white/10 px-6 py-3 text-sm font-semibold hover:bg-white/15 disabled:opacity-60">Cancel ({left})</button>
    </div>
  )
}

function EnrollOverlay({ target, phase, step, hint, error, photo, onStart, onCancel, onRetry }) {
  const [agreed, setAgreed] = useState(false)
  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-between p-5 sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <div className="rounded-2xl bg-slate-950/70 px-4 py-3 text-white backdrop-blur">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gold-400">
            {target.requestId ? 'Remote enrollment request' : 'Face enrollment'} · {target.slot === 2 ? 'Look 2' : 'Everyday look'}
          </p>
          <p className="text-lg font-semibold">{target.name}</p>
          <p className="text-xs text-slate-300">{target.code}</p>
        </div>
        <Button tone="subtle" icon={X} onClick={onCancel}>Cancel</Button>
      </div>

      {phase === 'consent' && (
        <div className="mx-auto w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
          <h3 className="text-lg font-semibold text-slate-900">Before we start</h3>
          <ul className="mt-3 space-y-2 text-sm text-slate-600">
            <li>• Only <strong>{target.name}</strong> in front of the camera.</li>
            <li>• Good light on the face, hair away from the eyes, no mask or cap.</li>
            <li>• Follow the 5 steps: look straight, turn a little, look straight…</li>
            <li>• At the end the tablet takes one clear photo of the face for the records.</li>
          </ul>
          <label className="mt-4 flex items-start gap-3 rounded-2xl bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-slate-200">
            <input type="checkbox" className="mt-0.5 size-5 accent-gold-500" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>The employee is here and agrees to face enrollment for attendance: a face template and one enrollment photo are saved.</span>
          </label>
          <Button className="mt-4 w-full py-3" icon={ScanFace} disabled={!agreed} onClick={onStart}>Start capture</Button>
        </div>
      )}

      {phase === 'capturing' && (
        <div className="mx-auto w-full max-w-lg rounded-3xl bg-brand-950/75 p-5 text-center text-white backdrop-blur">
          <div className="flex justify-center gap-2">
            {ENROLL_STEPS.map((item, index) => (
              <span key={item.id} className={cx('h-2 w-10 rounded-full transition',
                index < step ? 'bg-emerald-400' : index === step ? 'bg-gold-400' : 'bg-white/20')} />
            ))}
          </div>
          <p className="mt-4 flex items-center justify-center gap-2 text-2xl font-semibold">
            {ENROLL_STEPS[step]?.pose !== 'center' && <ArrowLeftRight className="size-6 text-gold-400" />}
            {hint}
          </p>
          <p className="mt-1 text-xs text-slate-400">Step {step + 1} of {ENROLL_STEPS.length}</p>
        </div>
      )}

      {phase === 'saving' && (
        <div className="mx-auto flex items-center gap-3 rounded-3xl bg-brand-950/75 px-6 py-4 text-white backdrop-blur">
          <Loader2 className="size-5 animate-spin" /> Saving face…
        </div>
      )}

      {phase === 'photo' && (
        <div className="mx-auto w-full max-w-lg rounded-3xl bg-brand-950/75 p-5 text-center text-white backdrop-blur">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gold-400">Enrollment photo</p>
          <p className="mt-2 text-2xl font-semibold">{hint || 'Look straight at the camera'}</p>
          <p className="mt-1 text-xs text-slate-400">Face template saved. Now one clear photo for the records.</p>
        </div>
      )}

      {phase === 'done' && (
        <div className="mx-auto w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-2xl">
          <span className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-500 text-white"><CheckCircle2 className="size-9" /></span>
          {photo && <img src={photo} alt={`Enrollment photo of ${target.name}`} className="mx-auto mt-3 h-40 w-30 rounded-2xl object-cover ring-1 ring-slate-200" />}
          <h3 className="mt-3 text-lg font-semibold text-slate-900">{target.name} is enrolled</h3>
          <p className="mt-1 text-sm text-slate-600">They can now time in and out by looking at the camera.</p>
          <Button className="mt-4 w-full py-3" onClick={onCancel}>Done</Button>
        </div>
      )}

      {phase === 'error' && (
        <div className="mx-auto w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-2xl">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-amber-100 text-amber-600"><AlertTriangle className="size-7" /></span>
          <p className="mt-3 text-sm text-slate-700">{error}</p>
          <div className="mt-4 flex gap-2">
            <Button tone="subtle" className="flex-1" onClick={onCancel}>Close</Button>
            <Button className="flex-1" icon={ScanFace} onClick={onRetry}>Try again</Button>
          </div>
        </div>
      )}
    </div>
  )
}

const DtrRow = memo(function DtrRow({ employee, progress, record, overtime }) {
  const status = progress?.attendance_status ?? record?.status ?? 'not_marked'
  const invalid = progress?.is_invalid
  const times = [
    ['In', progress?.shift_1_in_at], ['Out', progress?.shift_1_out_at],
    ['In', progress?.shift_2_in_at], ['Out', progress?.shift_2_out_at],
  ].filter(([, at]) => at)
  const inside = times.length % 2 === 1
  const onOvertime = overtime?.some((o) => !o.time_out_at)
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className={cx('relative grid size-10 shrink-0 place-items-center rounded-2xl text-xs font-bold',
        inside ? 'bg-emerald-500/20 text-emerald-300' : times.length ? 'bg-sky-500/15 text-sky-300' : 'bg-white/5 text-slate-400')}>
        {initialsOf(employee.employee_name)}
        {inside && <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full bg-emerald-400 ring-2 ring-brand-700" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-white">{employee.employee_name}</p>
        {times.length ? (
          <p className="truncate text-xs text-slate-400">
            {times.map(([label, at], index) => <span key={index} className="mr-2">{label} <span className="text-slate-200">{manilaTime(at)}</span></span>)}
          </p>
        ) : (
          <p className="text-xs text-slate-500">{employee.profile_count ? 'No scan yet' : 'Face not enrolled'}</p>
        )}
        {overtime?.map((o) => (
          <p key={o.overtime_id} className="text-xs text-gold-300">
            Overtime {manilaTime(o.time_in_at)} – {o.time_out_at ? `${manilaTime(o.time_out_at)} · ${overtimeHours(o.hours)}` : 'now'}
          </p>
        ))}
      </div>
      <span className={cx('shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold',
        invalid ? 'bg-rose-500/15 text-rose-300'
          : onOvertime ? 'bg-gold-400/20 text-gold-300'
          : inside ? 'bg-emerald-500/15 text-emerald-300'
            : status !== 'not_marked' ? 'bg-sky-500/15 text-sky-300' : 'bg-white/5 text-slate-500')}>
        {invalid ? 'Review' : onOvertime ? 'Overtime' : inside ? 'On duty' : STATUS_TEXT[status] ?? status}
      </span>
    </li>
  )
})

function AttendanceKiosk({ workspace }) {
  const { signOut } = useAuth()
  const token = workspace.profile?.session_token
  const branchName = workspace.profile?.branch_name || workspace.branch_name || 'Branch'
  const online = useOnline()
  const camera = useFaceCamera()
  const { videoRef, status: cameraStatus, read, readPresence } = camera
  const frameRef = useRef(null)

  const [date, setDate] = useState(manilaToday)
  const [roster, setRoster] = useState([])
  const [templates, setTemplates] = useState([])
  const [progress, setProgress] = useState([])
  const [records, setRecords] = useState([])
  const [overtimes, setOvertimes] = useState([])
  const [locked, setLocked] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)

  const [settings, setSettingsState] = useState(loadSettings)
  const setSettings = (next) => {
    setSettingsState(next)
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
  }

  // Live face box: moved directly on the page (no re-render), with a CSS glide for smoothness.
  const boxRef = useRef(null)
  const [faceSeen, setFaceSeen] = useState(false)
  const [hint, setHint] = useState('')
  const [result, setResult] = useState(null)
  const [overtime, setOvertime] = useState(null) // Overtime button: { code, name, action, startedAt, photo, similarity }
  const [recent, setRecent] = useState([])
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [showList, setShowList] = useState(true)
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement))

  const [managerOpen, setManagerOpen] = useState(false)
  const [unlock, setUnlock] = useState(null)
  const [enroll, setEnroll] = useState(null) // { target, phase, step, hint, error }
  const [request, setRequest] = useState(null) // enrollment sent by TAFI Admin
  const enrollAbort = useRef(null)

  const [overtimeMode, setOvertimeMode] = useState(false) // the Overtime button was tapped
  const overtimeCooldown = useRef(new Map()) // employee code → time; only after an overtime scan
  const cooldown = useRef(new Map()) // employee code → { until, refused: the reason a scan was not recorded }
  const busyRef = useRef(false)
  const lastMatch = useRef({ code: null, count: 0, misses: 0, embeddings: [] })

  const idleRef = useRef(true)
  useEffect(() => { idleRef.current = !busy && !result && !overtime && !overtimeMode && !enroll && !managerOpen }, [busy, result, overtime, overtimeMode, enroll, managerOpen])

  useWakeLock(cameraStatus === 'ready')

  // All-day kiosk: restart once a night (about 3 AM Manila, when nobody is scanning) so the tablet
  // picks up new versions and starts fresh; also after 26 hours open, whatever the time.
  useEffect(() => {
    const openedAt = Date.now()
    const timer = window.setInterval(() => {
      const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', hourCycle: 'h23' }).format(new Date()))
      const openHours = (Date.now() - openedAt) / 3_600_000
      if (idleRef.current && ((hour === 3 && openHours > 1) || openHours > 26)) window.location.reload()
    }, 5 * 60_000)
    return () => window.clearInterval(timer)
  }, [])

  // ---- data ---------------------------------------------------------------------------------
  const refreshDay = useCallback(async () => {
    tabletApi.overtimeToday(token, date).then((rows) => setOvertimes(rows ?? [])).catch(() => {})
    const [nextProgress, nextRecords] = await Promise.all([tabletApi.progress(token, date), tabletApi.attendance(token, date)])
    setProgress(nextProgress ?? [])
    setRecords(nextRecords ?? [])
  }, [token, date])

  const refreshFaces = useCallback(async () => {
    const [nextRoster, nextTemplates] = await Promise.all([tabletApi.roster(token), tabletApi.templates(token)])
    setRoster(nextRoster ?? [])
    setTemplates(nextTemplates ?? [])
  }, [token])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [mode, isLocked] = await Promise.all([tabletApi.mode(token, date), tabletApi.periodLocked(token, date)])
        if (!isLocked && mode !== 'facial') await tabletApi.setFacialMode(token, date)
        await Promise.all([refreshFaces(), refreshDay()])
        if (!cancelled) {
          setLocked(isLocked)
          setLoadError('')
        }
      } catch (error) {
        if (SESSION_ERROR.test(error.message) && recoverSession()) return
        if (!cancelled) setLoadError(error.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [token, date, refreshDay, refreshFaces])

  // Day list every 30 s, faces every 2 min, new day at midnight (Manila), and right away when the
  // tablet wakes up or comes back online.
  useEffect(() => {
    const onError = (error) => { if (SESSION_ERROR.test(error?.message ?? '')) recoverSession() }
    const refreshAll = () => {
      setDate(manilaToday())
      refreshDay().then(() => setLoadError('')).catch(onError)
      refreshFaces().catch(onError)
    }
    const onVisible = () => { if (document.visibilityState === 'visible') refreshAll() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', refreshAll)
    const day = window.setInterval(() => refreshDay().catch(onError), 30_000)
    const faces = window.setInterval(() => refreshFaces().catch(onError), 120_000)
    const midnight = window.setInterval(() => {
      const today = manilaToday()
      setDate((current) => (current === today ? current : today))
    }, 30_000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', refreshAll)
      window.clearInterval(day)
      window.clearInterval(faces)
      window.clearInterval(midnight)
    }
  }, [refreshDay, refreshFaces])

  // A face enrolled or changed elsewhere (e.g. the Face Enroll phone app): reload faces at once.
  useLiveRefresh([LIVE.faceTemplates], () => refreshFaces().catch(() => {}), 1500)

  // Start the camera straight away (works when permission was given before).
  const startCamera = camera.start
  useEffect(() => { startCamera() }, [startCamera])

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  // Enrollment requests sent remotely (TAFI Admin or Super Admin).
  useEffect(() => {
    if (enroll) return undefined
    let cancelled = false
    const poll = async () => {
      try {
        const next = await tabletApi.pollRequest(token)
        if (!cancelled) setRequest(next)
      } catch {
        // ignore; tried again on the next tick
      }
    }
    poll()
    const timer = window.setInterval(poll, 10_000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [token, enroll])

  // Alert sound once when a new remote enrollment request shows up.
  const requestId = request?.request_id
  useEffect(() => {
    if (requestId && settings.sound) beep('ok')
  }, [requestId, settings.sound])

  const rosterByCode = useMemo(() => new Map(roster.map((e) => [e.employee_code, e])), [roster])
  const progressByCode = useMemo(() => new Map(progress.map((p) => [p.employee_code, p])), [progress])
  const recordByCode = useMemo(() => new Map(records.map((r) => [r.employee_code, r])), [records])

  const overtimeByCode = useMemo(() => {
    const map = new Map()
    ;[...overtimes].reverse().forEach((o) => map.set(o.employee_code, [...(map.get(o.employee_code) ?? []), o]))
    return map
  }, [overtimes])

  // ---- scanning -------------------------------------------------------------------------------
  const punch = useCallback(async (code, match = null, embedding = null) => {
    const employee = rosterByCode.get(code)
    const name = employee?.employee_name ?? code
    const photo = snapshotOf(videoRef.current) // the moment of the scan
    busyRef.current = true
    setBusy(true)
    try {
      const scan = await tabletApi.scan(token, date, code)
      const outcome = scan?.result
      // Already timed out: ask before anything is recorded.
      const action = overtimeAction(outcome)
      if (action) {
        if (settings.sound) beep('ok')
        setOvertime({ code, name, action, startedAt: scan.started_at, photo, similarity: match?.similarity })
        return
      }
      if (photo && !['already_recorded', 'invalid'].includes(outcome)) {
        tabletApi.savePunchPhoto(token, code, photo, match?.similarity).catch(() => {})
      }
      cooldown.current.set(code, { until: Date.now() + SCAN_COOLDOWN_MS, refused: '' })
      const text = RESULT_TEXT[outcome] ?? { title: 'Saved', tone: 'green' }
      let after = null
      try {
        const nextProgress = await tabletApi.progress(token, date)
        setProgress(nextProgress ?? [])
        after = (nextProgress ?? []).find((p) => p.employee_code === code)
        tabletApi.attendance(token, date).then((rows) => setRecords(rows ?? [])).catch(() => {})
      } catch {
        // the punch is saved; the list refreshes on the next tick
      }
      const late = after?.late_minutes > 0 && /late/.test(outcome) ? `Late by ${after.late_minutes} min` : ''
      const time = manilaTime(new Date())
      if (settings.sound) beep(text.tone === 'red' ? 'error' : 'ok')
      setResult({ tone: text.tone, title: text.title, name, time, note: [text.note || late, TIME_OUTS.includes(outcome) && 'Working overtime? Tap the Overtime button.'].filter(Boolean).join(' · '), next: NEXT_TEXT[after?.next_action] ?? '' })
      // Learn today's look from a very sure match (the server keeps at most one sample a day).
      if (embedding && match && !['already_recorded', 'invalid'].includes(outcome)
        && match.similarity >= LEARN_MIN_SIMILARITY && match.margin >= LEARN_MIN_MARGIN) {
        tabletApi.learnFace(token, code, embedding)
          .then((learned) => { if (learned) refreshFaces().catch(() => {}) })
          .catch(() => {})
      }
      if (outcome !== 'already_recorded') {
        setRecent((list) => [{ code, name, title: text.title, tone: text.tone, at: new Date().toISOString() }, ...list].slice(0, 6))
      }
    } catch (error) {
      if (SESSION_ERROR.test(error.message) && recoverSession()) return
      cooldown.current.set(code, { until: Date.now() + ERROR_COOLDOWN_MS, refused: friendlyError(error.message) })
      if (settings.sound) beep('error')
      setResult({ tone: 'red', title: 'Not recorded', name, note: friendlyError(error.message) })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [date, rosterByCode, settings.sound, token, refreshFaces, videoRef])

  const closeOvertime = useCallback(() => {
    setOvertime((current) => {
      if (current) cooldown.current.set(current.code, { until: Date.now() + SCAN_COOLDOWN_MS, refused: '' })
      return null
    })
  }, [])

  const closeOvertimeMode = useCallback(() => setOvertimeMode(false), [])

  // action: 'in' | 'out' from the button in the center, 'auto' from the Overtime button on the left
  const saveOvertime = useCallback(async ({ code, name, action, photo, similarity }) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      const saved = await tabletApi.overtime(token, code, action, photo, similarity)
      const text = RESULT_TEXT[saved.result]
      overtimeCooldown.current.set(code, Date.now() + SCAN_COOLDOWN_MS)
      // The next part of the shift is already open: let them scan again right away to time in.
      if (saved.time_in_open) cooldown.current.delete(code)
      else cooldown.current.set(code, { until: Date.now() + SCAN_COOLDOWN_MS, refused: '' })
      if (settings.sound) beep('ok')
      setResult({
        tone: text.tone, title: text.title, name, time: manilaTime(saved.recorded_at),
        note: saved.result === 'overtime_in' ? 'When you finish, tap Overtime and scan again to time out.'
          : `${manilaTime(saved.started_at)} – ${manilaTime(saved.ended_at)} · ${overtimeHours(saved.hours)} of overtime`,
        next: saved.time_in_open ? 'Next: scan again for your time in (2nd shift)' : '',
      })
      setRecent((list) => [{ code, name, title: text.title, tone: text.tone, at: new Date().toISOString() }, ...list].slice(0, 6))
      refreshDay().catch(() => {})
    } catch (error) {
      if (SESSION_ERROR.test(error.message) && recoverSession()) return
      if (action !== 'auto') cooldown.current.set(code, { until: Date.now() + ERROR_COOLDOWN_MS, refused: friendlyError(error.message) })
      if (settings.sound) beep('error')
      setResult({ tone: 'red', title: 'Not recorded', name, note: friendlyError(error.message) })
    } finally {
      setOvertime(null)
      setOvertimeMode(false)
      busyRef.current = false
      setBusy(false)
    }
  }, [token, settings.sound, refreshDay])

  const startOvertimeScan = () => {
    setResult(null)
    setHint('')
    lastMatch.current = { code: null, count: 0, misses: 0, embeddings: [] }
    setOvertimeMode(true)
  }

  const scanFace = useCallback((code, match, embedding) => (overtimeMode
    ? saveOvertime({ code, name: rosterByCode.get(code)?.employee_name ?? code, action: 'auto', photo: snapshotOf(videoRef.current), similarity: match.similarity })
    : punch(code, match, embedding)), [overtimeMode, saveOvertime, punch, rosterByCode, videoRef])

  // Close the result card on its own.
  useEffect(() => {
    if (!result) return undefined
    const timer = window.setTimeout(() => setResult(null), result.tone === 'red' ? 6000 : 3500)
    return () => window.clearTimeout(timer)
  }, [result])

  // Strict match: decides who is recorded (the averaged face, or a single tap-to-scan frame).
  const matchFrame = useCallback((frame) => {
    if (!frame?.embedding || !camera.humanRef.current) return null
    return findFaceMatch(camera.humanRef.current, frame.embedding, templates)
  }, [camera.humanRef, templates])
  // Looser per-frame check while frames are gathered: each frame only has to point at the same
  // person; matchFrame on their average still decides.
  const frameCandidate = useCallback((frame) => {
    if (!frame?.embedding || !camera.humanRef.current) return null
    return findFrameCandidate(camera.humanRef.current, frame.embedding, templates)
  }, [camera.humanRef, templates])

  // Place the face box over the video (object-fit: cover), in the video's own mirrored layer.
  const placeBox = useCallback((box) => {
    const el = boxRef.current
    const video = videoRef.current
    const frame = frameRef.current
    setFaceSeen(Boolean(box))
    if (!el) return
    if (!box || !video?.videoWidth || !frame) {
      el.style.opacity = '0'
      return
    }
    const fw = frame.clientWidth
    const fh = frame.clientHeight
    const scale = Math.max(fw / video.videoWidth, fh / video.videoHeight)
    const dw = video.videoWidth * scale
    const dh = video.videoHeight * scale
    el.style.opacity = '1'
    el.style.transform = `translate(${(fw - dw) / 2 + box.x * dw}px, ${(fh - dh) / 2 + box.y * dh}px)`
    el.style.width = `${box.width * dw}px`
    el.style.height = `${box.height * dh}px`
  }, [videoRef])

  // Live loop. Most frames only run the quick face finder (smooth preview, light on the tablet);
  // the full read (mesh + face template) runs only when one face is close enough to match.
  const scanning = cameraStatus === 'ready' && !enroll
  useEffect(() => {
    if (!scanning) {
      if (!enroll) placeBox(null)
      return undefined
    }
    let alive = true
    let timer
    let closeFace = false
    const tick = async () => {
      if (!alive) return
      let delay = 300
      try {
        const canMatch = (settings.autoScan || overtimeMode) && !busyRef.current && !result && !overtime && !locked && templates.length > 0
        const frame = closeFace && canMatch ? await read() : await readPresence()
        if (!alive) return
        placeBox(frame?.box ?? null)
        closeFace = frame?.count === 1 && (frame.box?.width ?? 0) >= MIN_FACE_WIDTH
        if (frame?.count) delay = 120

        if (!frame || frame.count === 0) {
          lastMatch.current = { code: null, count: 0, misses: 0, embeddings: [] }
          setHint('')
        } else if (frame.count > 1) {
          setHint('One person at a time, please')
        } else if ((frame.box?.width ?? 0) < MIN_FACE_WIDTH) {
          setHint('Come a little closer')
        } else if (!frame.embedding) {
          // quick check only: the full read follows on the next tick
        } else if (canMatch && frame.yaw !== null && Math.abs(frame.yaw) > MAX_MATCH_YAW) {
          lastMatch.current = { code: null, count: 0, misses: lastMatch.current.misses, embeddings: [] }
          setHint('Look straight at the camera')
        } else if (canMatch) {
          const match = frameCandidate(frame)
          if (!match) {
            lastMatch.current = { code: null, count: 0, misses: lastMatch.current.misses + 1, embeddings: [] }
            setHint(lastMatch.current.misses >= 4 ? 'Face not recognized — ask the manager to enroll you' : 'Hold still…')
          } else if (overtimeMode && (overtimeCooldown.current.get(match.employeeCode) ?? 0) > Date.now()) {
            setHint(`${rosterByCode.get(match.employeeCode)?.employee_name ?? ''} — overtime already scanned just now`)
          } else if (!overtimeMode && (cooldown.current.get(match.employeeCode)?.until ?? 0) > Date.now()) {
            const name = rosterByCode.get(match.employeeCode)?.employee_name ?? ''
            const { refused } = cooldown.current.get(match.employeeCode)
            setHint(refused ? `${name} — not recorded: ${refused}` : `${name} — already scanned just now`)
          } else {
            const same = lastMatch.current.code === match.employeeCode
            const embeddings = [...(same ? lastMatch.current.embeddings : []), frame.embedding]
            lastMatch.current = { code: match.employeeCode, count: embeddings.length, misses: 0, embeddings }
            setHint('Hold still…')
            // Several agreeing frames in a row, then the averaged face must still match the same person.
            if (embeddings.length >= CONFIRM_FRAMES) {
              lastMatch.current = { code: null, count: 0, misses: 0, embeddings: [] }
              let fused = null
              try { fused = combineFaceEmbeddings(embeddings) } catch { fused = null }
              const confirmed = fused ? matchFrame({ embedding: fused }) : null
              if (confirmed?.employeeCode === match.employeeCode) {
                setHint('')
                await scanFace(confirmed.employeeCode, confirmed, fused)
              } else {
                setHint('Hold still…')
              }
            }
          }
        } else if (!settings.autoScan) {
          setHint('Tap “Scan” to time in or out')
        }
      } catch {
        if (alive) placeBox(null)
      } finally {
        if (alive) timer = window.setTimeout(tick, delay)
      }
    }
    tick()
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [scanning, enroll, read, readPresence, placeBox, settings.autoScan, result, overtime, locked, templates.length, matchFrame, frameCandidate, scanFace, overtimeMode, rosterByCode])

  const scanNow = async () => {
    if (busyRef.current || overtime) return
    const frame = await read()
    if (!frame || frame.count !== 1) {
      setResult({ tone: 'red', title: frame?.count > 1 ? 'More than one face' : 'No face found', note: 'Stand in front of the camera, one person at a time.' })
      return
    }
    const match = matchFrame(frame)
    if (!match) {
      if (settings.sound) beep('error')
      setResult({ tone: 'red', title: 'Face not recognized', note: 'Try better light, or ask the manager to enroll your face.' })
      return
    }
    await scanFace(match.employeeCode, match, frame.embedding)
  }

  // ---- enrollment -----------------------------------------------------------------------------
  const openEnroll = (employee, slot) => {
    setManagerOpen(false)
    setEnroll({ target: { code: employee.employee_code, name: employee.employee_name, slot }, phase: 'consent', step: 0, hint: '' })
  }

  const openRequest = () => {
    if (!request) return
    setEnroll({
      target: { code: request.employee_code, name: request.employee_name, slot: request.profile_slot ?? 1, requestId: request.request_id },
      phase: 'consent', step: 0, hint: '',
    })
  }

  const runEnroll = async () => {
    if (cameraStatus !== 'ready') {
      setEnroll((current) => ({ ...current, phase: 'error', error: 'Start the camera first.' }))
      return
    }
    const controller = { aborted: false }
    enrollAbort.current = controller
    setEnroll((current) => ({ ...current, phase: 'capturing', step: 0, hint: ENROLL_STEPS[0].label, error: '' }))
    try {
      const embedding = await captureEnrollment(read, ({ step, hint: nextHint, box }) => {
        if (controller.aborted) return
        placeBox(box ?? null)
        setEnroll((current) => current && ({ ...current, step, hint: nextHint ?? current.hint }))
      }, controller)
      if (controller.aborted) return
      setEnroll((current) => ({ ...current, phase: 'saving' }))
      const target = enroll.target
      if (target.requestId) {
        await tabletApi.saveForRequest(token, target.requestId, embedding)
        setRequest(null)
      } else {
        await tabletApi.saveFace(token, unlock?.token, target.code, target.slot, embedding)
        setUnlock((current) => current && ({ ...current, expires_at: new Date(Date.now() + 10 * 60000).toISOString() }))
      }
      refreshFaces().catch(() => {})
      const photo = await takeEnrollPhoto(controller)
      if (controller.aborted) return
      if (photo) tabletApi.saveFacePhoto(token, target.code, target.slot, photo).catch(() => {})
      if (settings.sound) beep('ok')
      setEnroll((current) => current && ({ ...current, phase: 'done', photo }))
    } catch (error) {
      if (controller.aborted) return
      if (/unlock/i.test(error.message)) setUnlock(null)
      setEnroll((current) => current && ({ ...current, phase: 'error', error: error.message }))
    }
  }

  // Clear photo after enrollment: waits (up to 8 s) for one face looking straight and close enough,
  // counts down, then takes a 480 x 640 picture.
  const takeEnrollPhoto = async (controller) => {
    const say = (hint) => setEnroll((current) => current && ({ ...current, phase: 'photo', hint }))
    say('Look straight at the camera')
    const deadline = Date.now() + 8000
    let steady = 0
    while (Date.now() < deadline && steady < 3) {
      if (controller.aborted) return null
      const frame = await read().catch(() => null)
      const good = frame?.count === 1 && (frame.box?.width ?? 0) >= MIN_FACE_WIDTH
        && frame.yaw !== null && Math.abs(frame.yaw) <= 0.15
      placeBox(frame?.box ?? null)
      steady = good ? steady + 1 : 0
      if (!good) say(frame?.count > 1 ? 'Only one person, please' : 'Look straight at the camera')
      await new Promise((resolve) => window.setTimeout(resolve, 200))
    }
    for (const count of ['3', '2', '1']) {
      if (controller.aborted) return null
      say(`Photo in ${count}…`)
      await new Promise((resolve) => window.setTimeout(resolve, 600))
    }
    placeBox(null)
    return snapshotOf(videoRef.current, { width: 480, height: 640, quality: 0.85 })
  }

  const closeEnroll = async () => {
    if (enrollAbort.current) enrollAbort.current.aborted = true
    const wasRequest = enroll?.target.requestId && enroll.phase !== 'done'
    const fromManager = enroll && !enroll.target.requestId
    if (wasRequest) {
      await tabletApi.cancelRequest(token, enroll.target.requestId).catch(() => {})
      setRequest(null)
    }
    setEnroll(null)
    if (fromManager && unlock) setManagerOpen(true)
  }

  const lockManager = useCallback(() => {
    setUnlock((current) => {
      if (current) tabletApi.lock(token, current.token).catch(() => {})
      return null
    })
  }, [token])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else document.documentElement.requestFullscreen?.().catch(() => {})
  }

  // ---- view -----------------------------------------------------------------------------------
  const enrolledCount = roster.filter((e) => e.profile_count > 0).length
  const onDuty = progress.filter((p) => [p.shift_1_in_at, p.shift_1_out_at, p.shift_2_in_at, p.shift_2_out_at].filter(Boolean).length % 2 === 1).length
  const scannedToday = progress.filter((p) => p.shift_1_in_at).length
  const sortedRoster = useMemo(() => roster
    .filter((e) => !query.trim() || `${e.employee_name} ${e.employee_code}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
    const rank = (e) => {
      if (overtimeByCode.get(e.employee_code)?.some((o) => !o.time_out_at)) return 0
      const p = progressByCode.get(e.employee_code)
      const count = [p?.shift_1_in_at, p?.shift_1_out_at, p?.shift_2_in_at, p?.shift_2_out_at].filter(Boolean).length
      return count % 2 === 1 ? 0 : count ? 1 : 2
    }
    return rank(a) - rank(b) || a.employee_name.localeCompare(b.employee_name)
  }), [roster, query, progressByCode, overtimeByCode])

  const canOvertime = cameraStatus === 'ready' && !locked && !enroll && !busy && !overtime && templates.length > 0

  const stats = (
    <div className="grid grid-cols-3 gap-2 md:landscape:grid-cols-1">
      <div className="rounded-2xl bg-emerald-500/10 p-3 md:landscape:flex md:landscape:items-center md:landscape:justify-between">
        <p className="text-2xl font-semibold tabular-nums text-emerald-300">{onDuty}</p>
        <p className="text-[11px] text-emerald-200/70">On duty now</p>
      </div>
      <div className="rounded-2xl bg-sky-500/10 p-3 md:landscape:flex md:landscape:items-center md:landscape:justify-between">
        <p className="text-2xl font-semibold tabular-nums text-sky-300">{scannedToday}</p>
        <p className="text-[11px] text-sky-200/70">Came in today</p>
      </div>
      <div className="rounded-2xl bg-white/5 p-3 md:landscape:flex md:landscape:items-center md:landscape:justify-between">
        <p className="text-2xl font-semibold tabular-nums">{enrolledCount}<span className="text-sm text-slate-500">/{roster.length}</span></p>
        <p className="text-[11px] text-slate-400">Faces enrolled</p>
      </div>
    </div>
  )

  const recentList = recent.length > 0 && (
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Just now</p>
      <ul className="space-y-1.5">
        {recent.slice(0, 4).map((item) => (
          <li key={`${item.code}-${item.at}`} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-xs">
            <span className={cx('size-2 shrink-0 rounded-full', TONES[item.tone]?.bg)} />
            <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
            <span className="shrink-0 tabular-nums text-slate-300">{manilaTime(item.at)}</span>
          </li>
        ))}
      </ul>
    </div>
  )

  const banners = (
    <>
      {!online && <p className="rounded-xl bg-rose-600 px-4 py-2 text-center text-sm font-medium">No internet. Scans cannot be saved until the tablet is back online.</p>}
      {locked && <p className="rounded-xl bg-amber-500 px-4 py-2 text-center text-sm font-semibold text-slate-950">This payroll period is locked. Scanning is off — contact TAFI Admin.</p>}
      {loadError && <p className="rounded-xl bg-rose-600 px-4 py-2 text-center text-sm font-medium">{loadError}</p>}
    </>
  )

  return (
    <div className="flex min-h-[100dvh] flex-col bg-brand-950 text-white md:landscape:h-[100dvh] md:landscape:overflow-hidden">
      {/* Top bar (portrait only; on a landscape tablet these sit in the left column) */}
      <header className="flex items-center gap-3 border-b border-white/5 px-4 py-3 sm:px-6 md:landscape:hidden">
        <BrandMark size="sm" />
        <span className="hidden h-6 w-px bg-white/10 sm:block" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{branchName}</p>
          <p className="text-[11px] text-brand-100/75">Face attendance · DTR</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className={cx('hidden items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium sm:inline-flex',
            online ? 'bg-emerald-500/10 text-emerald-300' : 'bg-rose-500/15 text-rose-300')}>
            {online ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />} {online ? 'Online' : 'Offline'}
          </span>
          <button type="button" onClick={() => setShowList((v) => !v)} className="hidden rounded-xl bg-white/5 p-2.5 text-brand-50/90 hover:bg-white/10 md:landscape:block" aria-label={showList ? 'Hide today list' : 'Show today list'} title="Today list">
            <Users className="size-5" />
          </button>
          <button type="button" onClick={toggleFullscreen} className="rounded-xl bg-white/5 p-2.5 text-brand-50/90 hover:bg-white/10" aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} title="Full screen">
            {fullscreen ? <Shrink className="size-5" /> : <Expand className="size-5" />}
          </button>
          <button type="button" onClick={() => setManagerOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-gold-400 px-3.5 py-2.5 text-sm font-semibold text-brand-950 hover:bg-gold-300">
            <ShieldCheck className="size-5" /> <span className="hidden sm:inline">Manager</span>
          </button>
        </div>
      </header>

      <div className="space-y-2 px-4 pt-3 empty:hidden sm:px-6 md:landscape:hidden">{banners}</div>

      {/* Landscape tablet: clock and controls | tall camera in the middle, from the top edge
          (right under the tablet's front camera) | today's DTR. */}
      <div className={cx('flex flex-1 flex-col gap-4 p-4 sm:p-6 md:landscape:min-h-0 md:landscape:flex-row md:landscape:gap-0 md:landscape:p-0', !showList && 'md:landscape:justify-center')}>
        <aside className="hidden w-64 shrink-0 flex-col gap-4 overflow-y-auto p-4 md:landscape:flex lg:w-72">
          <div className="flex items-center gap-2">
            <BrandMark size="sm" />
          </div>
          <div>
            <p className="truncate text-sm font-semibold">{branchName}</p>
            <p className="text-[11px] text-slate-400">Face attendance · DTR</p>
          </div>
          <ClockFace compact />
          {banners}
          <button type="button" onClick={startOvertimeScan} disabled={!canOvertime} aria-pressed={overtimeMode}
            className={cx('flex w-full shrink-0 items-center gap-3 rounded-2xl px-4 py-4 text-left transition active:scale-[0.98] disabled:opacity-50',
              overtimeMode ? 'bg-gold-300 text-brand-950 ring-4 ring-gold-400/40' : 'bg-gold-400 text-brand-950 hover:bg-gold-300')}>
            <Timer className="size-8 shrink-0" aria-hidden="true" />
            <span><span className="block text-xl font-bold leading-tight">Overtime</span><span className="block text-xs">Tap, then scan your face</span></span>
          </button>
          {stats}
          {recentList}
          <div className="mt-auto space-y-2 pt-2">
            <span className={cx('flex items-center justify-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium',
              online ? 'bg-emerald-500/10 text-emerald-300' : 'bg-rose-500/15 text-rose-300')}>
              {online ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />} {online ? 'Online' : 'Offline'}
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowList((v) => !v)} className="rounded-xl bg-white/5 p-2.5 text-slate-300 hover:bg-white/10" aria-label={showList ? 'Hide today list' : 'Show today list'} title="Today list">
                <Users className="size-5" />
              </button>
              <button type="button" onClick={toggleFullscreen} className="rounded-xl bg-white/5 p-2.5 text-slate-300 hover:bg-white/10" aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} title="Full screen">
                {fullscreen ? <Shrink className="size-5" /> : <Expand className="size-5" />}
              </button>
              <button type="button" onClick={() => setManagerOpen(true)} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gold-400 px-3 py-2.5 text-sm font-semibold text-brand-950 hover:bg-gold-300">
                <ShieldCheck className="size-5" /> Manager
              </button>
            </div>
          </div>
        </aside>

        {/* Camera */}
        <section ref={frameRef} className="relative min-h-[60vh] overflow-hidden rounded-[2rem] bg-brand-900 ring-1 ring-white/10 md:landscape:aspect-[3/4] md:landscape:h-full md:landscape:max-w-[55%] md:landscape:min-h-0 md:landscape:shrink-0 md:landscape:rounded-none md:landscape:ring-0">
          <div className="absolute inset-0 -scale-x-100">
            <video ref={videoRef} autoPlay muted playsInline className={cx('size-full object-cover', cameraStatus !== 'ready' && cameraStatus !== 'model' && 'opacity-0')} aria-label="Camera" />
            <div ref={boxRef} aria-hidden="true"
              className={cx('pointer-events-none absolute left-0 top-0 rounded-[28%] border-4 opacity-0 transition-[transform,width,height,opacity] duration-200 ease-out will-change-transform',
                enroll ? 'border-gold-400' : 'border-emerald-400 shadow-[0_0_0_9999px_rgba(2,6,23,0.25)]')} />
          </div>

          {/* Face guide */}
          {cameraStatus === 'ready' && !faceSeen && !result && (
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-[58%] w-auto -translate-x-1/2 -translate-y-1/2 aspect-[3/4] rounded-[50%] border-4 border-dashed border-white/25" />
          )}

          {cameraStatus === 'model' && (
            <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-brand-950/75 px-6 py-5 text-center backdrop-blur">
              <Loader2 className="mx-auto size-8 animate-spin text-gold-400" />
              <p className="mt-3 font-semibold">Getting face recognition ready…</p>
              <p className="mt-1 text-xs text-slate-400">First time on this tablet can take a minute. After that it is quick.</p>
            </div>
          )}

          {cameraStatus !== 'ready' && cameraStatus !== 'model' && (
            <div className="absolute inset-0 grid place-items-center p-6 text-center">
              <div className="max-w-sm">
                {cameraStatus === 'starting' ? (
                  <>
                    <Loader2 className="mx-auto size-10 animate-spin text-gold-400" />
                    <p className="mt-4 font-semibold">Starting camera…</p>
                    <p className="mt-1 text-sm text-slate-400">Tap “Allow” if the tablet asks to use the camera.</p>
                  </>
                ) : (
                  <>
                    <span className="mx-auto grid size-16 place-items-center rounded-3xl bg-white/5"><Camera className="size-8 text-slate-300" /></span>
                    <p className="mt-4 font-semibold">Camera is off</p>
                    {camera.error && <p className="mt-1 text-sm text-rose-300">{camera.error}</p>}
                    <Button className="mt-5 px-6 py-3" icon={Camera} onClick={camera.start}>Start camera</Button>
                  </>
                )}
              </div>
            </div>
          )}

          {!enroll && (
            <>
              <div className="pointer-events-none absolute left-5 top-5 sm:left-7 sm:top-6 md:landscape:hidden"><ClockFace /></div>
              <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 bg-gradient-to-t from-brand-950/95 via-brand-950/60 to-transparent p-5 pt-16 pb-[var(--bottom-clear)] text-center sm:px-6 sm:pt-20">
                <div>
                  <p className="text-xl font-semibold leading-snug sm:text-2xl">{settings.autoScan ? 'Look at the camera to time in or out' : 'Stand in front of the camera, then tap Scan'}</p>
                  <p className={cx('mt-1 min-h-5 text-sm', hint.startsWith('Face not') ? 'text-amber-300' : 'text-slate-300')}>
                    {loading ? 'Loading employees…' : templates.length === 0 ? 'No faces are enrolled yet — tap Manager to enroll employees.' : hint || (settings.autoScan ? 'Hands-free scanning is on' : '')}
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-400"><Camera className="size-3" /> A photo is saved with each time in / out</p>
                </div>
                <div className="flex gap-3">
                  <button type="button" onClick={startOvertimeScan} disabled={!canOvertime}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-white/15 px-4 py-4 text-base font-semibold text-white ring-1 ring-white/25 hover:bg-white/20 disabled:opacity-50 md:landscape:hidden">
                    <Timer className="size-5" aria-hidden="true" /> Overtime
                  </button>
                  <Button className="flex-1 py-4 text-base" icon={busy ? undefined : ScanFace} loading={busy}
                    disabled={cameraStatus !== 'ready' || locked || !templates.length} onClick={scanNow}>
                    Scan
                  </Button>
                </div>
              </div>
            </>
          )}

          {enroll && (
            <EnrollOverlay target={enroll.target} phase={enroll.phase} step={enroll.step} hint={enroll.hint} error={enroll.error} photo={enroll.photo}
              onStart={runEnroll} onRetry={runEnroll} onCancel={closeEnroll} />
          )}

          {overtimeMode && !enroll && !result && <OvertimeScanBar busy={busy} hint={hint} onClose={closeOvertimeMode} />}

          {overtime && <OvertimeCard key={`${overtime.code}-${overtime.action}`} overtime={overtime} busy={busy} onPress={() => saveOvertime(overtime)} onClose={closeOvertime} />}

          {result && <ResultCard result={result} onClose={() => setResult(null)} />}

          {request && !enroll && (
            <div className="absolute inset-x-4 top-32 z-10 rounded-3xl md:landscape:top-4 bg-white p-4 text-slate-900 shadow-2xl">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gold-600">Enrollment request</p>
              <p className="mt-1 font-semibold">Enroll {request.employee_name}</p>
              <p className="text-xs text-slate-500">{request.profile_slot === 2 ? 'Second look' : 'Everyday look'} · {request.employee_code}</p>
              <div className="mt-3 flex gap-2">
                <Button className="flex-1 py-2 text-xs" icon={ScanFace} onClick={openRequest}>Start</Button>
                <Button tone="subtle" className="py-2 text-xs" onClick={() => tabletApi.cancelRequest(token, request.request_id).finally(() => setRequest(null))}>Dismiss</Button>
              </div>
            </div>
          )}
        </section>

        {/* Today */}
        {showList && (
          <aside className="flex min-h-[50vh] flex-col overflow-hidden rounded-[2rem] bg-brand-900 ring-1 ring-white/10 md:landscape:m-3 md:landscape:min-h-0 md:landscape:min-w-0 md:landscape:flex-1">
            <div className="space-y-3 p-4 md:landscape:hidden">
              {stats}
              {recentList}
            </div>

            <div className="flex items-center gap-2 border-t border-white/5 px-4 pt-3 md:landscape:border-t-0 md:landscape:pt-4">
              <p className="text-sm font-semibold">Today’s DTR</p>
              <div className="relative ml-auto w-44">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search"
                  className="w-full rounded-xl bg-white/5 py-1.5 pl-8 pr-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-gold-400" aria-label="Search employees" />
              </div>
            </div>
            <ul className="min-h-0 flex-1 divide-y divide-white/5 overflow-y-auto pb-[var(--bottom-clear)]">
              {loading ? (
                <li className="p-6 text-center text-sm text-slate-500">Loading…</li>
              ) : sortedRoster.length === 0 ? (
                <li className="flex flex-col items-center gap-2 p-8 text-center text-sm text-slate-500"><UserRoundX className="size-6" /> No employees</li>
              ) : sortedRoster.map((employee) => (
                <DtrRow key={employee.employee_code} employee={employee}
                  progress={progressByCode.get(employee.employee_code)} record={recordByCode.get(employee.employee_code)}
                  overtime={overtimeByCode.get(employee.employee_code)} />
              ))}
            </ul>
          </aside>
        )}
      </div>

      <ManagerDrawer
        open={managerOpen}
        token={token}
        unlock={unlock}
        roster={roster}
        settings={settings}
        onSettings={setSettings}
        onUnlocked={setUnlock}
        onLock={lockManager}
        onClose={() => setManagerOpen(false)}
        onEnroll={openEnroll}
        onRosterChanged={refreshFaces}
        onSignOut={signOut}
      />
    </div>
  )
}

// Separate link for the branch tablet: /attendance (installable as its own app).
// Signed in with an attendance-device account, the session can only reach the attendance
// functions of its own branch (enforced in the database). Branch Admins may also open it.
export default function AttendanceTablet() {
  return (
    <QrGate role="attendance_device">{(scan) => (
    <DeviceGate
      roles={['attendance_device', 'branch_admin']}
      icon={ScanFace}
      title="Face attendance"
      description="Sign in with this branch's tablet account. Employees then time in and out by looking at the camera."
      manifest="/attendance.webmanifest"
      appTitle="Triton Attendance"
      belowSignIn={<ScanQrButton onCode={scan} />}
    >
      {(workspace) => <AttendanceKiosk key={workspace.profile?.session_token} workspace={workspace} />}
    </DeviceGate>
    )}</QrGate>
  )
}
