import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronRight, Download, Eye, FileText, ImageIcon, Megaphone, Paperclip } from 'lucide-react'
import FileViewer, { canView } from './FileViewer'
import { supabase } from '../lib/client'
import { formatDate } from '../lib/workflowApi'
import { LIVE } from '../lib/liveUpdates'
import { useLoad } from '../Pages/Employee_Account/employeeUi'
import { cx } from './ui'
import { saveUrl } from '../lib/nativeApp'

// TAFI Admin announcements in the phone apps (Branch Admin, Store Manager, Employee).
// New ones also arrive as a phone notification (see migration 20261218260000).

const SEEN_KEY = 'triton-announcements-seen'

async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

// On a phone's first visit only the last week's announcements count as new.
const FIRST_VISIT_NEW_DAYS = 7
const isNewSince = (seenAt) => (announcement) => (seenAt
  ? new Date(announcement.publish_at).getTime() > new Date(seenAt).getTime()
  : Date.now() - new Date(announcement.publish_at).getTime() < FIRST_VISIT_NEW_DAYS * 86400000)

const isImage = (type) => typeof type === 'string' && type.startsWith('image/')

const fileSize = (bytes) => {
  const value = Number(bytes) || 0
  return value >= 1048576 ? `${(value / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(value / 1024))} KB`
}

const decode = (file) => {
  const bytes = Uint8Array.from(atob(file.file_base64), (char) => char.charCodeAt(0))
  return { bytes, url: URL.createObjectURL(new Blob([bytes], { type: file.content_type })) }
}

const saveFile = (url, name) => saveUrl(url, name).finally(() => window.setTimeout(() => URL.revokeObjectURL(url), 60000))

// A file row: tap to view it in the app (images, PDF, Word .docx, Excel .xlsx, text), or use the
// download button. Older .doc / .xls files can only be downloaded. loadFile returns
// { file_name, content_type, file_base64 }. onViewImage gets { url, name, contentType, bytes } for
// the FileViewer. Also used by memos (PhoneMenu).
export function FileAttachment({ name, contentType, sizeBytes, loadFile, onViewImage }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const viewable = canView(contentType)

  const run = async (mode) => {
    setBusy(mode)
    setError('')
    try {
      const file = await loadFile()
      if (!file) throw new Error('The file was not found')
      const { bytes, url } = decode(file)
      if (mode === 'view') onViewImage({ url, bytes, name: file.file_name, contentType: file.content_type })
      else saveFile(url, file.file_name)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const Icon = isImage(contentType) ? ImageIcon : FileText
  return (
    <>
      <div className="mt-2 flex items-center gap-2 rounded-2xl bg-slate-50 p-2.5 ring-1 ring-slate-200/70">
        <button type="button" onClick={() => run(viewable ? 'view' : 'download')} disabled={Boolean(busy)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left active:scale-[0.99] disabled:opacity-60">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-brand-600 ring-1 ring-slate-200"><Icon className="size-4" /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-slate-900">{name}</span>
            <span className="block text-[11px] text-slate-500">{fileSize(sizeBytes)} · {busy ? 'Opening…' : viewable ? 'Tap to view' : 'Tap to download'}</span>
          </span>
          {viewable && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white"><Eye className="size-3.5" /> View</span>}
        </button>
        <button type="button" onClick={() => run('download')} disabled={Boolean(busy)} aria-label={`Download ${name}`}
          className="grid size-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-white disabled:opacity-60">
          <Download className="size-4" />
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </>
  )
}

// "Today", "Yesterday" or the date, with the time.
function whenLabel(value) {
  const day = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(date)
  const at = new Date(value)
  const time = at.toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })
  if (day(at) === day(new Date())) return `Today, ${time}`
  if (day(at) === day(new Date(Date.now() - 86400000))) return `Yesterday, ${time}`
  return `${formatDate(value, { dateStyle: 'long' })}, ${time}`
}

function AnnouncementItem({ announcement, isNew, onViewImage }) {
  return (
    <li className={cx('mx-auto max-w-xl rounded-2xl bg-white p-5 ring-1', isNew ? 'ring-2 ring-gold-400' : 'ring-slate-200/80')}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{whenLabel(announcement.publish_at)}</p>
        {isNew && <span className="rounded-full bg-gold-400 px-2.5 py-0.5 text-xs font-semibold text-brand-950">New</span>}
      </div>
      {announcement.body && <p className="mt-2 whitespace-pre-line break-words text-base leading-relaxed text-slate-900">{announcement.body}</p>}
      {announcement.attachment_name && (
        <FileAttachment name={announcement.attachment_name} contentType={announcement.attachment_content_type}
          sizeBytes={announcement.attachment_size_bytes} onViewImage={onViewImage}
          loadFile={async () => (await call('app_get_announcement_attachment', { p_announcement_id: announcement.announcement_id }))?.[0]} />
      )}
    </li>
  )
}

// Kept under its old name: shows any attached file (see FileViewer).
export function ImageViewer({ image, onClose }) {
  return <FileViewer file={image} onClose={onClose} />
}

// Every announcement, on a full page.
function AnnouncementsPage({ announcements, seenAt, onClose, onViewImage }) {
  useEffect(() => {
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = overflow }
  }, [])
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-100" role="dialog" aria-modal="true" aria-label="Announcements">
      <div className="bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-4 pb-5 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <button type="button" onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10" aria-label="Back"><ArrowLeft className="size-5" /></button>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold leading-tight">Announcements</h1>
            <p className="text-sm text-brand-100">From TAFI head office</p>
          </div>
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gold-400 text-brand-950"><Megaphone className="size-5" aria-hidden="true" /></span>
        </div>
      </div>
      <ul className="flex-1 space-y-3 overflow-y-auto px-4 pt-4 pb-[var(--bottom-clear)]">
        {announcements.map((announcement) => (
          <AnnouncementItem key={announcement.announcement_id} announcement={announcement}
            isNew={isNewSince(seenAt)(announcement)} onViewImage={onViewImage} />
        ))}
      </ul>
    </div>
  )
}

