import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, ScanFace, Search, Smartphone, Tablet, Trash2 } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Input, Modal, Select } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'
import { useConfirm } from '../../lib/ConfirmationContext'
import { LIVE, useLiveRefresh } from '../../lib/liveUpdates'

// Super Admin > Enrolled faces: every enrolled face of every branch, with the enrollment photo of
// each look, when and how it was enrolled (TAFI Admin phone app or the attendance tablet) and by
// whom (migration 20261218440000_sa_enrolled_faces). Updates by itself when a face changes.

const when = (value) => (value
  ? new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : '')
const initialsOf = (name = '') => name.replace(/,/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()

function LookLine({ look, onView, onDelete }) {
  const phone = look.enrolled_via === 'phone'
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-slate-50 p-2.5">
      <button type="button" onClick={() => look.photo && onView(look)} disabled={!look.photo}
        className="h-16 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-200 ring-1 ring-slate-200 enabled:hover:ring-amber-400"
        title={look.photo ? 'Tap to enlarge' : 'No enrollment photo'}>
        {look.photo
          ? <img src={look.photo} alt={`Look ${look.profile_slot}`} className="size-full object-cover" loading="lazy" />
          : <ScanFace className="m-auto size-5 text-slate-400" />}
      </button>
      <div className="min-w-0 flex-1 text-xs">
        <p className="font-semibold text-slate-800">{look.profile_slot === 2 ? 'Look 2' : 'Look 1 · everyday'}</p>
        <p className="text-slate-500">{when(look.enrolled_at)}</p>
        <p className="mt-0.5 flex items-center gap-1 text-slate-500">
          {phone ? <Smartphone className="size-3.5" /> : <Tablet className="size-3.5" />}
          {phone ? 'Phone' : look.enrolled_via === 'tablet' ? 'Tablet' : 'Earlier enrollment'}
          {look.enrolled_by ? ` · ${look.enrolled_by}` : ''}
        </p>
        {look.approved_by && <p className="text-slate-400">Approved by {look.approved_by}</p>}
      </div>
      <Button tone="ghost" className="px-2" icon={Trash2} aria-label={`Delete look ${look.profile_slot}`} title="Delete this look" onClick={() => onDelete(look)} />
    </div>
  )
}

