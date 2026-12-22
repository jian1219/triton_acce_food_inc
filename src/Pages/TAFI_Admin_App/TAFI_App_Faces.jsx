import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowLeft, ArrowLeftRight, CheckCircle2, ChevronRight, Loader2, Search, ScanFace, ScanSearch, SwitchCamera, UserX, X,
} from 'lucide-react'
import { Button, cx } from '../../components/ui'
import { getSupabaseClient } from '../../lib/supabase'
import { LIVE } from '../../lib/liveUpdates'
import { useLoad } from '../Employee_Account/employeeUi'
import { ENROLL_STEPS, captureEnrollment, useFaceCamera } from '../Devices/attendance/faceCapture'
import {
  FACE_FRAME_MIN_SIMILARITY, FACE_MATCH_MIN_MARGIN, FACE_MATCH_MIN_SIMILARITY, combineFaceEmbeddings, findFaceMatch,
  findFrameCandidate, rankFaceMatches,
} from '../../lib/localFaceRecognition'

/*
  "Faces" tab of the TAFI Admin phone app. The TAFI Admin picks a branch and an employee and enrolls
  the face with the phone camera (back camera by default, to point at the employee; the front camera
  works too). It is the same guided 5-pose capture and on-device face model as the attendance
  tablet, so the saved template works there. Saving it signals the branch tablet, which reloads its
  faces at once (migration 20261218420000_face_enroll_app).

  The Branch Admin and Store Manager apps use the same screens for their own branch, while the
  Super Admin has it turned on there (migration 20261221120000_manager_face_enroll).

  "Check face" points the camera at someone and says whether the branch tablet would recognize them,
  with the same faces and the same rules as the tablet (migration 20261218430000). Nothing is recorded.
*/