// The latest announcement on a phone app's Home screen; tapping it opens the full page. Shows
// nothing until there is one.
export default function AnnouncementsPanel() {
  const announcements = useLoad(() => call('app_list_announcements', { p_limit: 30 }), [], { live: [LIVE.announcements] })
  // What counted as "seen" when this screen opened; opening it marks everything as seen.
  const [seenAt] = useState(() => window.localStorage.getItem(SEEN_KEY))
  useEffect(() => {
    window.localStorage.setItem(SEEN_KEY, new Date().toISOString())
  }, [])
  const [open, setOpen] = useState(false)
  const [image, setImage] = useState(null)

  const closeImage = () => {
    if (image) URL.revokeObjectURL(image.url)
    setImage(null)
  }

  // The phone's Back button closes the open file, then the page, instead of leaving the app: opening
  // the page adds a step to the browser history, and going back removes it.
  const back = useRef(null)
  useEffect(() => {
    back.current = () => {
      if (image) {
        closeImage()
        window.history.pushState(window.history.state, '')
      } else setOpen(false)
    }
  })
  useEffect(() => {
    if (!open) return undefined
    const onBack = () => back.current()
    window.addEventListener('popstate', onBack)
    return () => window.removeEventListener('popstate', onBack)
  }, [open])
  const openPage = () => {
    window.history.pushState(window.history.state, '')
    setOpen(true)
  }

  const list = announcements.data ?? []
  if (announcements.loading || announcements.error || list.length === 0) return null
  const newCount = list.filter(isNewSince(seenAt)).length
  const [latest] = list

  return (
    <>
      <button type="button" onClick={openPage}
        className={cx('block w-full rounded-2xl bg-white p-4 text-left ring-1 transition active:scale-[0.99]', newCount > 0 ? 'ring-2 ring-gold-400' : 'ring-slate-200/80')}>
        <span className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold-400 text-brand-950"><Megaphone className="size-5" aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-slate-900">Announcements</span>
            <span className="block text-sm text-slate-500">{whenLabel(latest.publish_at)}</span>
          </span>
          {newCount > 0 && <span className="shrink-0 rounded-full bg-gold-400 px-2.5 py-0.5 text-xs font-semibold text-brand-950">{newCount} new</span>}
          <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden="true" />
        </span>
        {latest.body && <span className="mt-3 line-clamp-3 whitespace-pre-line break-words text-base leading-relaxed text-slate-800">{latest.body}</span>}
        {latest.attachment_name && (
          <span className="mt-2 flex items-center gap-1.5 text-sm text-slate-600">
            <Paperclip className="size-4 shrink-0" aria-hidden="true" /> <span className="truncate">{latest.attachment_name}</span>
          </span>
        )}
        {list.length > 1 && <span className="mt-3 block border-t border-slate-100 pt-3 text-sm font-semibold text-brand-700">Read all {list.length} announcements</span>}
      </button>
      {/* Outside the Home cards: their spacing left a strip of Home showing under the page. */}
      {open && createPortal((
        <>
          <AnnouncementsPage announcements={list} seenAt={seenAt} onClose={() => window.history.back()} onViewImage={setImage} />
          <ImageViewer image={image} onClose={closeImage} />
        </>
      ), document.body)}
    </>
  )
}