export default function EnrolledFaces({ branches }) {
  const [state, setState] = useState({ loading: true, error: '', rows: [] })
  const [branchId, setBranchId] = useState('')
  const [query, setQuery] = useState('')
  const [via, setVia] = useState('')
  const [view, setView] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const confirm = useConfirm()

  const load = useCallback(() => {
    controlApi.enrolledFaces(branchId || null)
      .then((rows) => setState({ loading: false, error: '', rows: rows ?? [] }))
      .catch((err) => setState((s) => ({ ...s, loading: false, error: err.message })))
  }, [branchId])
  useEffect(() => {
    setState((s) => ({ ...s, loading: true }))
    load()
  }, [load])
  useLiveRefresh([LIVE.faceTemplates], load)

  // One card per employee with their looks.
  const people = useMemo(() => {
    const q = query.trim().toLowerCase()
    const map = new Map()
    for (const row of state.rows) {
      if (via && (row.enrolled_via ?? 'tablet') !== via) continue
      const key = `${row.branch_id}:${row.employee_id}`
      if (!map.has(key)) map.set(key, { ...row, looks: [] })
      map.get(key).looks.push(row)
    }
    return [...map.values()]
      .filter((p) => !q || `${p.employee_name} ${p.employee_code} ${p.employee_position ?? ''} ${p.branch_name}`.toLowerCase().includes(q))
  }, [state.rows, query, via])

  const perBranch = useMemo(() => {
    const counts = new Map()
    for (const row of state.rows) counts.set(row.branch_name, (counts.get(row.branch_name) ?? new Set()).add(row.employee_id))
    return [...counts].map(([name, set]) => ({ name, count: set.size }))
  }, [state.rows])

  const remove = async (person, look) => {
    setError('')
    setNotice('')
    const ok = await confirm({
      title: `Delete look ${look.profile_slot} of ${person.employee_name}?`,
      message: person.looks.length > 1
        ? 'The tablet stops using this look. The other look still works.'
        : 'This is their only look: the tablet will no longer recognize them until they are enrolled again.',
      confirmLabel: 'Delete look',
    })
    if (!ok) return
    try {
      await controlApi.deleteFaceEnrollment(person.branch_id, person.employee_code, look.profile_slot)
      setNotice(`${person.employee_name}: look ${look.profile_slot} deleted.`)
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <p className="flex items-center gap-2 font-semibold text-slate-900"><ScanFace className="size-5 text-amber-500" /> Enrolled faces</p>
        <p className="mt-1 text-sm text-slate-500">
          Everyone whose face the attendance tablets recognize, with the photo taken at enrollment. Faces are enrolled on the branch tablet or with the TAFI Admin phone app (Faces tab).
        </p>
        {perBranch.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {perBranch.map((b) => <Badge key={b.name} tone="slate">{b.name}: {b.count} enrolled</Badge>)}
          </div>
        )}
        {error && <div className="mt-3"><Alert>{error}</Alert></div>}
        {notice && <div className="mt-3"><Alert tone="green">{notice}</Alert></div>}
      </Card>

      <Card>
        <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <Input className="pl-9" placeholder="Search name, code, position or branch" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search enrolled faces" />
          </div>
          <Select value={branchId} onChange={(event) => setBranchId(event.target.value)} aria-label="Branch" className="sm:w-52">
            <option value="">All branches</option>
            {(branches ?? []).map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
          </Select>
          <Select value={via} onChange={(event) => setVia(event.target.value)} aria-label="Enrolled with" className="sm:w-44">
            <option value="">Phone and tablet</option>
            <option value="phone">Phone only</option>
            <option value="tablet">Tablet only</option>
          </Select>
          <Button tone="ghost" icon={RefreshCw} onClick={load} aria-label="Refresh" />
        </div>

        {state.error ? (
          <div className="p-4"><Alert>{state.error}</Alert></div>
        ) : state.loading && state.rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">Loading enrolled faces…</p>
        ) : people.length === 0 ? (
          <EmptyState icon={ScanFace} title={state.rows.length ? 'Nobody matches' : 'No faces enrolled yet'}>
            {state.rows.length ? 'Change the search or filters.' : 'Enroll faces on a branch tablet or with the TAFI Admin phone app.'}
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {people.map((person) => {
              const cover = person.looks.find((l) => l.photo)?.photo
              return (
                <li key={`${person.branch_id}:${person.employee_id}`} className="rounded-3xl bg-white p-3 ring-1 ring-slate-200">
                  <div className="flex items-center gap-3">
                    <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-slate-100 text-sm font-semibold text-slate-500">
                      {cover ? <img src={cover} alt="" className="size-full object-cover" /> : initialsOf(person.employee_name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900">{person.employee_name}</p>
                      <p className="truncate text-xs text-slate-500">{[person.employee_code, person.employee_position].filter(Boolean).join(' · ')}</p>
                      <p className="truncate text-xs text-slate-400">{person.branch_name}</p>
                    </div>
                    <Badge tone="green">{person.looks.length === 2 ? '2 looks' : '1 look'}</Badge>
                  </div>
                  <div className="mt-3 space-y-2">
                    {person.looks.map((look) => (
                      <LookLine key={look.profile_slot} look={look}
                        onView={(l) => setView({ src: l.photo, title: person.employee_name, description: `Look ${l.profile_slot} · ${when(l.enrolled_at)}` })}
                        onDelete={(l) => remove(person, l)} />
                    ))}
                  </div>
                  {person.learned_days > 0 && (
                    <p className="mt-2 text-[11px] text-slate-400">
                      The tablet has learned their look from {person.learned_days} day{person.learned_days === 1 ? '' : 's'} of scans (last {when(person.learned_at)}).
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <Modal open={Boolean(view)} onClose={() => setView(null)} title={view?.title ?? ''} description={view?.description}>
        {view && <img src={view.src} alt={view.title} className="mx-auto max-h-[70vh] rounded-2xl object-contain" />}
      </Modal>
    </div>
  )
}
