import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight, Clock3, Loader2, ScanFace, Timer, WifiOff, X } from 'lucide-react'
import { supabase } from '../lib/client'
import { combineFaceEmbeddings } from '../lib/localFaceRecognition'
import { LIVE } from '../lib/liveUpdates'
import { useFaceCamera } from '../Pages/Devices/attendance/faceCapture'
import { NEXT_TEXT, RESULT_TEXT, manilaTime, overtimeAction, overtimeHours } from '../Pages/Devices/attendance/tabletApi'
import { useLoad } from '../Pages/Employee_Account/employeeUi'
import { cx } from './ui'

// Face attendance from the phone (Employee, Branch Admin and Store Manager apps) for days when the
// branch's attendance tablet is not used. The Super Admin turns it on per branch and sets its hours
// (Super Admin > Phone attendance; migration 20261219120000_phone_face_attendance). The face is read
// here and, like Check face and the attendance tablet, the database compares it with every
// employee of the branch and records the punch for whoever it clearly matches, with the tablet's
// shift rules, whichever account the phone is signed in to (migration
// 20261222100000_phone_face_attendance_identify). A small photo is kept for the Super Admin.

async function rpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

// Same limits as the attendance tablet. Holding a front camera very close bends the face
// (wide-angle lens), so it is not asked to be closer than the tablet asks.
const MAX_YAW = 0.35 // face turned at most this much from the camera
const MIN_FACE_WIDTH = 0.16 // face must fill this much of the frame
// Frames averaged into one reading. More frames smooth out blur and blinks on a phone camera.
const CONFIRM_FRAMES = 5
// A reading that does not match is not the end: the phone keeps scanning and checks again until
// this time is up (migration 20261222090000_phone_face_attendance_retry).
const TIMEOUT_MS = 25_000
// The Overtime button only works for a fresh scan; after this the face is read again.
const OVERTIME_MS = 30_000
const percent = (value) => `${Math.round(Number(value ?? 0) * 100)}%`
const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms))
const clock = (value) => {
  if (!value) return ''
  const [h, m] = value.split(':').map(Number)
  return new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, h, m))
}

// Small portrait JPEG of the camera picture, mirrored like the screen (~10-20 KB).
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

