import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Camera, ChevronLeft, ChevronRight, Download, ImagePlus, Images, Landmark, Loader2, Monitor, Trash2, X } from 'lucide-react'
import { Alert, Badge, cx } from '../../components/ui'
import { formatPesoCents, manilaToday, monthLabel } from '../../lib/branchFinance'
import { uploadRoyaltyReceiptFiles } from '../../lib/royaltyReceipts'
import { deleteFinanceRoyaltyFeeReceipt, getFinanceRoyaltyFeeReceipt, listFinanceRoyaltyFeeReceipts } from '../../lib/supabase'
import { PAYMENT_STATUSES } from '../../lib/tunaRoyalty'
import { useRoyaltyMonths } from './royaltyData'
import { Panel } from '../Employee_Account/employeeUi'

const PARTS = [
  { value: 'check', label: '20% Check', hint: 'Check photo or deposit slip', tone: 'bg-sky-50 text-sky-700 ring-sky-200' },
  { value: 'cash', label: '80% Cash', hint: 'Deposit slip or bank receipt', tone: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  { value: 'other', label: 'Other', hint: 'Anything else for this month', tone: 'bg-slate-50 text-slate-600 ring-slate-200' },
]
const ACCEPTED = 'image/jpeg,image/png,image/webp'
const statusOf = (value) => PAYMENT_STATUSES.find((s) => s.value === value)?.label ?? 'Pending'
const statusTone = (value) => (value === 'pending' || !value ? 'amber' : 'green')
const shortDate = (value) => (value ? new Date(value).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }) : '')

// Camera photos all arrive named like "image.jpg", so each gets a dated name.
const namePhotos = (files) => files.map((file, index) => {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
  return new File([file], `receipt-${stamp}${index ? `-${index + 1}` : ''}.${extension}`, { type: file.type })
})

function AddButtons({ onFiles, disabled }) {
  const cameraRef = useRef(null)
  const galleryRef = useRef(null)
  const pick = (event, rename) => {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (files.length) onFiles(rename ? namePhotos(files) : files)
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e, true)} />
      <input ref={galleryRef} type="file" accept={ACCEPTED} multiple hidden onChange={(e) => pick(e, false)} />
      <button type="button" disabled={disabled} onClick={() => cameraRef.current?.click()}
        className="inline-flex items-center justify-center gap-2 rounded-2xl bg-brand-700 py-3 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-50">
        <Camera className="size-4" /> Take photo
      </button>
      <button type="button" disabled={disabled} onClick={() => galleryRef.current?.click()}
        className="inline-flex items-center justify-center gap-2 rounded-2xl bg-white py-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 active:scale-[0.98] disabled:opacity-50">
        <ImagePlus className="size-4" /> From gallery
      </button>
    </div>
  )
}

function Viewer({ list, index, images, onIndex, onClose, onDelete, busy }) {
  const receipt = list[index]
  const image = images[receipt.receipt_id]
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950" role="dialog" aria-modal="true" aria-label={receipt.file_name}>
      <div className="flex items-center gap-2 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{PARTS.find((p) => p.value === receipt.payment_part)?.label ?? 'Other'}</p>
          <p className="truncate text-xs text-slate-400">{index + 1} of {list.length} · {receipt.uploaded_by_role} · {shortDate(receipt.uploaded_at)}</p>
        </div>
        {image?.src && <a href={image.src} download={receipt.file_name} className="rounded-xl bg-white/10 p-2.5" aria-label="Download"><Download className="size-5" /></a>}
        <button type="button" onClick={() => onDelete(receipt)} disabled={busy} className="rounded-xl bg-rose-500/20 p-2.5 text-rose-300 disabled:opacity-50" aria-label="Delete"><Trash2 className="size-5" /></button>
        <button type="button" onClick={onClose} className="rounded-xl bg-white/10 p-2.5" aria-label="Close"><X className="size-5" /></button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-3">
        {image?.src ? <img src={image.src} alt={receipt.file_name} className="max-h-full max-w-full rounded-xl object-contain" />
          : <p className="text-sm text-slate-400">{image?.error ?? 'Loading…'}</p>}
        <button type="button" onClick={() => onIndex(index - 1)} disabled={index === 0}
          className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white disabled:opacity-20" aria-label="Previous"><ChevronLeft className="size-5" /></button>
        <button type="button" onClick={() => onIndex(index + 1)} disabled={index >= list.length - 1}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white disabled:opacity-20" aria-label="Next"><ChevronRight className="size-5" /></button>
      </div>
    </div>
  )
}

