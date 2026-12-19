import { useCallback, useEffect, useMemo, useState } from 'react'
import { Camera, Download, ExternalLink, Loader2, MapPin, RefreshCw, Search, Trash2 } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Input, Modal, Select } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'
import { useConfirm } from '../../lib/ConfirmationContext'
import { LIVE, useLiveRefresh } from '../../lib/liveUpdates'

// Super Admin > Camera photos: every watermarked photo taken with the phone apps' camera button
// (migrations 20261219090000_watermark_camera_photos and 20261219100000_sa_camera_photos).

const PAGE = 60
const ROLE = { employee: 'Employee', branch_admin: 'Branch Admin', store_manager: 'Store Manager', tafi_admin: 'TAFI Admin' }
const when = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value))
const dayKey = (value) => new Date(new Date(value).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10)
const dayLabel = (key) => new Date(`${key}T12:00:00+08:00`).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
const fileNameFor = (photo) => {
  const local = new Date(new Date(photo.taken_at).getTime() + 8 * 3600 * 1000).toISOString()
  return `TAFI_${local.slice(0, 10)}_${local.slice(11, 19).replace(/:/g, '')}_${photo.uploader_name.replace(/[^\w]+/g, '_')}.jpg`
}

function PhotoModal({ photo, onClose, onDeleted }) {
  const confirm = useConfirm()
  const [full, setFull] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!photo) return undefined
    let active = true
    setFull(null)
    setError('')
    controlApi.getCameraPhoto(photo.photo_id)
      .then((rows) => active && rows?.[0] && setFull(`data:${rows[0].content_type};base64,${rows[0].file_base64}`))
      .catch((err) => active && setError(err.message))
    return () => { active = false }
  }, [photo])

  if (!photo) return <Modal open={false} onClose={onClose} title="" />
  const src = full ?? `data:image/jpeg;base64,${photo.thumb_base64}`

  const remove = async () => {
    const ok = await confirm({
      title: `Delete this photo by ${photo.uploader_name}?`,
      message: 'It is removed from the system for everyone. Copies already saved in phones stay there.',
      confirmLabel: 'Delete photo',
    })
    if (!ok) return
    setBusy(true)
    try {
      await controlApi.deleteCameraPhoto(photo.photo_id)
      onDeleted(photo)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={photo.uploader_name} description={`${ROLE[photo.uploader_role] ?? photo.uploader_role}${photo.branch_name ? ` · ${photo.branch_name}` : ''} · ${when(photo.taken_at)}`}>
      <div className="space-y-3">
        <div className="relative">
          <img src={src} alt={`Photo by ${photo.uploader_name}`} className="mx-auto max-h-[65vh] rounded-2xl object-contain" />
          {!full && !error && <Loader2 className="absolute right-3 top-3 size-5 animate-spin text-white drop-shadow" />}
        </div>
        {photo.location_label && <p className="flex gap-1.5 text-sm text-slate-700"><MapPin className="mt-0.5 size-4 shrink-0 text-amber-500" />{photo.location_label}</p>}
        {photo.latitude != null && (
          <p className="text-xs text-slate-500">
            {photo.latitude.toFixed(5)}, {photo.longitude.toFixed(5)}{photo.accuracy_m ? ` (±${Math.round(photo.accuracy_m)} m)` : ''}
          </p>
        )}
        <p className="text-xs text-slate-400">Uploaded {when(photo.uploaded_at)}</p>
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap gap-2">
          <a href={src} download={fileNameFor(photo)}
            className={`inline-flex items-center gap-2 rounded-xl bg-gold-400 px-4 py-2.5 text-sm font-semibold text-brand-950 ${full ? '' : 'pointer-events-none opacity-50'}`}>
            <Download className="size-4" /> Download
          </a>
          {photo.latitude != null && (
            <a href={`https://www.google.com/maps?q=${photo.latitude},${photo.longitude}`} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">
              <ExternalLink className="size-4" /> Open in Maps
            </a>
          )}
          <Button tone="danger" icon={Trash2} loading={busy} onClick={remove} className="ml-auto">Delete</Button>
        </div>
      </div>
    </Modal>
  )
}