async function call(fn, args) {
  const client = await getSupabaseClient()
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

const enrollApi = {
  branches: () => call('enroll_list_branches'),
  employees: (branchId) => call('enroll_list_employees', { p_branch_id: branchId }),
  templates: (branchId) => call('enroll_face_templates', { p_branch_id: branchId }),
  saveFace: (employeeId, slot, embedding) =>
    call('enroll_save_face', { p_employee_id: employeeId, p_profile_slot: slot, p_embedding: embedding, p_consent: true }),
  savePhoto: (employeeId, slot, photo) =>
    call('enroll_save_face_photo', { p_employee_id: employeeId, p_profile_slot: slot, p_photo_base64: photo }),
}

const BRANCH_KEY = 'tafi-app-faces-branch'
const MIN_FACE_WIDTH = 0.16
// Same as the attendance tablet: a face turned more than this is not matched, and this many
// agreeing frames are averaged before the final match.
const MAX_MATCH_YAW = 0.35
const CONFIRM_FRAMES = 3
// The tablet says "Face not recognized" after this many frames in a row that match nobody.
const MISS_FRAMES = 4
const percent = (value) => `${Math.round((value ?? 0) * 100)}%`
const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms))
const initialsOf = (name = '') => name.replace(/,/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
const shortDate = (value) => (value
  ? new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' }).format(new Date(value))
  : '')

// One 480 x 640 JPEG of the camera picture (mirrored like the preview for the front camera).
function snapshotOf(video, mirror) {
  try {
    if (!video?.videoWidth) return null
    const width = 480
    const height = 640
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    const scale = Math.max(width / video.videoWidth, height / video.videoHeight)
    const dw = video.videoWidth * scale
    const dh = video.videoHeight * scale
    if (mirror) {
      ctx.translate(width, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(video, (width - dw) / 2, (height - dh) / 2, dw, dh)
    return canvas.toDataURL('image/jpeg', 0.85)
  } catch {
    return null
  }
}

function TabTitle({ title, subtitle, onBack }) {
  return (
    <div className="mb-3 flex items-center gap-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      {onBack && (
        <button type="button" onClick={onBack} className="grid size-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600" aria-label="Back">
          <ArrowLeft className="size-4" />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-slate-900">{title}</p>
        {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
      </div>
    </div>
  )
}

function Branches({ onPick }) {
  const branches = useLoad(() => enrollApi.branches(), [], { live: [LIVE.faceTemplates] })
  return (
    <div>
      <TabTitle title="Enroll faces · choose a branch" subtitle="Faces you enroll go to that branch's attendance tablet right away." />
      <div className="space-y-2">
        {branches.loading && !branches.data && <p className="p-6 text-center text-sm text-slate-500">Loading branches…</p>}
        {branches.error && <p className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">{branches.error}</p>}
        {(branches.data ?? []).map((b) => {
          const done = b.employees > 0 && b.enrolled >= b.employees
          return (
            <button key={b.branch_id} type="button" onClick={() => onPick(b)}
              className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200 active:bg-slate-50">
              <span className={cx('grid size-11 shrink-0 place-items-center rounded-xl', done ? 'bg-emerald-50 text-emerald-600' : 'bg-gold-100 text-gold-700')}>
                <ScanFace className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-slate-900">{b.branch_name}</span>
                <span className="block text-xs text-slate-500">{b.enrolled} of {b.employees} employees enrolled</span>
              </span>
              <ChevronRight className="size-5 text-slate-400" />
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Employees({ branch, onBack, onPick, onCheck }) {
  const list = useLoad(() => enrollApi.employees(branch.branch_id), [branch.branch_id], { live: [LIVE.faceTemplates] })
  const [query, setQuery] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (list.data ?? [])
      .filter((e) => !onlyMissing || !e.look_1_at)
      .filter((e) => !q || `${e.employee_name} ${e.employee_code} ${e.employee_position ?? ''}`.toLowerCase().includes(q))
  }, [list.data, query, onlyMissing])
  const missing = (list.data ?? []).filter((e) => !e.look_1_at).length

  return (
    <div>
      <TabTitle title={branch.branch_name} subtitle={list.data ? `${list.data.length - missing} of ${list.data.length} enrolled` : 'Loading…'} onBack={onBack} />
      <button type="button" onClick={onCheck}
        className="mb-3 flex w-full items-center gap-4 rounded-3xl bg-brand-800 p-4 text-left text-white shadow-sm active:scale-[0.99]">
        <span className="grid size-11 place-items-center rounded-2xl bg-gold-400 text-brand-950"><ScanSearch className="size-6" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Check face</span>
          <span className="block text-xs text-brand-100/70">See if this branch&apos;s tablet would recognize someone</span>
        </span>
        <ChevronRight className="size-5 text-brand-100/60" />
      </button>
      <div>
        <div className="sticky top-0 z-10 -mx-4 space-y-2 bg-slate-100/95 px-4 pb-2 pt-1 backdrop-blur">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or code"
              className="w-full rounded-2xl border-0 bg-white py-3 pl-9 pr-3 text-sm shadow-sm ring-1 ring-slate-200 focus:ring-2 focus:ring-brand-500" />
          </div>
          <div className="flex gap-2 text-xs">
            <button type="button" onClick={() => setOnlyMissing(false)} className={cx('rounded-full px-3 py-1.5 font-medium', !onlyMissing ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200')}>All</button>
            <button type="button" onClick={() => setOnlyMissing(true)} className={cx('rounded-full px-3 py-1.5 font-medium', onlyMissing ? 'bg-brand-700 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200')}>Not enrolled ({missing})</button>
          </div>
        </div>
        {list.loading && !list.data && <p className="p-6 text-center text-sm text-slate-500">Loading employees…</p>}
        {list.error && <p className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">{list.error}</p>}
        {list.data && rows.length === 0 && <p className="p-6 text-center text-sm text-slate-500">No employees here.</p>}
        <ul className="space-y-2">
          {rows.map((e) => (
            <li key={e.employee_id}>
              <button type="button" onClick={() => onPick(e)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ring-slate-200 active:bg-slate-50">
                <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100 text-sm font-semibold text-slate-500">
                  {e.photo ? <img src={e.photo} alt="" className="size-full object-cover" loading="lazy" /> : initialsOf(e.employee_name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">{e.employee_name}</span>
                  <span className="block truncate text-xs text-slate-500">{[e.employee_code, e.employee_position].filter(Boolean).join(' · ')}</span>
                </span>
                {e.look_1_at
                  ? <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">{e.look_2_at ? '2 looks' : 'Enrolled'}</span>
                  : <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700">Not enrolled</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

// Choose the look and confirm consent, then the camera screen.
function Prepare({ employee, onBack, onStart }) {
  const [slot, setSlot] = useState(employee.look_1_at && !employee.look_2_at ? 2 : 1)
  const [agreed, setAgreed] = useState(false)
  const looks = [
    { slot: 1, title: 'Look 1 · everyday look', at: employee.look_1_at },
    { slot: 2, title: 'Look 2 · e.g. glasses, cap or new hair', at: employee.look_2_at },
  ]
  return (
    <div>
      <TabTitle title={employee.employee_name} subtitle={[employee.employee_code, employee.employee_position].filter(Boolean).join(' · ')} onBack={onBack} />
      <div className="space-y-3">
        <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <p className="text-sm font-semibold text-slate-900">Which look?</p>
          <div className="mt-3 space-y-2">
            {looks.map((look) => (
              <label key={look.slot} className={cx('flex cursor-pointer items-center gap-3 rounded-2xl p-3 ring-1', slot === look.slot ? 'bg-brand-50 ring-brand-500' : 'ring-slate-200')}>
                <input type="radio" name="look" className="size-4 accent-brand-700" checked={slot === look.slot} onChange={() => setSlot(look.slot)} />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block font-medium text-slate-900">{look.title}</span>
                  <span className="block text-xs text-slate-500">{look.at ? `Enrolled ${shortDate(look.at)} · enrolling again replaces it` : 'Not enrolled yet'}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <p className="text-sm font-semibold text-slate-900">Before you start</p>
          <ul className="mt-2 space-y-1.5 text-sm text-slate-600">
            <li>• Only <strong>{employee.employee_name}</strong> in the picture.</li>
            <li>• Good light on the face; no mask or cap (unless this is look 2 for that).</li>
            <li>• Hold the phone at face height, about an arm&apos;s length away.</li>
            <li>• They follow 5 steps: look straight, turn a little, straight, other side, straight.</li>
          </ul>
          <label className="mt-3 flex items-start gap-3 rounded-2xl bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-slate-200">
            <input type="checkbox" className="mt-0.5 size-5 accent-brand-700" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>The employee is here and agrees to face enrollment for attendance: a face template and one enrollment photo are saved.</span>
          </label>
          <Button className="mt-3 w-full py-3" icon={ScanFace} disabled={!agreed} onClick={() => onStart(slot)}>Open camera</Button>
        </div>
      </div>
    </div>
  )
}

function Capture({ employee, slot, onClose }) {
  const camera = useFaceCamera({ facingMode: 'environment' })
  const { videoRef, status, read, facing, setFacing } = camera
  const frameRef = useRef(null)
  const boxRef = useRef(null)
  const abortRef = useRef(null)
  const [phase, setPhase] = useState('ready') // ready | capturing | saving | photo | done | error
  const [step, setStep] = useState(0)
  const [hint, setHint] = useState('')
  const [error, setError] = useState('')
  const [photo, setPhoto] = useState(null)
  const mirror = facing === 'user'

  const startCamera = camera.start
  useEffect(() => { startCamera() }, [startCamera])
  useEffect(() => () => { if (abortRef.current) abortRef.current.aborted = true }, [])

  const placeBox = useCallback((box) => {
    const el = boxRef.current
    const video = videoRef.current
    const frame = frameRef.current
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

  const takePhoto = async (controller) => {
    setPhase('photo')
    setHint('Look straight at the camera')
    const deadline = Date.now() + 8000
    let steady = 0
    while (Date.now() < deadline && steady < 3) {
      if (controller.aborted) return null
      const frame = await read().catch(() => null)
      const good = frame?.count === 1 && (frame.box?.width ?? 0) >= MIN_FACE_WIDTH && frame.yaw !== null && Math.abs(frame.yaw) <= 0.15
      placeBox(frame?.box ?? null)
      steady = good ? steady + 1 : 0
      if (!good) setHint(frame?.count > 1 ? 'Only one person, please' : 'Look straight at the camera')
      await wait(200)
    }
    for (const count of ['3', '2', '1']) {
      if (controller.aborted) return null
      setHint(`Photo in ${count}…`)
      await wait(600)
    }
    placeBox(null)
    return snapshotOf(videoRef.current, mirror)
  }

  const run = async () => {
    const controller = { aborted: false }
    abortRef.current = controller
    setError('')
    setPhase('capturing')
    setStep(0)
    setHint(ENROLL_STEPS[0].label)
    try {
      const embedding = await captureEnrollment(read, ({ step: nextStep, hint: nextHint, box }) => {
        if (controller.aborted) return
        placeBox(box ?? null)
        setStep(nextStep)
        if (nextHint) setHint(nextHint)
      }, controller)
      if (controller.aborted) return
      setPhase('saving')
      await enrollApi.saveFace(employee.employee_id, slot, embedding)
      const shot = await takePhoto(controller)
      if (controller.aborted) return
      if (shot) await enrollApi.savePhoto(employee.employee_id, slot, shot).catch(() => {})
      navigator.vibrate?.(60)
      setPhoto(shot)
      setPhase('done')
    } catch (err) {
      if (controller.aborted) return
      placeBox(null)
      setError(err.message)
      setPhase('error')
    }
  }

  const close = () => {
    if (abortRef.current) abortRef.current.aborted = true
    camera.stop()
    onClose(phase === 'done')
  }

  const cameraReady = status === 'ready'

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950 text-white">
      <div className="flex items-center gap-3 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{employee.employee_name}</p>
          <p className="text-xs text-slate-400">{slot === 2 ? 'Look 2' : 'Look 1 · everyday look'}</p>
        </div>
        {(phase === 'ready' || phase === 'error') && (
          <button type="button" onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')} className="grid size-10 place-items-center rounded-full bg-white/10" aria-label="Switch camera" title="Switch camera">
            <SwitchCamera className="size-5" />
          </button>
        )}
        <button type="button" onClick={close} className="grid size-10 place-items-center rounded-full bg-white/10" aria-label="Close"><X className="size-5" /></button>
      </div>

      <div ref={frameRef} className="relative flex-1 overflow-hidden">
        <div className={cx('absolute inset-0', mirror && '-scale-x-100')}>
          <video ref={videoRef} autoPlay muted playsInline className={cx('size-full object-cover', !cameraReady && status !== 'model' && 'opacity-0')} aria-label="Camera" />
          <div ref={boxRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 rounded-[28%] border-4 border-gold-400 opacity-0 transition-[transform,width,height,opacity] duration-200 ease-out" />
        </div>
        {phase === 'ready' && cameraReady && (
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-[55%] -translate-x-1/2 -translate-y-1/2 aspect-[3/4] rounded-[50%] border-4 border-dashed border-white/30" />
        )}
        {(status === 'starting' || status === 'model' || status === 'off' || status === 'paused') && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div className="rounded-3xl bg-brand-950/80 px-6 py-5 backdrop-blur">
              <Loader2 className="mx-auto size-8 animate-spin text-gold-400" />
              <p className="mt-3 font-semibold">{status === 'model' ? 'Getting face recognition ready…' : 'Starting the camera…'}</p>
              {status === 'model' && <p className="mt-1 text-xs text-slate-400">The first time can take a minute. After that it is quick.</p>}
            </div>
          </div>
        )}
        {status === 'error' && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div className="max-w-sm rounded-3xl bg-white p-5 text-slate-800">
              <AlertTriangle className="mx-auto size-8 text-amber-500" />
              <p className="mt-2 text-sm">{camera.error}</p>
              <Button className="mt-3 w-full" onClick={startCamera}>Try again</Button>
            </div>
          </div>
        )}
      </div>

      <div className="px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {phase === 'ready' && (
          <>
            <p className="mb-3 text-center text-sm text-slate-300">Point the camera at {employee.employee_name.split(',')[0]}&apos;s face, inside the oval.</p>
            <Button className="w-full py-3.5" icon={ScanFace} disabled={!cameraReady} onClick={run}>Start enrollment</Button>
          </>
        )}
        {phase === 'capturing' && (
          <div className="text-center">
            <div className="flex justify-center gap-2">
              {ENROLL_STEPS.map((item, index) => (
                <span key={item.id} className={cx('h-2 w-10 rounded-full transition', index < step ? 'bg-emerald-400' : index === step ? 'bg-gold-400' : 'bg-white/20')} />
              ))}
            </div>
            <p className="mt-3 flex items-center justify-center gap-2 text-xl font-semibold">
              {ENROLL_STEPS[step]?.pose !== 'center' && <ArrowLeftRight className="size-5 text-gold-400" />}
              {hint}
            </p>
            <p className="mt-1 text-xs text-slate-400">Step {step + 1} of {ENROLL_STEPS.length} · say it to the employee</p>
          </div>
        )}
        {phase === 'saving' && <p className="flex items-center justify-center gap-2 py-3 text-sm"><Loader2 className="size-5 animate-spin" /> Saving face…</p>}
        {phase === 'photo' && (
          <div className="text-center">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gold-400">Enrollment photo</p>
            <p className="mt-1 text-xl font-semibold">{hint}</p>
          </div>
        )}
        {phase === 'done' && (
          <div className="flex items-center gap-4 rounded-3xl bg-white p-4 text-slate-800">
            {photo
              ? <img src={photo} alt="" className="h-20 w-15 shrink-0 rounded-xl object-cover" />
              : <CheckCircle2 className="size-12 shrink-0 text-emerald-500" />}
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900">Enrolled</p>
              <p className="text-xs text-slate-500">The branch tablet has it now. {employee.employee_name.split(',')[0]} can time in by face.</p>
            </div>
            <Button onClick={close}>Next</Button>
          </div>
        )}
        {phase === 'error' && (
          <div className="rounded-3xl bg-white p-4 text-slate-800">
            <p className="flex items-start gap-2 text-sm"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" /> {error}</p>
            <div className="mt-3 flex gap-2">
              <Button tone="subtle" className="flex-1" onClick={close}>Close</Button>
              <Button className="flex-1" icon={ScanFace} onClick={run} disabled={!cameraReady}>Try again</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// Point the camera at someone: would the branch tablet recognize them? Only checks, never records.
function CheckFace({ branch, onClose }) {
  const camera = useFaceCamera({ facingMode: 'environment' })
  const { videoRef, humanRef, status, read, readPresence, facing, setFacing } = camera
  const faces = useLoad(() => enrollApi.templates(branch.branch_id), [branch.branch_id], { live: [LIVE.faceTemplates] })
  const people = useLoad(() => enrollApi.employees(branch.branch_id), [branch.branch_id])
  const frameRef = useRef(null)
  const boxRef = useRef(null)
  const [hint, setHint] = useState('')
  // After a check: { match, ranks, kind } — kind 'frames' when single frames never matched
  // (the tablet would keep saying "Hold still…"), 'final' when the averaged face decided.
  const [outcome, setOutcome] = useState(null)
  const mirror = facing === 'user'
  const templates = useMemo(() => faces.data ?? [], [faces.data])
  const byCode = useMemo(() => new Map((people.data ?? []).map((e) => [e.employee_code, e])), [people.data])

  const startCamera = camera.start
  useEffect(() => { startCamera() }, [startCamera])

  const placeBox = useCallback((box) => {
    const el = boxRef.current
    const video = videoRef.current
    const frame = frameRef.current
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

  // The tablet's own loop: quick face finder until one face is close, then full reads. Each frame
  // must point at the same person (findFrameCandidate), CONFIRM_FRAMES in a row, and then their
  // average must pass the strict match (findFaceMatch). So "Recognized" here means the tablet
  // would time them in, not only that an averaged face is close enough.
  const checking = status === 'ready' && !outcome && faces.data && templates.length > 0
  useEffect(() => {
    if (!checking) return undefined
    let alive = true
    let timer
    let closeFace = false
    let embeddings = []
    let streakCode = null
    let missed = []
    const finish = (embeddingList, kind) => {
      const fused = combineFaceEmbeddings(embeddingList)
      const human = humanRef.current
      placeBox(null)
      navigator.vibrate?.(40)
      const ranks = rankFaceMatches(human, fused, templates)
      // Like the tablet: the averaged face must name the same person the frames agreed on.
      const match = kind === 'final' ? findFaceMatch(human, fused, templates) : null
      setOutcome({ match: match?.employeeCode === streakCode ? match : null, ranks, kind })
    }
    const tick = async () => {
      if (!alive) return
      let delay = 300
      try {
        const frame = closeFace ? await read() : await readPresence()
        if (!alive) return
        placeBox(frame?.box ?? null)
        closeFace = frame?.count === 1 && (frame.box?.width ?? 0) >= MIN_FACE_WIDTH
        if (frame?.count) delay = 120
        if (!frame || frame.count === 0) {
          embeddings = []
          missed = []
          setHint('Point the camera at a face')
        } else if (frame.count > 1) {
          embeddings = []
          setHint('One person at a time, please')
        } else if (!closeFace) {
          embeddings = []
          setHint('Come a little closer')
        } else if (!frame.embedding) {
          // quick check only: the full read follows on the next tick
        } else if (frame.yaw !== null && Math.abs(frame.yaw) > MAX_MATCH_YAW) {
          embeddings = []
          setHint('Look straight at the camera')
        } else {
          const candidate = findFrameCandidate(humanRef.current, frame.embedding, templates)
          if (!candidate) {
            embeddings = []
            streakCode = null
            missed = [...missed, frame.embedding]
            setHint('Hold still…')
            if (missed.length >= MISS_FRAMES) {
              finish(missed, 'frames')
              return
            }
          } else {
            missed = []
            embeddings = [...(candidate.employeeCode === streakCode ? embeddings : []), frame.embedding]
            streakCode = candidate.employeeCode
            setHint('Hold still…')
            if (embeddings.length >= CONFIRM_FRAMES) {
              finish(embeddings, 'final')
              return
            }
          }
        }
      } catch {
        if (alive) placeBox(null)
      }
      if (alive) timer = window.setTimeout(tick, delay)
    }
    tick()
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [checking, read, readPresence, placeBox, humanRef, templates])

  const close = () => {
    camera.stop()
    onClose()
  }

  const cameraReady = status === 'ready'
  const person = (code) => byCode.get(code)
  const top = outcome?.ranks[0]
  const second = outcome?.ranks[1]
  let why = ''
  if (outcome && !outcome.match) {
    if (!top) why = 'No enrolled face to compare with.'
    else if (outcome.kind === 'frames') why = `The camera frames did not clearly point at anyone (closest: ${person(top.employeeCode)?.employee_name ?? top.employeeCode} at ${percent(top.similarity)}; each frame needs ${percent(FACE_FRAME_MIN_SIMILARITY)} and a clear lead). The tablet would keep saying "Hold still…". Try better light, or enroll a second look with the camera used for attendance.`
    else if (top.similarity < FACE_MATCH_MIN_SIMILARITY) why = `Closest is ${person(top.employeeCode)?.employee_name ?? top.employeeCode} at ${percent(top.similarity)}; the tablet needs ${percent(FACE_MATCH_MIN_SIMILARITY)}. If this is them, enroll their face again in better light.`
    else if (second && top.similarity - second.similarity < FACE_MATCH_MIN_MARGIN) why = `Too close to call: ${person(top.employeeCode)?.employee_name ?? top.employeeCode} ${percent(top.similarity)} and ${person(second.employeeCode)?.employee_name ?? second.employeeCode} ${percent(second.similarity)}. Enroll the right person again so the tablet can tell them apart.`
    else why = 'The camera frames and the averaged face pointed at different people, so the tablet would not time anyone in. Hold still in good light and check again.'
  }
  const matched = outcome?.match ? person(outcome.match.employeeCode) : null

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950 text-white">
      <div className="flex items-center gap-3 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">Check face · {branch.branch_name}</p>
          <p className="text-xs text-slate-400">Only checks. No attendance is recorded.</p>
        </div>
        <button type="button" onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')} className="grid size-10 place-items-center rounded-full bg-white/10" aria-label="Switch camera" title="Switch camera">
          <SwitchCamera className="size-5" />
        </button>
        <button type="button" onClick={close} className="grid size-10 place-items-center rounded-full bg-white/10" aria-label="Close"><X className="size-5" /></button>
      </div>

      <div ref={frameRef} className="relative flex-1 overflow-hidden">
        <div className={cx('absolute inset-0', mirror && '-scale-x-100')}>
          <video ref={videoRef} autoPlay muted playsInline className={cx('size-full object-cover', !cameraReady && status !== 'model' && 'opacity-0')} aria-label="Camera" />
          <div ref={boxRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 rounded-[28%] border-4 border-emerald-400 opacity-0 transition-[transform,width,height,opacity] duration-200 ease-out" />
        </div>
        {(status === 'starting' || status === 'model' || status === 'off' || status === 'paused' || faces.loading) && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div className="rounded-3xl bg-brand-950/80 px-6 py-5 backdrop-blur">
              <Loader2 className="mx-auto size-8 animate-spin text-gold-400" />
              <p className="mt-3 font-semibold">{status === 'model' ? 'Getting face recognition ready…' : faces.loading ? 'Loading enrolled faces…' : 'Starting the camera…'}</p>
            </div>
          </div>
        )}
        {status === 'error' && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div className="max-w-sm rounded-3xl bg-white p-5 text-slate-800">
              <AlertTriangle className="mx-auto size-8 text-amber-500" />
              <p className="mt-2 text-sm">{camera.error}</p>
              <Button className="mt-3 w-full" onClick={startCamera}>Try again</Button>
            </div>
          </div>
        )}
      </div>

      <div className="px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {faces.error && <p className="rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-200">{faces.error}</p>}
        {faces.data && templates.length === 0 && (
          <p className="rounded-2xl bg-white/10 p-3 text-center text-sm">No faces are enrolled in {branch.branch_name} yet, so nobody can be recognized.</p>
        )}
        {!outcome && templates.length > 0 && (
          <p className="py-2 text-center text-lg font-semibold">{cameraReady ? (hint || 'Point the camera at a face') : ' '}</p>
        )}
        {outcome && (
          <div className="rounded-3xl bg-white p-4 text-slate-800">
            {outcome.match ? (
              <div className="flex items-center gap-4">
                <span className="grid h-20 w-15 shrink-0 place-items-center overflow-hidden rounded-xl bg-emerald-50 text-emerald-600">
                  {matched?.photo ? <img src={matched.photo} alt="" className="size-full object-cover" /> : <CheckCircle2 className="size-8" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">Recognized</p>
                  <p className="truncate text-lg font-semibold text-slate-900">{matched?.employee_name ?? outcome.match.employeeCode}</p>
                  <p className="text-xs text-slate-500">{outcome.match.employeeCode} · {percent(outcome.match.similarity)} match · the tablet would time them in</p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-4">
                <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-rose-50 text-rose-600"><UserX className="size-7" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-rose-600">Not recognized</p>
                  <p className="mt-1 text-sm text-slate-600">{why}</p>
                </div>
              </div>
            )}
            <Button className="mt-3 w-full py-3" icon={ScanSearch} onClick={() => setOutcome(null)}>Check again</Button>
          </div>
        )}
      </div>
    </div>
  )
}

// fixedBranch ({ branch_id, branch_name }): the Branch Admin / Store Manager apps enroll in their own
// branch only, so there is no branch list; onExit leaves the enroll screen.
export default function TafiAppFaces({ fixedBranch = null, onExit } = {}) {
  const [chosenBranch, setBranch] = useState(() => {
    if (fixedBranch) return null
    try { return JSON.parse(window.sessionStorage.getItem(BRANCH_KEY)) } catch { return null }
  })
  const branch = fixedBranch ?? chosenBranch
  const [employee, setEmployee] = useState(null)
  const [slot, setSlot] = useState(null)
  const [checking, setChecking] = useState(false)

  const pickBranch = (next) => {
    window.sessionStorage.setItem(BRANCH_KEY, JSON.stringify(next))
    setBranch(next)
  }
  const leaveBranch = () => {
    if (fixedBranch) return onExit?.()
    window.sessionStorage.removeItem(BRANCH_KEY)
    setBranch(null)
  }

  if (!branch) return <Branches onPick={pickBranch} />
  if (checking) return <CheckFace branch={branch} onClose={() => setChecking(false)} />
  if (employee && slot) {
    return (
      <Capture employee={employee} slot={slot}
        onClose={() => { setSlot(null); setEmployee(null) }} />
    )
  }
  if (employee) return <Prepare employee={employee} onBack={() => setEmployee(null)} onStart={setSlot} />
  return <Employees branch={branch} onBack={leaveBranch} onPick={setEmployee} onCheck={() => setChecking(true)} />
}