function FaceScan({ onDone, onClose }) {
  const camera = useFaceCamera({ facingMode: 'user' })
  const { videoRef, status, read, start } = camera
  const [hint, setHint] = useState('Starting the camera…')
  const [phase, setPhase] = useState('scanning') // scanning | saving | overtime | done | error
  const [outcome, setOutcome] = useState(null) // { result } or { error }
  const [round, setRound] = useState(0)
  const [overtime, setOvertime] = useState(null) // Overtime button: { action, name, startedAt, reading, photo, saving }
  const ready = status === 'ready'
  // Read through a ref: a refresh of the card behind the camera must not restart the scan.
  const onDoneRef = useRef(onDone)
  useEffect(() => { onDoneRef.current = onDone }, [onDone])

  useEffect(() => { start() }, [start])

  // The phase lives in a ref for the scan loop: changing it to "saving" must not cancel the loop
  // that is waiting for the save (that left the phone on "Checking your face…" after the punch
  // was already recorded).
  const phaseRef = useRef(phase)
  useEffect(() => { phaseRef.current = phase }, [phase])

  useEffect(() => {
    if (!ready || phaseRef.current !== 'scanning') return undefined
    let cancelled = false
    ;(async () => {
      const deadline = Date.now() + TIMEOUT_MS
      let embeddings = []
      let best = null // closest no-match reading: { similarity, other_similarity, needed }
      setHint('Look straight at the camera')
      while (!cancelled && Date.now() < deadline) {
        const frame = await read().catch(() => null)
        if (cancelled) return
        if (!frame || frame.count === 0) {
          embeddings = []
          setHint('No face found. Hold the phone in front of your face.')
        } else if (frame.count > 1) {
          embeddings = []
          setHint('Only your face, please')
        } else if ((frame.box?.width ?? 0) < MIN_FACE_WIDTH) {
          embeddings = []
          setHint('Move the phone a little closer')
        } else if (!frame.embedding || frame.yaw === null || Math.abs(frame.yaw) > MAX_YAW) {
          embeddings = []
          setHint('Look straight at the camera')
        } else {
          embeddings.push(frame.embedding)
          setHint('Hold still…')
          if (embeddings.length >= CONFIRM_FRAMES) {
            const photo = snapshotOf(videoRef.current)
            const reading = combineFaceEmbeddings(embeddings)
            embeddings = []
            phaseRef.current = 'saving'
            setPhase('saving')
            setHint('Checking your face…')
            let result
            try {
              result = await rpc('phone_face_attendance_punch', {
                p_embedding: reading, p_photo_base64: photo, p_retry: true, p_identify: true, p_overtime: 'ask',
              })
            } catch (err) {
              if (cancelled) return
              setOutcome({ error: err.message })
              setPhase('error')
              return
            }
            if (cancelled) return
            if (result?.result === 'no_match') {
              if (!best || Number(result.similarity) > Number(best.similarity)) best = result
              phaseRef.current = 'scanning'
              setPhase('scanning')
              setHint('Not yet — keep looking at the camera')
              await wait(300)
              continue
            }
            navigator.vibrate?.(60)
            // Already timed out: show the name and the Overtime button. Nothing is recorded yet.
            const action = overtimeAction(result?.result)
            if (action) {
              phaseRef.current = 'overtime'
              setOvertime({ action, name: result.employee_name, startedAt: result.started_at, reading, photo, saving: false })
              setHint('')
              setPhase('overtime')
              return
            }
            setOutcome({ result: result?.result, at: result?.recorded_at, name: result?.employee_name })
            setPhase('done')
            onDoneRef.current()
            return
          }
        }
        await wait(150)
      }
      if (!cancelled) {
        phaseRef.current = 'error'
        const score = best
          ? ` Closest reading: ${percent(best.similarity)} (needs ${percent(best.needed ?? 0.45)}${Number(best.other_similarity) > 0 ? `, and at least 8 points ahead of the next closest person, who was at ${percent(best.other_similarity)}` : ''}).`
          : ''
        setOutcome({
          error: best
            ? `The face was not recognized.${score} Face a light (not a window behind you), take off a cap or mask, and try again. If it keeps failing, ask your manager to enroll that person again with this phone.`
            : 'Could not see your face clearly. Face the camera in good light and try again.',
        })
        setPhase('error')
      }
    })()
    return () => { cancelled = true }
  }, [ready, read, videoRef, round])

  useEffect(() => {
    if (phase !== 'overtime' || overtime?.saving) return undefined
    const timer = window.setTimeout(() => {
      setOutcome({ error: 'The overtime button was not tapped. Scan your face again.' })
      setPhase('error')
    }, OVERTIME_MS)
    return () => window.clearTimeout(timer)
  }, [phase, overtime])

  const pressOvertime = async () => {
    if (overtime.saving) return
    setOvertime({ ...overtime, saving: true })
    try {
      const saved = await rpc('phone_face_attendance_punch', {
        p_embedding: overtime.reading, p_photo_base64: overtime.photo, p_retry: true, p_identify: true, p_overtime: overtime.action,
      })
      setOutcome({
        result: saved.result, name: saved.employee_name,
        note: overtime.action === 'in'
          ? `Started at ${manilaTime(saved.started_at)}. Scan again when you finish to time out your overtime.`
          : `${manilaTime(saved.started_at)} – ${manilaTime(saved.ended_at)} · ${overtimeHours(saved.hours)} of overtime.${saved.time_in_open ? ' Scan again now for your time in.' : ''}`,
      })
      setPhase('done')
      onDoneRef.current()
    } catch (err) {
      setOutcome({ error: err.message })
      setPhase('error')
    }
  }

  const retry = () => {
    phaseRef.current = 'scanning'
    setOutcome(null)
    setPhase('scanning')
    setRound((n) => n + 1)
  }

  const text = outcome?.result ? RESULT_TEXT[outcome.result] ?? { title: 'Saved', tone: 'green' } : null
  const toneClass = text?.tone === 'amber' ? 'text-amber-300' : text?.tone === 'red' ? 'text-rose-300' : 'text-emerald-300'

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-slate-950 text-white" role="dialog" aria-modal="true" aria-label="Face attendance">
      <div className="flex items-center gap-3 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <p className="flex-1 text-sm font-semibold">Face attendance</p>
        <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-white/10" aria-label="Close"><X className="size-5" /></button>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <div className="absolute inset-0 -scale-x-100">
          <video ref={videoRef} autoPlay muted playsInline className={cx('size-full object-cover', !ready && status !== 'model' && 'opacity-0')} aria-label="Camera" />
        </div>
        <div className="pointer-events-none absolute left-1/2 top-1/2 aspect-[3/4] h-[55%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-4 border-dashed border-white/40" />
        {!ready && phase === 'scanning' && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div className="rounded-3xl bg-slate-900/85 px-6 py-5">
              {status === 'error'
                ? <p className="text-sm text-rose-300">{camera.error}</p>
                : <><Loader2 className="mx-auto size-8 animate-spin text-gold-400" />
                  <p className="mt-3 font-semibold">{status === 'model' ? 'Getting face recognition ready…' : 'Starting the camera…'}</p>
                  {status === 'model' && <p className="mt-1 text-xs text-slate-400">The first time can take a minute.</p>}</>}
            </div>
          </div>
        )}
        {phase === 'overtime' && (
          <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-slate-950/85 p-6 text-center">
            <div className="w-full max-w-sm">
              <p className="text-sm font-semibold uppercase tracking-wider text-gold-300">{overtime.action === 'out' ? 'Overtime is running' : 'Already timed out'}</p>
              <p className="mt-2 text-xl font-semibold">{overtime.name}</p>
              {overtime.action === 'out' && <p className="mt-1 text-sm text-slate-300">Overtime time in: {manilaTime(overtime.startedAt)}</p>}
              <button type="button" onClick={pressOvertime} disabled={overtime.saving}
                className="mt-5 flex w-full flex-col items-center gap-1.5 rounded-3xl bg-gold-400 px-4 py-6 text-brand-950 active:scale-[0.98] disabled:opacity-70">
                {overtime.saving ? <Loader2 className="size-9 animate-spin" /> : <Timer className="size-9" />}
                <span className="text-xl font-bold">{overtime.action === 'out' ? 'Overtime time out' : 'Overtime'}</span>
                <span className="font-semibold">{overtime.name}</span>
              </button>
              <p className="mt-3 text-sm text-slate-300">{overtime.action === 'out' ? 'Tap the button to end your overtime.' : 'Working overtime? Tap the button to start.'}</p>
              <button type="button" onClick={onClose} disabled={overtime.saving} className="mt-4 rounded-full bg-white/10 px-6 py-2.5 text-sm font-semibold">Not now</button>
            </div>
          </div>
        )}
        {(phase === 'done' || phase === 'error') && (
          <div className="absolute inset-0 grid place-items-center bg-slate-950/80 p-6 text-center">
            <div className="max-w-sm">
              {phase === 'done'
                ? <CheckCircle2 className={cx('mx-auto size-14', toneClass)} />
                : <AlertTriangle className="mx-auto size-14 text-rose-300" />}
              <p className={cx('mt-3 text-xl font-semibold', phase === 'done' ? toneClass : 'text-rose-200')}>
                {phase === 'done' ? text.title : 'Not recorded'}
              </p>
              {phase === 'done' && outcome?.name && <p className="mt-1 text-lg font-semibold text-white">{outcome.name}</p>}
              <p className="mt-2 text-sm text-slate-300">
                {phase === 'done' ? (outcome.note ?? text.note ?? `Recorded at ${manilaTime(outcome.at)}.`) : outcome.error}
              </p>
              <div className="mt-5 flex justify-center gap-2">
                {phase === 'error' && <button type="button" onClick={retry} className="rounded-full bg-gold-400 px-5 py-2.5 text-sm font-semibold text-brand-950">Try again</button>}
                <button type="button" onClick={onClose} className="rounded-full bg-white/10 px-5 py-2.5 text-sm font-semibold">Close</button>
              </div>
            </div>
          </div>
        )}
      </div>
      <div className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 text-center">
        <p className="text-sm text-slate-300">{phase === 'saving' ? <><Loader2 className="mr-2 inline size-4 animate-spin" />{hint}</> : hint}</p>
      </div>
    </div>
  )
}