// One month of one branch: amounts and its receipts, grouped by payment part.
function MonthSheet({ row, token, onClose, onCountChange }) {
  const [receipts, setReceipts] = useState(null)
  const [images, setImages] = useState({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyPart, setBusyPart] = useState('')
  const [progress, setProgress] = useState('')
  const [viewer, setViewer] = useState(null) // { list, index }
  const breakdown = row.breakdown

  const load = useCallback(async () => {
    const { data, error: loadError } = await listFinanceRoyaltyFeeReceipts(token, row.billing_id)
    if (loadError) throw new Error(loadError.message)
    setReceipts(data ?? [])
    onCountChange(row.billing_id, (data ?? []).length)
    return data ?? []
  }, [token, row.billing_id, onCountChange])

  useEffect(() => {
    load().catch((err) => setError(err.message))
  }, [load])

  // Load the images one by one (each is fetched separately).
  useEffect(() => {
    const missing = (receipts ?? []).filter((r) => !images[r.receipt_id])
    if (!missing.length) return undefined
    let cancelled = false
    ;(async () => {
      for (const receipt of missing) {
        const { data, error: imageError } = await getFinanceRoyaltyFeeReceipt(token, receipt.receipt_id)
        if (cancelled) return
        const image = data?.[0]
        setImages((current) => ({
          ...current,
          [receipt.receipt_id]: imageError || !image ? { error: imageError?.message || 'Unavailable' } : { src: `data:${image.content_type};base64,${image.file_base64}` },
        }))
      }
    })()
    return () => { cancelled = true }
  }, [receipts, images, token])

  // Lock the page behind the sheet.
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [])

  const upload = async (part, files) => {
    setError('')
    setNotice('')
    setBusyPart(part)
    const { uploaded, failures } = await uploadRoyaltyReceiptFiles(token, row.billing_id, files.map((file) => ({ file, part })), setProgress)
    setProgress('')
    setBusyPart('')
    await load().catch(() => {})
    if (uploaded) setNotice(`${uploaded} image${uploaded === 1 ? '' : 's'} added to ${PARTS.find((p) => p.value === part)?.label}.`)
    if (failures.length) setError(`Could not upload ${failures.join('; ')}`)
  }

  const remove = async (receipt) => {
    if (!window.confirm('Delete this receipt image? This cannot be undone.')) return
    setBusyPart('delete')
    const { error: deleteError } = await deleteFinanceRoyaltyFeeReceipt(token, receipt.receipt_id)
    setBusyPart('')
    if (deleteError) {
      setError(deleteError.message)
      return
    }
    setViewer(null)
    await load().catch(() => {})
    setNotice('Receipt deleted.')
  }

  const byPart = (part) => (receipts ?? []).filter((r) => (r.payment_part ?? 'other') === part)

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-100" role="dialog" aria-modal="true" aria-label={`${monthLabel(row.monthKey)} receipts`}>
      <header className="bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-4 pb-5 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <button type="button" onClick={onClose} className="rounded-xl bg-white/10 p-2.5" aria-label="Back"><ChevronLeft className="size-5" /></button>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-brand-100/75">{row.branch_name}</p>
            <p className="truncate text-lg font-semibold">{monthLabel(row.monthKey)}</p>
          </div>
        </div>
        <div className="mx-auto mt-4 grid max-w-xl grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-white/5 p-2.5">
            <p className="text-[10px] uppercase tracking-wide text-brand-100/75">Royalty fee</p>
            <p className="text-sm font-semibold tabular-nums">{formatPesoCents(breakdown.royaltyFee)}</p>
          </div>
          <div className="rounded-2xl bg-white/5 p-2.5">
            <p className="text-[10px] uppercase tracking-wide text-brand-100/75">20% check</p>
            <p className="text-sm font-semibold tabular-nums">{formatPesoCents(breakdown.check20)}</p>
          </div>
          <div className="rounded-2xl bg-white/5 p-2.5">
            <p className="text-[10px] uppercase tracking-wide text-brand-100/75">80% cash</p>
            <p className="text-sm font-semibold tabular-nums">{formatPesoCents(breakdown.cash80)}</p>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-xl space-y-4 px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <Alert>{error}</Alert>
          <Alert tone="green">{notice}</Alert>
          {receipts === null ? (
            <p className="py-10 text-center text-sm text-slate-500">Loading receipts…</p>
          ) : PARTS.map((part) => {
            const list = byPart(part.value)
            const status = part.value === 'check' ? row.check_status : part.value === 'cash' ? row.cash_status : null
            return (
              <section key={part.value} className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
                <div className="mb-3 flex items-center gap-2">
                  <span className={cx('rounded-full px-2.5 py-1 text-xs font-semibold ring-1', part.tone)}>{part.label}</span>
                  {status && <Badge tone={statusTone(status)}>{statusOf(status)}</Badge>}
                  <span className="ml-auto text-xs text-slate-400">{list.length} image{list.length === 1 ? '' : 's'}</span>
                </div>
                {list.length === 0 ? (
                  <p className="mb-3 rounded-2xl border-2 border-dashed border-slate-200 px-3 py-5 text-center text-xs text-slate-400">{part.hint}</p>
                ) : (
                  <ul className="mb-3 grid grid-cols-3 gap-2">
                    {list.map((receipt, index) => {
                      const image = images[receipt.receipt_id]
                      return (
                        <li key={receipt.receipt_id}>
                          <button type="button" onClick={() => setViewer({ list, index })}
                            className="block aspect-square w-full overflow-hidden rounded-2xl bg-slate-100 ring-1 ring-slate-200" aria-label={`Open ${receipt.file_name}`}>
                            {image?.src ? <img src={image.src} alt="" className="size-full object-cover" loading="lazy" />
                              : <span className="grid size-full place-items-center text-slate-300"><Loader2 className="size-5 animate-spin" /></span>}
                          </button>
                          <p className="mt-1 truncate text-center text-[10px] text-slate-400">{shortDate(receipt.uploaded_at)}</p>
                        </li>
                      )
                    })}
                  </ul>
                )}
                {busyPart === part.value
                  ? <p className="flex items-center justify-center gap-2 py-3 text-sm text-slate-500"><Loader2 className="size-4 animate-spin" /> {progress || 'Uploading…'}</p>
                  : <AddButtons disabled={Boolean(busyPart)} onFiles={(files) => upload(part.value, files)} />}
              </section>
            )
          })}
        </div>
      </div>

      {viewer && (
        <Viewer list={viewer.list} index={viewer.index} images={images} busy={Boolean(busyPart)}
          onIndex={(index) => setViewer((v) => ({ ...v, index }))} onClose={() => setViewer(null)} onDelete={remove} />
      )}
    </div>
  )
}

