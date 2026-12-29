import { useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Images, TriangleAlert } from 'lucide-react'
import { cx } from '../../components/ui'
import { IssueChips, ItemLines, ReaderBadge, SlipLightbox } from '../../components/OrderSlipsReview'
import { manilaToday } from '../../lib/branchFinance'
import { peso } from '../../lib/financeMonth'
import { LIVE } from '../../lib/liveUpdates'
import { Empty, Panel, Row, useLoad } from '../Employee_Account/employeeUi'
import { shiftDay, slipRpc } from './accountantSlips'
import { LoadError, Loading } from './accountantAppParts'

const live = { live: [LIVE.orderSlips, LIVE.orderSlipReadings] }
const dateTitle = (dateKey) => new Date(`${dateKey}T12:00:00`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
const amount = (value) => (value === null || value === undefined ? '—' : peso(value, 2))
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

function DayPicker({ date, onChange }) {
  const today = manilaToday()
  const button = 'grid size-11 shrink-0 place-items-center rounded-2xl text-slate-600 active:bg-slate-100 disabled:opacity-30'
  return (
    <div className="flex items-center justify-between rounded-2xl bg-white p-1 ring-1 ring-slate-200/80">
      <button type="button" onClick={() => onChange(shiftDay(date, -1))} className={button} aria-label="Previous day"><ChevronLeft className="size-5" /></button>
      <label className="relative grid min-h-11 flex-1 place-items-center text-sm font-semibold text-slate-900">
        <span>{date === today ? `Today, ${dateTitle(date)}` : dateTitle(date)}</span>
        <input type="date" value={date} max={today} onChange={(event) => onChange(event.target.value || today)} onClick={(event) => { try { event.currentTarget.showPicker?.() } catch { /* the phone opens it by itself */ } }}
          className="absolute inset-0 size-full opacity-0" aria-label="Choose a date" />
      </label>
      <button type="button" disabled={date >= today} onClick={() => onChange(shiftDay(date, 1))} className={button} aria-label="Next day"><ChevronRight className="size-5" /></button>
    </div>
  )
}

function BranchSlips({ token, branch, date }) {
  const key = `${branch.branch_id}:${date}`
  const args = { p_session_token: token, p_branch_id: branch.branch_id, p_slip_date: date }
  const state = useLoad(async () => {
    const [photos, slips] = await Promise.all([slipRpc('office_list_order_slips', args), slipRpc('office_list_order_slip_readings', args)])
    return { key, photos, slips }
  }, [token, key], live)
  const [problemsOnly, setProblemsOnly] = useState(false)
  const [viewer, setViewer] = useState(null)
  if (state.error) return <LoadError message={state.error} onRetry={state.reload} />
  if (state.data?.key !== key) return <Loading>Loading order slips…</Loading>
  const { photos, slips } = state.data
  const problems = slips.filter((slip) => slip.issues?.length)
  const shown = problemsOnly ? problems : slips
  const slipTotal = branch.slip_total === null ? null : Number(branch.slip_total)
  const recorded = branch.recorded_sales === null ? null : Number(branch.recorded_sales)

  return (
    <>
      <Panel>
        <dl className="divide-y divide-slate-100">
          <Row label="Order slips total" value={amount(slipTotal)} />
          <Row label="Recorded sales (CRJ)" value={recorded === null ? 'No entry yet' : amount(recorded)} />
          {slipTotal !== null && recorded !== null && <Row label="Difference" value={slipTotal === recorded ? 'None, they match' : `${amount(Math.abs(slipTotal - recorded))} ${slipTotal > recorded ? 'more on the slips' : 'less on the slips'}`} />}
        </dl>
      </Panel>
      {photos.length === 0 ? <Panel><Empty icon={Images}>No order slip photos for this day.</Empty></Panel> : (
        <Panel title={plural(photos.length, 'photo')}>
          <div className="grid grid-cols-3 gap-2">
            {photos.map((photo, index) => (
              <button key={photo.photo_id} type="button" onClick={() => setViewer(index)} aria-label={`Open photo ${index + 1}`}
                className="relative aspect-[3/4] overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200">
                <img src={`data:image/jpeg;base64,${photo.thumb_base64}`} alt="" className="size-full object-cover" loading="lazy" />
                <ReaderBadge photo={photo} />
              </button>
            ))}
          </div>
        </Panel>
      )}
      {slips.length > 0 && (
        <section className="space-y-2">
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white p-1 ring-1 ring-slate-200/80" role="group" aria-label="Slips shown">
            {[[false, `All (${slips.length})`], [true, `To check (${problems.length})`]].map(([value, label]) => (
              <button key={label} type="button" onClick={() => setProblemsOnly(value)} aria-pressed={problemsOnly === value}
                className={cx('min-h-10 rounded-xl text-sm font-semibold', problemsOnly === value ? 'bg-brand-700 text-white' : 'text-slate-600')}>{label}</button>
            ))}
          </div>
          {shown.length === 0 && <Panel><p className="text-sm text-slate-500">No problems found on the slips read so far.</p></Panel>}
          {shown.map((slip) => (
            <button key={`${slip.photo_id}-${slip.slip_index}`} type="button" onClick={() => setViewer(photos.findIndex((photo) => photo.photo_id === slip.photo_id))}
              className="block w-full rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200/80 active:scale-[0.99]">
              <span className="mb-2 flex items-baseline justify-between gap-3"><span className="text-sm font-semibold text-slate-900">OS {slip.slip_no ?? 'no. not read'}</span><span className="text-sm font-semibold tabular-nums text-slate-900">{amount(slip.written_total ?? slip.computed_total)}</span></span>
              <ItemLines items={slip.items ?? []} />
              <span className="mt-3 block"><IssueChips slip={slip} /></span>
            </button>
          ))}
          <p className="px-1 text-xs text-slate-500">Read by AI, so it can be wrong. Tap a slip to compare it with the photo.</p>
        </section>
      )}
      {viewer !== null && photos[viewer] && (
        <SlipLightbox sessionToken={token} branchName={branch.branch_name} photos={photos} slips={slips} index={viewer} onIndex={setViewer} onClose={() => setViewer(null)} />
      )}
    </>
  )
}

export default function AccountantAppSlips({ token, date, onDate }) {
  const [branchId, setBranchId] = useState('')
  const state = useLoad(async () => ({ date, branches: await slipRpc('office_list_order_slip_branches', { p_session_token: token, p_slip_date: date }) }), [token, date], live)
  const ready = state.data?.date === date
  const branch = ready ? state.data.branches.find((item) => item.branch_id === branchId) : null
  const open = (id) => {
    setBranchId(id)
    window.scrollTo({ top: 0 })
  }
  return (
    <div className="space-y-4">
      <DayPicker date={date} onChange={onDate} />
      {branchId && (
        <button type="button" onClick={() => open('')} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-brand-700"><ArrowLeft className="size-4" aria-hidden="true" /> All branches</button>
      )}
      {state.error ? <LoadError message={state.error} onRetry={state.reload} /> : !ready ? <Loading /> : branch ? (
        <>
          <h2 className="px-1 text-lg font-semibold text-slate-900">{branch.branch_name}</h2>
          <BranchSlips token={token} branch={branch} date={date} />
        </>
      ) : (
        <ul className="space-y-3">
          {state.data.branches.map((item) => (
            <li key={item.branch_id}>
              <button type="button" onClick={() => open(item.branch_id)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200/80 active:scale-[0.99]">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-semibold text-slate-900">{item.branch_name}</span>
                  <span className="mt-0.5 block text-sm text-slate-500">
                    {!item.photo_count ? 'No photos yet' : `${plural(item.photo_count, 'photo')} · ${plural(item.slip_count, 'slip')} read${item.slip_total === null ? '' : ` · ${peso(item.slip_total)}`}`}
                  </span>
                  {item.issue_count > 0 && <span className="mt-1.5 inline-flex items-center gap-1 text-sm font-semibold text-rose-700"><TriangleAlert className="size-4" aria-hidden="true" /> {plural(item.issue_count, 'slip')} to check</span>}
                </span>
                <ChevronRight className="size-5 shrink-0 text-slate-300" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