// Home-screen card. Shows nothing while phone face attendance is off for the branch.
export default function PhoneFaceAttendance() {
  const status = useLoad(() => rpc('phone_face_attendance_status'), [], { live: [LIVE.attendance, LIVE.overtime] })
  const [scanning, setScanning] = useState(false)
  const [checking, setChecking] = useState(false)
  const wifiRequired = Boolean(status.data?.wifi_required)

  // Store WiFi only (migration 20261228280000): look again when the phone gets a connection back or
  // the app is opened again.
  const reloadRef = useRef(status.reload)
  useEffect(() => { reloadRef.current = status.reload })
  useEffect(() => {
    if (!wifiRequired) return undefined
    const again = () => { if (document.visibilityState === 'visible') reloadRef.current() }
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.removeEventListener('online', again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [wifiRequired])

  const s = status.data
  if (!s?.enabled) return null
  const done = s.next === 'COMPLETE' || s.next === 'INVALID'
  // Anyone in the branch can scan on this phone (the face decides whose attendance it is), so
  // the button only waits for the open hours.
  const needsWifi = s.open_now && s.wifi_required && !s.on_store_wifi
  const canScan = s.open_now && !needsWifi
  const hours = `${clock(s.start_time)} – ${clock(s.end_time)}`
  const sub = !s.open_now ? `Works from ${hours} only`
    : needsWifi ? (checking ? 'Checking the WiFi…' : 'Connect to the store WiFi and turn off mobile data, then tap here')
    : s.overtime_state === 'open' ? 'Overtime is running · scan again to time out'
    : !s.enrolled ? `Scan any enrolled face · open ${hours}`
      : done ? (s.next === 'INVALID' ? 'Today needs TAFI Admin review' : 'All scans for today are done · scan again for overtime')
        : `${NEXT_TEXT[s.next] ?? 'Scan your face'} · open ${hours}`

  // The phone may have left or joined the store WiFi since this card loaded, so ask again first.
  const open = async () => {
    if (!s.wifi_required) return setScanning(true)
    setChecking(true)
    try {
      const fresh = await rpc('phone_face_attendance_status')
      if (fresh.open_now && (!fresh.wifi_required || fresh.on_store_wifi)) setScanning(true)
    } catch {
      // no connection: the reload below shows the latest answer once there is one
    } finally {
      setChecking(false)
      status.reload()
    }
  }

  return (
    <div>
      <button type="button" disabled={!s.open_now || checking} onClick={open}
        className={cx('flex w-full items-center gap-4 rounded-2xl p-4 text-left transition active:scale-[0.99]',
          canScan ? 'bg-brand-700 text-white' : 'bg-white text-slate-900 ring-1 ring-slate-200/70')}>
        <span className={cx('grid size-12 shrink-0 place-items-center rounded-xl', canScan ? 'bg-gold-400 text-brand-950' : 'bg-slate-100 text-slate-500')}>
          {needsWifi ? <WifiOff className="size-6" /> : s.open_now ? <ScanFace className="size-6" /> : <Clock3 className="size-6" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Face attendance</span>
          <span className={cx('mt-0.5 block text-sm', canScan ? 'text-brand-100' : 'text-slate-500')}>{sub}</span>
          {s.punches?.length > 0 && (
            <span className={cx('mt-1 block text-xs', canScan ? 'text-brand-100' : 'text-slate-500')}>
              Today: {[
                ...s.punches.map((p) => `${p.punch_type === 'in' ? 'In' : 'Out'} ${manilaTime(p.recorded_at)}`),
                ...(s.overtime ?? []).map((o) => `Overtime ${manilaTime(o.time_in_at)} – ${o.time_out_at ? `${manilaTime(o.time_out_at)} (${overtimeHours(o.hours)})` : 'now'}`),
              ].join(' · ')}
            </span>
          )}
        </span>
        {canScan && <ChevronRight className="size-5 text-white/70" />}
      </button>
      {scanning && <FaceScan onDone={status.reload} onClose={() => setScanning(false)} />}
    </div>
  )
}
