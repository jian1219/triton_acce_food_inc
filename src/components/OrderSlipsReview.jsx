import { useEffect, useState } from 'react'
import {
  AlertTriangle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Download, Images, Loader2,
  RefreshCw, ScanText, Sparkles, Store, X,
} from 'lucide-react'
import { supabase } from '../lib/client'
import { manilaToday } from '../lib/branchFinance'
import { LIVE } from '../lib/liveUpdates'
import { useLoad } from '../Pages/Employee_Account/employeeUi'
import OrderSlipCalendar from './OrderSlipCalendar'
import { cx } from './ui'

/*
  TAFI Admin and Accountant: every branch's daily order slip photos, taken with the Branch Admin
  phone app (migrations 20261218280000 and 20261218290000), and what the AI read on each slip
  (migration 20261218340000): OS no., menu lines, amounts and totals, with problems highlighted.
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
const peso = (value) => (value === null || value === undefined ? '—'
  : `₱${Number(value).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`)
const num = (value) => (value === null || value === undefined ? null : Number(value))

const ISSUES = {
  duplicate: { label: 'Same OS no. twice', bad: true },
  total_mismatch: { label: 'Total does not match', bad: true },
  change_mismatch: { label: 'Wrong change', bad: true },
  no_total: { label: 'No total written' },
  no_items: { label: 'No items read' },
  no_slip_no: { label: 'No OS no.' },
  unclear: { label: 'Hard to read' },
}

function issueDetail(code, slip) {
  const written = num(slip.written_total)
  const items = num(slip.computed_total) ?? 0
  switch (code) {
    case 'duplicate':
      return `OS ${slip.slip_no} is also on a photo saved ${shortDate(slip.duplicate_date)}, ${timeLabel(slip.duplicate_at)}.`
    case 'total_mismatch':
      return `Written total ${peso(written)}, but the items add up to ${peso(items)} (${written > items ? 'over' : 'short'} by ${peso(Math.abs(written - items))}).`
    case 'change_mismatch': {
      const cash = num(slip.cash_received)
      const due = num(slip.amount_due) ?? written ?? items
      return `Cash ${peso(cash)} − ${peso(due)} = ${peso(cash - due)} change, but the slip says ${peso(slip.change_given)}.`
    }
    case 'no_total': return 'No TOTAL is written on the slip; the items add up to ' + peso(items) + '.'
    case 'no_items': return 'The AI could not find any ordered items.'
    case 'no_slip_no': return 'The OS number could not be read.'
    case 'unclear': return slip.note || 'Part of the handwriting is hard to read.'
    default: return code
  }
}

const slipTone = (slip) => (slip.issues?.some((code) => ISSUES[code]?.bad) ? 'bad' : slip.issues?.length ? 'warn' : 'ok')
const orderLabel = (slip) => [
  slip.order_type === 'dine_in' ? 'Dine in' : slip.order_type === 'take_out' ? 'Take out' : null,
  slip.table_no ? `Table ${slip.table_no}` : null,
].filter(Boolean).join(' · ')

export function IssueChips({ slip }) {
  if (!slip.issues?.length) {
    return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700"><CheckCircle2 className="size-3.5" /> OK</span>
  }
  return (
    <span className="flex flex-wrap gap-1">
      {slip.issues.map((code) => (
        <span key={code} title={issueDetail(code, slip)}
          className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', ISSUES[code]?.bad ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800')}>
          {ISSUES[code]?.label ?? code}
        </span>
      ))}
    </span>
  )
}

export function ItemLines({ items, dark = false }) {
  return (
    <ul className="space-y-0.5">
      {items.map((item, index) => (
        <li key={index} className="flex gap-2 text-xs">
          <span className={cx('w-7 shrink-0 tabular-nums', dark ? 'text-white/50' : 'text-slate-400')}>{Number(item.qty)}×</span>
          <span className="min-w-0 flex-1">{item.name}</span>
          <span className="shrink-0 tabular-nums font-medium">{peso(item.amount)}</span>
        </li>
      ))}
    </ul>
  )
}

export function ReaderBadge({ photo }) {
  const base = 'absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold shadow'
  if (photo.reading_status === 'done') {
    return photo.slip_count
      ? <span className={cx(base, 'bg-white/90 text-brand-800')}><ScanText className="size-3" /> {photo.slip_count} slip{photo.slip_count === 1 ? '' : 's'}</span>
      : <span className={cx(base, 'bg-amber-100 text-amber-800')}>No slip found</span>
  }
  if (photo.reading_status === 'failed') return <span className={cx(base, 'bg-rose-600 text-white')}><AlertTriangle className="size-3" /> Not read</span>
  return <span className={cx(base, 'bg-slate-900/70 text-white')}><Loader2 className="size-3 animate-spin" /> Reading</span>
}

export function SlipLightbox({ sessionToken, branchName, photos, slips, index, onIndex, onClose }) {
  const photo = photos[index]
  const image = useLoad(async () => (await rpc('office_get_order_slip', { p_session_token: sessionToken, p_photo_id: photo.photo_id }))[0] ?? null,
    [sessionToken, photo.photo_id])
  const [rereading, setRereading] = useState(false)
  const [rereadError, setRereadError] = useState('')
  const photoSlips = slips.filter((slip) => slip.photo_id === photo.photo_id)

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowLeft' && index > 0) onIndex(index - 1)
      if (event.key === 'ArrowRight' && index < photos.length - 1) onIndex(index + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, onClose, onIndex, photos.length])

  const readAgain = async () => {
    setRereading(true)
    setRereadError('')
    try {
      await rpc('office_reread_order_slip', { p_session_token: sessionToken, p_photo_id: photo.photo_id })
    } catch (error) {
      setRereadError(error.message)
    } finally {
      setRereading(false)
    }
  }

  const src = image.data ? `data:${image.data.content_type};base64,${image.data.file_base64}` : `data:image/jpeg;base64,${photo.thumb_base64}`
  const downloadName = `${branchName} ${photo.file_name}`.replace(/[\\/:*?"<>|]+/g, '-')
  const busy = photo.reading_status === 'queued' || photo.reading_status === 'reading'

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-slate-950/95 text-white" role="dialog" aria-modal="true" aria-label="Order slip photo">
      <div className="flex items-center gap-3 px-5 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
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
      <div className="flex min-h-0 flex-1 flex-col gap-3 px-3 pb-5 lg:flex-row">
        <div className="relative flex min-h-0 flex-1 items-center gap-3">
          <button type="button" disabled={index === 0} onClick={() => onIndex(index - 1)} className="rounded-full bg-white/10 p-3 hover:bg-white/20 disabled:opacity-20 max-lg:absolute max-lg:left-1 max-lg:z-10 max-lg:bg-slate-950/60" aria-label="Previous photo"><ChevronLeft className="size-6" /></button>
          <div className="relative flex h-full min-w-0 flex-1 items-center justify-center">
            <img src={src} alt={`Order slip ${index + 1}`} className={cx('max-h-full max-w-full rounded-lg object-contain shadow-2xl', image.loading && 'blur-sm')} />
            {image.loading && <Loader2 className="absolute size-8 animate-spin text-white/80" />}
            {image.error && <p className="absolute bottom-3 rounded-xl bg-rose-500/20 px-3 py-2 text-xs text-rose-200">{image.error}</p>}
          </div>
          <button type="button" disabled={index >= photos.length - 1} onClick={() => onIndex(index + 1)} className="rounded-full bg-white/10 p-3 hover:bg-white/20 disabled:opacity-20 max-lg:absolute max-lg:right-1 max-lg:z-10 max-lg:bg-slate-950/60" aria-label="Next photo"><ChevronRight className="size-6" /></button>
        </div>

        <aside className="max-h-[45vh] shrink-0 overflow-y-auto rounded-2xl bg-white/[0.06] p-4 ring-1 ring-white/10 lg:max-h-none lg:w-[380px]">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-gold-300" /> Read by AI</p>
            <button data-write type="button" onClick={readAgain} disabled={rereading || busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium hover:bg-white/20 disabled:opacity-40">
              <RefreshCw className={cx('size-3.5', rereading && 'animate-spin')} /> Read again
            </button>
          </div>
          {rereadError && <p className="mt-2 text-xs text-rose-300">{rereadError}</p>}

          {busy ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-white/70"><Loader2 className="size-4 animate-spin" /> Reading this photo…</p>
          ) : photo.reading_status === 'failed' ? (
            <p className="mt-4 rounded-xl bg-rose-500/15 px-3 py-2 text-sm text-rose-200">Could not read this photo. {photo.reading_error}</p>
          ) : photoSlips.length === 0 ? (
            <p className="mt-4 text-sm text-white/70">No order slip was found in this photo.{photo.photo_note ? ` ${photo.photo_note}` : ''}</p>
          ) : (
            <div className="mt-3 space-y-3">
              {photoSlips.map((slip) => {
                const tone = slipTone(slip)
                return (
                  <div key={slip.slip_index} className={cx('rounded-xl p-3 ring-1',
                    tone === 'bad' ? 'bg-rose-500/10 ring-rose-400/50' : tone === 'warn' ? 'bg-amber-400/10 ring-amber-300/40' : 'bg-white/[0.04] ring-white/10')}>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-semibold">OS {slip.slip_no ?? '—'}</p>
                      <p className="text-xs text-white/60">{orderLabel(slip)}</p>
                    </div>
                    <div className="mt-2 border-t border-white/10 pt-2"><ItemLines items={slip.items} dark /></div>
                    <dl className="mt-2 space-y-0.5 border-t border-white/10 pt-2 text-xs">
                      <div className="flex justify-between"><dt className="text-white/60">Items add up to</dt><dd className="tabular-nums">{peso(slip.computed_total)}</dd></div>
                      <div className="flex justify-between font-semibold"><dt>Written total</dt><dd className="tabular-nums">{peso(slip.written_total)}</dd></div>
                      {num(slip.discount) > 0 && (
                        <>
                          <div className="flex justify-between"><dt className="text-white/60">Discount</dt><dd className="tabular-nums">−{peso(slip.discount)}</dd></div>
                          <div className="flex justify-between font-semibold"><dt>Amount paid</dt><dd className="tabular-nums">{peso(slip.amount_due)}</dd></div>
                        </>
                      )}
                      {(slip.cash_received !== null || slip.change_given !== null) && (
                        <div className="flex justify-between"><dt className="text-white/60">Cash / change</dt><dd className="tabular-nums">{peso(slip.cash_received)} / {peso(slip.change_given)}</dd></div>
                      )}
                    </dl>
                    {slip.issues.length > 0 && (
                      <ul className="mt-2 space-y-1 border-t border-white/10 pt-2">
                        {slip.issues.map((code) => (
                          <li key={code} className={cx('flex gap-1.5 text-xs', ISSUES[code]?.bad ? 'text-rose-200' : 'text-amber-200')}>
                            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {issueDetail(code, slip)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              })}
              <p className="text-[11px] text-white/40">AI readings can be wrong. Check the photo when something is flagged.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

function Stat({ label, value, sub, tone }) {
  return (
    <div className={cx('rounded-xl px-4 py-3 ring-1',
      tone === 'bad' ? 'bg-rose-50 ring-rose-200' : tone === 'warn' ? 'bg-amber-50 ring-amber-200' : 'bg-slate-50 ring-slate-200/70')}>
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={cx('mt-0.5 text-lg font-bold tabular-nums', tone === 'bad' ? 'text-rose-700' : tone === 'warn' ? 'text-amber-800' : 'text-slate-900')}>{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </div>
  )
}

function SlipTable({ slips, photos, onOpen }) {
  const [onlyProblems, setOnlyProblems] = useState(false)
  const problems = slips.filter((slip) => slip.issues.length > 0)
  const shown = onlyProblems ? problems : slips
  const photoNumber = (photoId) => photos.findIndex((photo) => photo.photo_id === photoId) + 1

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Sparkles className="size-4 text-gold-600" /> Slips read by AI</h4>
        <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
          {[[false, `All (${slips.length})`], [true, `Problems (${problems.length})`]].map(([value, label]) => (
            <button key={label} type="button" onClick={() => setOnlyProblems(value)} aria-pressed={onlyProblems === value}
              className={cx('rounded-lg px-3 py-1.5', onlyProblems === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">No problems found on the slips read so far.</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl ring-1 ring-slate-200">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">OS no.</th>
                <th className="px-3 py-2">Order</th>
                <th className="px-3 py-2">Menu ordered</th>
                <th className="px-3 py-2 text-right">Items total</th>
                <th className="px-3 py-2 text-right">Written total</th>
                <th className="px-3 py-2">Check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((slip) => {
                const tone = slipTone(slip)
                return (
                  <tr key={`${slip.photo_id}-${slip.slip_index}`} onClick={() => onOpen(slip.photo_id)}
                    className={cx('cursor-pointer align-top hover:bg-slate-50',
                      tone === 'bad' && 'bg-rose-50/70 shadow-[inset_3px_0_0_#e11d48] hover:bg-rose-50',
                      tone === 'warn' && 'bg-amber-50/60 shadow-[inset_3px_0_0_#f59e0b] hover:bg-amber-50')}>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-slate-900">{slip.slip_no ?? '—'}</p>
                      <p className="text-xs text-slate-400">Photo {photoNumber(slip.photo_id)} · {timeLabel(slip.uploaded_at)}</p>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">{orderLabel(slip) || '—'}</td>
                    <td className="px-3 py-2.5 text-slate-700"><ItemLines items={slip.items} /></td>
                    <td className={cx('px-3 py-2.5 text-right tabular-nums', slip.issues.includes('total_mismatch') ? 'font-semibold text-rose-700' : 'text-slate-600')}>{peso(slip.computed_total)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      <p className="font-semibold text-slate-900">{peso(slip.written_total)}</p>
                      {num(slip.discount) > 0 && <p className="text-xs text-slate-500">less {peso(slip.discount)} = {peso(slip.amount_due)}</p>}
                    </td>
                    <td className="px-3 py-2.5"><IssueChips slip={slip} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function OrderSlipsReview({ sessionToken }) {
  const [today] = useState(manilaToday)
  const [date, setDate] = useState(today)
  const [branchId, setBranchId] = useState('')
  const [viewer, setViewer] = useState(null)
  const live = { live: [LIVE.orderSlips, LIVE.orderSlipReadings] }

  const ready = useLoad(() => rpc('office_order_slip_reader_ready', { p_session_token: sessionToken }), [sessionToken])
  const branches = useLoad(() => rpc('office_list_order_slip_branches', { p_session_token: sessionToken, p_slip_date: date }),
    [sessionToken, date], live)
  const branchList = branches.data ?? []
  const selected = branchList.find((branch) => branch.branch_id === branchId) ?? null
  const photos = useLoad(() => (branchId ? rpc('office_list_order_slips', { p_session_token: sessionToken, p_branch_id: branchId, p_slip_date: date }) : Promise.resolve([])),
    [sessionToken, branchId, date], live)
  const readings = useLoad(() => (branchId ? rpc('office_list_order_slip_readings', { p_session_token: sessionToken, p_branch_id: branchId, p_slip_date: date }) : Promise.resolve([])),
    [sessionToken, branchId, date], live)
  const recent = useLoad(() => (branchId ? rpc('office_list_order_slip_dates', { p_session_token: sessionToken, p_branch_id: branchId, p_limit: 14 }) : Promise.resolve([])),
    [sessionToken, branchId], { live: [LIVE.orderSlips] })
  // Every day with slips, of every branch, for the calendar.
  const branchIds = branchList.map((branch) => branch.branch_id).join()
  const slipDays = useLoad(async () => branchIds && (await Promise.all(branchList.map(async (branch) => (
    await rpc('office_list_order_slip_dates', { p_session_token: sessionToken, p_branch_id: branch.branch_id, p_limit: 366 })
  ).map((row) => ({ ...row, branch_id: branch.branch_id, branch_name: branch.branch_name }))))).flat(), [sessionToken, branchIds], { live: [LIVE.orderSlips] })
  const photoList = photos.data ?? []
  const slips = readings.data ?? []

  const sent = branchList.filter((branch) => branch.photo_count > 0).length
  const totalPhotos = branchList.reduce((sum, branch) => sum + branch.photo_count, 0)
  const totalIssues = branchList.reduce((sum, branch) => sum + branch.issue_count, 0)
  // A day on the calendar: when only one branch has slips that day, it opens too.
  const openDay = (day) => {
    setDate(day)
    const withSlips = (slipDays.data || []).filter((row) => row.slip_date === day)
    if (withSlips.length === 1) setBranchId(withSlips[0].branch_id)
  }
  const openPhoto = (photoId) => {
    const index = photoList.findIndex((photo) => photo.photo_id === photoId)
    if (index >= 0) setViewer(index)
  }

  const slipTotal = num(selected?.slip_total)
  const recorded = num(selected?.recorded_sales)
  const difference = slipTotal !== null && recorded !== null ? slipTotal - recorded : null

  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-gold-100 text-gold-700"><Images className="size-5" /></span>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Order Slips</h2>
              <p className="text-sm text-slate-500">Daily order slip photos from each branch, read and checked by AI.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
          {totalIssues > 0 && <> · <span className="font-semibold text-rose-600">{totalIssues} slip{totalIssues === 1 ? '' : 's'} to check</span></>}
        </p>
        {ready.data === false && (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            AI reading is not switched on yet. Photos are kept and will be read automatically once the AI key is added.
          </p>
        )}
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <OrderSlipCalendar days={slipDays.data || []} loading={!slipDays.data && !slipDays.error && !branches.error} error={slipDays.error}
          date={date} today={today} onSelectDate={openDay} />
        {branches.error ? <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{branches.error}</p>
          : branches.loading && !branches.data ? <p className="text-sm text-slate-500">Loading branches…</p>
            : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                {branchList.map((branch) => {
                  const active = branch.branch_id === branchId
                  return (
                    <button key={branch.branch_id} type="button" onClick={() => setBranchId(active ? '' : branch.branch_id)} aria-pressed={active}
                      className={cx('relative flex items-center gap-3 rounded-2xl p-4 text-left shadow-sm ring-1 transition',
                        active ? 'bg-brand-800 text-white ring-brand-800' : branch.issue_count ? 'bg-white ring-rose-300 hover:ring-rose-400' : 'bg-white ring-slate-200/70 hover:ring-gold-300')}>
                      <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', active ? 'bg-gold-400 text-brand-950' : 'bg-slate-100 text-slate-500')}><Store className="size-5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className={cx('block truncate text-sm font-semibold', active ? 'text-white' : 'text-slate-900')}>{branch.branch_name}</span>
                        <span className={cx('block truncate text-xs', active ? 'text-brand-100' : 'text-slate-500')}>
                          {!branch.photo_count ? 'No slips for this day'
                            : branch.slip_count ? `${branch.slip_count} slip${branch.slip_count === 1 ? '' : 's'} · ${peso(branch.slip_total)}`
                              : branch.waiting_count ? 'Reading slips…' : `Last saved ${timeLabel(branch.last_uploaded_at)}`}
                        </span>
                        {branch.issue_count > 0 && (
                          <span className={cx('mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', active ? 'bg-rose-500 text-white' : 'bg-rose-100 text-rose-700')}>
                            <AlertTriangle className="size-3" /> {branch.issue_count} to check
                          </span>
                        )}
                      </span>
                      <span className={cx('shrink-0 rounded-full px-2.5 py-1 text-xs font-bold',
                        branch.photo_count ? (active ? 'bg-gold-400 text-brand-950' : 'bg-emerald-50 text-emerald-700') : (active ? 'bg-white/15 text-white' : 'bg-amber-50 text-amber-700'))}
                        title={`${branch.photo_count} photo${branch.photo_count === 1 ? '' : 's'}`}>
                        {branch.photo_count}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
      </div>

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

          {selected.photo_count > 0 && (
            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Stat label="Slips read" value={selected.slip_count}
                sub={selected.waiting_count ? `${selected.waiting_count} photo${selected.waiting_count === 1 ? '' : 's'} still reading` : selected.failed_count ? `${selected.failed_count} photo${selected.failed_count === 1 ? '' : 's'} not read` : 'All photos read'}
                tone={selected.failed_count ? 'warn' : undefined} />
              <Stat label="Order slip total" value={peso(slipTotal ?? 0)} sub="Written totals on the slips" />
              <Stat label="Recorded sales (CRJ)" value={peso(recorded)} sub={recorded === null ? 'No CRJ entry for this day' : 'Gross sales recorded'} />
              <Stat label="Difference" value={difference === null ? '—' : `${difference > 0 ? '+' : difference < 0 ? '−' : ''}${peso(Math.abs(difference))}`}
                sub={difference === null ? 'Needs slips and CRJ' : difference === 0 ? 'Slips match the CRJ' : difference > 0 ? 'Slips are more than CRJ' : 'Slips are less than CRJ'}
                tone={difference !== null && Math.abs(difference) >= 1 ? 'warn' : undefined} />
              <Stat label="Slips to check" value={selected.issue_count} sub={selected.issue_count ? 'Highlighted below' : 'No problems found'} tone={selected.issue_count ? 'bad' : undefined} />
            </div>
          )}

          {photos.loading && !photos.data ? <p className="mt-4 text-sm text-slate-500">Loading photos…</p>
            : photos.error ? <p className="mt-4 text-sm text-rose-600">{photos.error}</p>
              : photoList.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-10 text-center">
                  <Images className="mx-auto size-8 text-slate-300" />
                  <p className="mt-2 text-sm text-slate-500">{selected.branch_name} has no order slip photos for this day.</p>
                </div>
              ) : (
                <>
                  {readings.error ? <p className="mt-4 text-sm text-rose-600">{readings.error}</p>
                    : slips.length > 0 && <SlipTable slips={slips} photos={photoList} onOpen={openPhoto} />}
                  <h4 className="mt-6 text-sm font-semibold text-slate-900">Photos</h4>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                    {photoList.map((photo, index) => {
                      const flagged = slips.some((slip) => slip.photo_id === photo.photo_id && slip.issues.length > 0)
                      return (
                        <button key={photo.photo_id} type="button" onClick={() => setViewer(index)}
                          className={cx('group relative aspect-[3/4] overflow-hidden rounded-xl bg-slate-100 ring-1 hover:ring-2 hover:ring-gold-400',
                            flagged ? 'ring-2 ring-rose-400' : 'ring-slate-200')}>
                          <img src={`data:image/jpeg;base64,${photo.thumb_base64}`} alt={`Order slip ${index + 1}`} className="size-full object-cover transition group-hover:scale-[1.03]" loading="lazy" />
                          <ReaderBadge photo={photo} />
                          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-2 pb-1.5 pt-6 text-left text-[11px] font-medium text-white">
                            {index + 1} · {timeLabel(photo.uploaded_at)}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
        </section>
      ) : !branches.loading && branchList.length > 0 && (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Choose a branch to see its order slips.</p>
      )}

      {viewer !== null && photoList[viewer] && (
        <SlipLightbox sessionToken={sessionToken} branchName={selected?.branch_name ?? ''} photos={photoList} slips={slips}
          index={viewer} onIndex={setViewer} onClose={() => setViewer(null)} />
      )}
    </div>
  )
}
