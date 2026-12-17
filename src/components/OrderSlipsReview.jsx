import { useEffect, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Download, Images, Loader2, Store, X } from 'lucide-react'
import { supabase } from '../lib/client'
import { manilaToday } from '../lib/branchFinance'
import { LIVE } from '../lib/liveUpdates'
import { useLoad } from '../Pages/Employee_Account/employeeUi'
import { cx } from './ui'

/*
  TAFI Admin and Accountant: every branch's daily order slip photos, taken with the Branch Admin
  phone app (migrations 20261218280000 and 20261218290000). Read only.
*/

const rpc = async (name, args) => {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(error.message)
  return data ?? []
}
const shiftDay = (dateKey, days) => {
  const date = new Date(`${dateKey}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
const longDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
const shortDate = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })
const timeLabel = (value) => new Date(value).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })

function SlipLightbox({ sessionToken, branchName, photos, index, onIndex, onClose }) {
  const photo = photos[index]
  const image = useLoad(async () => (await rpc('office_get_order_slip', { p_session_token: sessionToken, p_photo_id: photo.photo_id }))[0] ?? null,
    [sessionToken, photo.photo_id])

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowLeft' && index > 0) onIndex(index - 1)
      if (event.key === 'ArrowRight' && index < photos.length - 1) onIndex(index + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, onClose, onIndex, photos.length])

  const src = image.data ? `data:${image.data.content_type};base64,${image.data.file_base64}` : `data:image/jpeg;base64,${photo.thumb_base64}`
  const downloadName = `${branchName} ${photo.file_name}`.replace(/[\\/:*?"<>|]+/g, '-')

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-slate-950/95 text-white" role="dialog" aria-modal="true" aria-label="Order slip photo">
      <div className="flex items-center gap-3 px-5 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{branchName} · Photo {index + 1} of {photos.length}</p>
          <p className="truncate text-xs text-white/60">{longDate(photo.slip_date)} · saved {timeLabel(photo.uploaded_at)}{photo.uploaded_by ? ` by ${photo.uploaded_by}` : ''}</p>
        </div>
        {image.data && (
          <a href={src} download={downloadName} className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm font-medium hover:bg-white/20">
            <Download className="size-4" /> Download
          </a>
        )}
        <button type="button" onClick={onClose} className="rounded-xl bg-white/10 p-2 hover:bg-white/20" aria-label="Close"><X className="size-5" /></button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center gap-3 px-3 pb-5">
        <button type="button" disabled={index === 0} onClick={() => onIndex(index - 1)} className="rounded-full bg-white/10 p-3 hover:bg-white/20 disabled:opacity-20" aria-label="Previous photo"><ChevronLeft className="size-6" /></button>
        <div className="relative flex h-full min-w-0 flex-1 items-center justify-center">
          <img src={src} alt={`Order slip ${index + 1}`} className={cx('max-h-full max-w-full rounded-lg object-contain shadow-2xl', image.loading && 'blur-sm')} />
          {image.loading && <Loader2 className="absolute size-8 animate-spin text-white/80" />}
          {image.error && <p className="absolute bottom-3 rounded-xl bg-rose-500/20 px-3 py-2 text-xs text-rose-200">{image.error}</p>}
        </div>
        <button type="button" disabled={index >= photos.length - 1} onClick={() => onIndex(index + 1)} className="rounded-full bg-white/10 p-3 hover:bg-white/20 disabled:opacity-20" aria-label="Next photo"><ChevronRight className="size-6" /></button>
      </div>
    </div>
  )
}

export default function OrderSlipsReview({ sessionToken }) {
  const [today] = useState(manilaToday)
  const [date, setDate] = useState(today)
  const [branchId, setBranchId] = useState('')
  const [viewer, setViewer] = useState(null)

  const branches = useLoad(() => rpc('office_list_order_slip_branches', { p_session_token: sessionToken, p_slip_date: date }),
    [sessionToken, date], { live: [LIVE.orderSlips] })
  const branchList = branches.data ?? []
  const selected = branchList.find((branch) => branch.branch_id === branchId) ?? null
  const photos = useLoad(() => (branchId ? rpc('office_list_order_slips', { p_session_token: sessionToken, p_branch_id: branchId, p_slip_date: date }) : Promise.resolve([])),
    [sessionToken, branchId, date], { live: [LIVE.orderSlips] })
  const recent = useLoad(() => (branchId ? rpc('office_list_order_slip_dates', { p_session_token: sessionToken, p_branch_id: branchId, p_limit: 14 }) : Promise.resolve([])),
    [sessionToken, branchId], { live: [LIVE.orderSlips] })
  const photoList = photos.data ?? []

  const sent = branchList.filter((branch) => branch.photo_count > 0).length
  const totalPhotos = branchList.reduce((sum, branch) => sum + branch.photo_count, 0)

  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-gold-100 text-gold-700"><Images className="size-5" /></span>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Order Slips</h2>
              <p className="text-sm text-slate-500">Daily order slip photos from each branch’s phone app.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setDate(shiftDay(date, -1))} className="rounded-xl p-2 text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50" aria-label="Previous day"><ChevronLeft className="size-4" /></button>
            <label className="flex items-center gap-2 rounded-xl px-3 py-2 ring-1 ring-slate-200">
              <CalendarDays className="size-4 text-gold-600" />
              <input type="date" value={date} max={today} onChange={(event) => setDate(event.target.value || today)} className="bg-transparent text-sm font-medium text-slate-800 outline-none" aria-label="Slip date" />
            </label>
            <button type="button" disabled={date >= today} onClick={() => setDate(shiftDay(date, 1))} className="rounded-xl p-2 text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-40" aria-label="Next day"><ChevronRight className="size-4" /></button>
            {date !== today && <button type="button" onClick={() => setDate(today)} className="rounded-xl bg-brand-800 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700">Today</button>}
          </div>
        </div>
        <p className="mt-4 text-sm text-slate-600">
          <strong className="text-slate-900">{longDate(date)}</strong>
          {!branches.loading && !branches.error && <> · {sent} of {branchList.length} branches sent slips · {totalPhotos} photo{totalPhotos === 1 ? '' : 's'}</>}
        </p>
      </section>

      {branches.error ? <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{branches.error}</p>
        : branches.loading && !branches.data ? <p className="text-sm text-slate-500">Loading branches…</p>
          : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {branchList.map((branch) => {
                const active = branch.branch_id === branchId
                return (
                  <button key={branch.branch_id} type="button" onClick={() => setBranchId(active ? '' : branch.branch_id)} aria-pressed={active}
                    className={cx('flex items-center gap-3 rounded-2xl p-4 text-left shadow-sm ring-1 transition',
                      active ? 'bg-brand-800 text-white ring-brand-800' : 'bg-white ring-slate-200/70 hover:ring-gold-300')}>
                    <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', active ? 'bg-gold-400 text-brand-950' : 'bg-slate-100 text-slate-500')}><Store className="size-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className={cx('block truncate text-sm font-semibold', active ? 'text-white' : 'text-slate-900')}>{branch.branch_name}</span>
                      <span className={cx('block truncate text-xs', active ? 'text-brand-100' : 'text-slate-500')}>
                        {branch.photo_count ? `Last saved ${timeLabel(branch.last_uploaded_at)}` : 'No slips for this day'}
                      </span>
                    </span>
                    <span className={cx('shrink-0 rounded-full px-2.5 py-1 text-xs font-bold',
                      branch.photo_count ? (active ? 'bg-gold-400 text-brand-950' : 'bg-emerald-50 text-emerald-700') : (active ? 'bg-white/15 text-white' : 'bg-amber-50 text-amber-700'))}>
                      {branch.photo_count}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

      {selected ? (
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-slate-900">{selected.branch_name}</h3>
              <p className="text-sm text-slate-500">{longDate(date)} · {photoList.length} photo{photoList.length === 1 ? '' : 's'}</p>
            </div>
            {(recent.data ?? []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <span className="self-center text-xs text-slate-400">Recent:</span>
                {recent.data.map((row) => (
                  <button key={row.slip_date} type="button" onClick={() => setDate(row.slip_date)}
                    className={cx('rounded-full px-2.5 py-1 text-xs font-semibold ring-1',
                      row.slip_date === date ? 'bg-brand-800 text-white ring-brand-800' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50')}>
                    {shortDate(row.slip_date)} · {row.photo_count}
                  </button>
                ))}
              </div>
            )}
          </div>
          {photos.loading && !photos.data ? <p className="mt-4 text-sm text-slate-500">Loading photos…</p>
            : photos.error ? <p className="mt-4 text-sm text-rose-600">{photos.error}</p>
              : photoList.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-10 text-center">
                  <Images className="mx-auto size-8 text-slate-300" />
                  <p className="mt-2 text-sm text-slate-500">{selected.branch_name} has no order slip photos for this day.</p>
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                  {photoList.map((photo, index) => (
                    <button key={photo.photo_id} type="button" onClick={() => setViewer(index)}
                      className="group relative aspect-[3/4] overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200 hover:ring-2 hover:ring-gold-400">
                      <img src={`data:image/jpeg;base64,${photo.thumb_base64}`} alt={`Order slip ${index + 1}`} className="size-full object-cover transition group-hover:scale-[1.03]" loading="lazy" />
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-2 pb-1.5 pt-6 text-left text-[11px] font-medium text-white">
                        {timeLabel(photo.uploaded_at)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
        </section>
      ) : !branches.loading && branchList.length > 0 && (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Choose a branch to see its order slip photos.</p>
      )}

      {viewer !== null && photoList[viewer] && (
        <SlipLightbox sessionToken={sessionToken} branchName={selected?.branch_name ?? ''} photos={photoList} index={viewer} onIndex={setViewer} onClose={() => setViewer(null)} />
      )}
    </div>
  )
}
