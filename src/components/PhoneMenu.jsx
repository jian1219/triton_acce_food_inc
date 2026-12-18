import { useState } from 'react'
import { ChevronRight, FileText, Menu, X } from 'lucide-react'
import { supabase } from '../lib/client'
import { formatDate } from '../lib/workflowApi'
import { LIVE } from '../lib/liveUpdates'
import { useLoad } from '../Pages/Employee_Account/employeeUi'
import { FileAttachment, ImageViewer } from './PhoneAnnouncements'
import { cx } from './ui'

// The ☰ menu at the top right of every phone app (TAFI Admin, Branch Admin, Store Manager,
// Employee). For now it holds one item, Memo: the memos TAFI Admin posts in TAFI Connect > Memo
// (migration 20261218370000_tafi_memos). New memos also arrive as a phone notification.
// A gold dot on ☰ means there are memos this phone has not opened yet.

const SEEN_KEY = 'triton-memos-seen'
// On a phone's first visit only the last week's memos count as new.
const FIRST_VISIT_NEW_DAYS = 7

async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

const isNewSince = (seenAt) => (memo) => (seenAt
  ? new Date(memo.created_at).getTime() > new Date(seenAt).getTime()
  : Date.now() - new Date(memo.created_at).getTime() < FIRST_VISIT_NEW_DAYS * 86400000)

function MemoCard({ memo, isNew, onViewImage }) {
  return (
    <li className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex items-center gap-2">
        <p className="text-[11px] font-medium text-slate-500">{formatDate(memo.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</p>
        {isNew && <span className="rounded-full bg-gold-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gold-700">New</span>}
      </div>
      <p className="mt-1 break-words text-base font-semibold text-slate-900">{memo.subject}</p>
      {memo.body && <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-relaxed text-slate-700">{memo.body}</p>}
      {memo.attachment_name && (
        <FileAttachment name={memo.attachment_name} contentType={memo.attachment_content_type}
          sizeBytes={memo.attachment_size_bytes} onViewImage={onViewImage}
          loadFile={async () => (await call('app_get_memo_attachment', { p_memo_id: memo.memo_id }))?.[0]} />
      )}
    </li>
  )
}

// Full-screen list of every memo.
function MemoScreen({ memos, seenAt, onClose }) {
  const [image, setImage] = useState(null)
  const list = memos.data ?? []

  const closeImage = () => {
    if (image) URL.revokeObjectURL(image.url)
    setImage(null)
  }

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-100" role="dialog" aria-modal="true" aria-label="Memo">
      <div className="bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-4 pb-4 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <span className="grid size-10 place-items-center rounded-2xl bg-white/10 text-gold-300"><FileText className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-semibold">Memo</p>
            <p className="text-xs text-brand-100/75">From TAFI head office</p>
          </div>
          <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-white/10" aria-label="Close memos">
            <X className="size-5" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[var(--bottom-clear)]">
        <div className="mx-auto max-w-xl">
          {memos.loading && !list.length ? (
            <p className="py-10 text-center text-sm text-slate-500">Loading memos…</p>
          ) : memos.error ? (
            <p className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">{memos.error}</p>
          ) : list.length === 0 ? (
            <div className="py-14 text-center">
              <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-white text-slate-400 ring-1 ring-slate-200"><FileText className="size-5" /></span>
              <p className="mt-3 text-sm font-medium text-slate-700">No memos yet</p>
              <p className="mt-1 text-xs text-slate-500">Memos from TAFI will show here.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {list.map((memo) => (
                <MemoCard key={memo.memo_id} memo={memo} isNew={isNewSince(seenAt)(memo)} onViewImage={setImage} />
              ))}
            </ul>
          )}
        </div>
      </div>
      <ImageViewer image={image} onClose={closeImage} />
    </div>
  )
}

export default function PhoneMenu() {
  const memos = useLoad(() => call('app_list_memos', { p_limit: 100 }), [], { live: [LIVE.memos] })
  const [seenAt, setSeenAt] = useState(() => window.localStorage.getItem(SEEN_KEY))
  const [open, setOpen] = useState(false)
  // What counted as seen when the memo screen opened, so its "New" tags stay while it is open.
  const [screenSeenAt, setScreenSeenAt] = useState(undefined)

  const newCount = (memos.data ?? []).filter(isNewSince(seenAt)).length

  const openMemos = () => {
    setOpen(false)
    setScreenSeenAt(seenAt)
    const now = new Date().toISOString()
    window.localStorage.setItem(SEEN_KEY, now)
    setSeenAt(now)
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={newCount ? `Menu, ${newCount} new memo${newCount === 1 ? '' : 's'}` : 'Menu'}
        className="relative grid size-9 shrink-0 place-items-center rounded-full bg-white/10 text-white transition active:scale-95">
        <Menu className="size-5" aria-hidden="true" />
        {newCount > 0 && <span className="absolute right-1 top-1 size-2.5 rounded-full bg-gold-400 ring-2 ring-brand-800" />}
      </button>

      {open && (
        <div className="fixed inset-0 z-[55]" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <nav className="absolute inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
              <p className="text-lg font-semibold text-slate-900">Menu</p>
              <button type="button" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-full bg-slate-100 text-slate-600" aria-label="Close menu">
                <X className="size-4" />
              </button>
            </div>
            <ul className="p-3">
              <li>
                <button type="button" onClick={openMemos}
                  className="flex w-full items-center gap-3 rounded-2xl p-3 text-left transition hover:bg-slate-50 active:scale-[0.99]">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-700 text-gold-300"><FileText className="size-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900">Memo</span>
                    <span className="block text-xs text-slate-500">Official memos from TAFI</span>
                  </span>
                  {newCount > 0 && <span className="rounded-full bg-gold-400 px-2 py-0.5 text-[11px] font-bold text-brand-950">{newCount} new</span>}
                  <ChevronRight className={cx('size-4 text-slate-300', newCount > 0 && 'hidden')} />
                </button>
              </li>
            </ul>
          </nav>
        </div>
      )}

      {screenSeenAt !== undefined && <MemoScreen memos={memos} seenAt={screenSeenAt} onClose={() => setScreenSeenAt(undefined)} />}
    </>
  )
}