export default function TafiAppRoyalty({ token }) {
  const thisYear = Number(manilaToday().slice(0, 4))
  const [year, setYear] = useState(thisYear)
  const months = useRoyaltyMonths(token, year)
  const [branchId, setBranchId] = useState('')
  const [open, setOpen] = useState(null)

  const branches = useMemo(() => {
    const seen = new Map()
    months.rows.forEach((row) => { if (!seen.has(row.branch_id)) seen.set(row.branch_id, row.branch_name) })
    return [...seen.entries()].map(([id, name]) => ({ id, name }))
  }, [months.rows])
  const activeBranch = branches.some((b) => b.id === branchId) ? branchId : branches[0]?.id ?? ''
  const list = months.rows
    .filter((row) => row.branch_id === activeBranch)
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey))

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-3xl bg-white p-2 shadow-sm ring-1 ring-slate-200/70">
        <button type="button" onClick={() => setYear((y) => y - 1)} className="rounded-2xl p-2.5 text-slate-500 hover:bg-slate-50" aria-label="Previous year"><ChevronLeft className="size-5" /></button>
        <p className="text-base font-semibold tabular-nums text-slate-900">{year}</p>
        <button type="button" onClick={() => setYear((y) => y + 1)} disabled={year >= thisYear} className="rounded-2xl p-2.5 text-slate-500 hover:bg-slate-50 disabled:opacity-30" aria-label="Next year"><ChevronRight className="size-5" /></button>
      </div>

      {branches.length > 1 && (
        <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
          <div className="flex w-max gap-2">
            {branches.map((b) => (
              <button key={b.id} type="button" onClick={() => setBranchId(b.id)}
                className={cx('rounded-full px-4 py-2 text-xs font-semibold ring-1 transition',
                  activeBranch === b.id ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200')}>
                {b.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <Alert>{months.error}</Alert>

      {months.loading ? (
        <p className="py-10 text-center text-sm text-slate-500">Loading months…</p>
      ) : list.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <span className="grid size-14 place-items-center rounded-3xl bg-gold-50 text-gold-600"><Landmark className="size-7" /></span>
            <p className="font-semibold text-slate-900">No royalty months for {year}</p>
          </div>
        </Panel>
      ) : (
        <ul className="space-y-2.5">
          {list.map((row) => {
            const count = months.counts[row.billing_id] ?? 0
            const billed = Boolean(row.billing_id)
            const paid = billed && row.check_status !== 'pending' && row.cash_status !== 'pending'
            return (
              <li key={`${row.branch_id}-${row.monthKey}`}>
                <button type="button" disabled={!billed} onClick={() => setOpen(row)}
                  className={cx('flex w-full items-center gap-3 rounded-3xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200/70 transition active:scale-[0.99]',
                    !billed && 'opacity-60')}>
                  <span className={cx('grid size-12 shrink-0 place-items-center rounded-2xl text-center leading-none',
                    paid ? 'bg-emerald-50 text-emerald-700' : billed ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-400')}>
                    <span>
                      <span className="block text-[10px] font-semibold uppercase">{monthLabel(row.monthKey, 'short').split(' ')[0]}</span>
                      <span className="block text-base font-bold">{row.monthKey.slice(5)}</span>
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-slate-900">{monthLabel(row.monthKey)}</span>
                    {billed ? (
                      <span className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold tabular-nums text-slate-700">{formatPesoCents(row.breakdown.royaltyFee)}</span>
                        <Badge tone={statusTone(row.check_status)}>Check · {statusOf(row.check_status)}</Badge>
                        <Badge tone={statusTone(row.cash_status)}>Cash · {statusOf(row.cash_status)}</Badge>
                      </span>
                    ) : (
                      <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><Monitor className="size-3.5" /> Not billed yet — create it on the laptop</span>
                    )}
                  </span>
                  {billed && (
                    <span className={cx('flex shrink-0 flex-col items-center rounded-2xl px-2.5 py-1.5 text-xs font-semibold',
                      count ? 'bg-sky-50 text-sky-700' : 'bg-rose-50 text-rose-600')}>
                      <Images className="size-4" />
                      {count}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {open && <MonthSheet row={open} token={token} onClose={() => setOpen(null)} onCountChange={months.setCount} />}
    </div>
  )
}