export default function CameraPhotos({ branches }) {
  const [branchId, setBranchId] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [query, setQuery] = useState('')
  const [state, setState] = useState({ loading: true, error: '', rows: [], hasMore: false })
  const [loadingMore, setLoadingMore] = useState(false)
  const [open, setOpen] = useState(null)
  const [notice, setNotice] = useState('')

  const filters = useMemo(() => ({ branchId: branchId || null, dateFrom: dateFrom || null, dateTo: dateTo || null }), [branchId, dateFrom, dateTo])

  const load = useCallback(() => {
    controlApi.cameraPhotos({ ...filters, limit: PAGE })
      .then((rows) => setState({ loading: false, error: '', rows: rows ?? [], hasMore: (rows?.length ?? 0) >= PAGE }))
      .catch((err) => setState((s) => ({ ...s, loading: false, error: err.message })))
  }, [filters])
  useEffect(() => {
    setState((s) => ({ ...s, loading: true }))
    load()
  }, [load])
  useLiveRefresh([LIVE.cameraPhotos], load)

  const loadMore = async () => {
    const last = state.rows[state.rows.length - 1]
    if (!last) return
    setLoadingMore(true)
    try {
      const rows = await controlApi.cameraPhotos({ ...filters, before: last.taken_at, limit: PAGE })
      setState((s) => ({ ...s, rows: [...s.rows, ...(rows ?? [])], hasMore: (rows?.length ?? 0) >= PAGE }))
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }))
    } finally {
      setLoadingMore(false)
    }
  }

  const days = useMemo(() => {
    const q = query.trim().toLowerCase()
    const map = new Map()
    for (const photo of state.rows) {
      if (q && !`${photo.uploader_name} ${photo.branch_name ?? ''} ${photo.location_label ?? ''} ${ROLE[photo.uploader_role] ?? ''}`.toLowerCase().includes(q)) continue
      const key = dayKey(photo.taken_at)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(photo)
    }
    return [...map.entries()]
  }, [state.rows, query])

  const perBranch = useMemo(() => {
    const counts = new Map()
    for (const photo of state.rows) {
      const name = photo.branch_name ?? 'TAFI (no branch)'
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return [...counts]
  }, [state.rows])

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <p className="flex items-center gap-2 font-semibold text-slate-900"><Camera className="size-5 text-amber-500" /> Camera photos</p>
        <p className="mt-1 text-sm text-slate-500">
          Every photo taken with the camera button in the Employee, Branch Admin, Store Manager and TAFI Admin phone apps, with the TAFI date, time and location watermark. New photos appear by themselves.
        </p>
        {perBranch.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {perBranch.map(([name, count]) => <Badge key={name} tone="slate">{name}: {count}</Badge>)}
          </div>
        )}
        {notice && <div className="mt-3"><Alert tone="green">{notice}</Alert></div>}
      </Card>

      <Card>
        <div className="flex flex-col gap-2 border-b border-slate-100 p-4 lg:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <Input className="pl-9" placeholder="Search name, role, branch or place" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search photos" />
          </div>
          <Select value={branchId} onChange={(event) => setBranchId(event.target.value)} aria-label="Branch" className="lg:w-52">
            <option value="">All branches</option>
            {(branches ?? []).map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
          </Select>
          <Input type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} aria-label="From date" className="lg:w-40" />
          <Input type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} aria-label="To date" className="lg:w-40" />
          <Button tone="ghost" icon={RefreshCw} onClick={load} aria-label="Refresh" />
        </div>

        {state.error ? (
          <div className="p-4"><Alert>{state.error}</Alert></div>
        ) : state.loading && state.rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">Loading photos…</p>
        ) : days.length === 0 ? (
          <EmptyState icon={Camera} title={state.rows.length ? 'No photo matches' : 'No photos yet'}>
            {state.rows.length ? 'Change the search or filters.' : 'Photos appear here once someone taps Save in a phone app camera.'}
          </EmptyState>
        ) : (
          <div className="space-y-6 p-4">
            {days.map(([key, photos]) => (
              <section key={key}>
                <h3 className="mb-2 text-sm font-semibold text-slate-700">{dayLabel(key)} <span className="font-normal text-slate-400">· {photos.length} photo{photos.length === 1 ? '' : 's'}</span></h3>
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                  {photos.map((photo) => (
                    <li key={photo.photo_id}>
                      <button type="button" onClick={() => setOpen(photo)} className="group block w-full overflow-hidden rounded-2xl bg-white text-left ring-1 ring-slate-200 hover:ring-amber-400">
                        <div className="aspect-[4/3] bg-slate-100">
                          <img src={`data:image/jpeg;base64,${photo.thumb_base64}`} alt={`Photo by ${photo.uploader_name}`} className="size-full object-cover" loading="lazy" />
                        </div>
                        <div className="p-2 text-xs">
                          <p className="truncate font-semibold text-slate-800">{photo.uploader_name}</p>
                          <p className="truncate text-slate-500">{new Date(photo.taken_at).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })} · {photo.branch_name ?? ROLE[photo.uploader_role]}</p>
                          {photo.location_label && <p className="truncate text-slate-400">{photo.location_label}</p>}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {state.hasMore && <Button tone="subtle" className="w-full" loading={loadingMore} onClick={loadMore}>Load older photos</Button>}
          </div>
        )}
      </Card>

      <PhotoModal
        photo={open}
        onClose={() => setOpen(null)}
        onDeleted={(photo) => {
          setOpen(null)
          setNotice(`Photo by ${photo.uploader_name} (${when(photo.taken_at)}) deleted.`)
          load()
        }}
      />
    </div>
  )
}
