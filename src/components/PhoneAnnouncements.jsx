import { useEffect, useState } from 'react'
import { Download, Eye, FileText, ImageIcon, Megaphone, X } from 'lucide-react'
import FileViewer, { canView } from './FileViewer'
import { supabase } from '../lib/client'
import { formatDate } from '../lib/workflowApi'
import { LIVE } from '../lib/liveUpdates'
import { Panel, useLoad } from '../Pages/Employee_Account/employeeUi'
import { cx } from './ui'
import { saveUrl } from '../lib/nativeApp'

// TAFI Admin announcements in the phone apps (Branch Admin, Store Manager, Employee).
// New ones also arrive as a phone notification (see migration 20261218260000).

const SEEN_KEY = 'triton-announcements-seen'
const PREVIEW_COUNT = 3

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

function AnnouncementItem({ announcement, isNew, onViewImage }) {
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-2">
        <p className="text-[11px] font-medium text-slate-500">{formatDate(announcement.publish_at, { dateStyle: 'medium', timeStyle: 'short' })}</p>
        {isNew && <span className="rounded-full bg-gold-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gold-700">New</span>}
      </div>
      {announcement.body && <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-slate-800">{announcement.body}</p>}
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

// Full list in a bottom sheet.
function AllAnnouncements({ announcements, seenAt, onClose, onViewImage }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Announcements">
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-xl flex-col rounded-t-3xl bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 pb-3 pt-4">
          <span className="grid size-9 place-items-center rounded-xl bg-brand-700 text-gold-300"><Megaphone className="size-4" /></span>
          <p className="flex-1 text-lg font-semibold text-slate-900">Announcements</p>
          <button type="button" onClick={onClose} className="grid size-9 place-items-center rounded-full bg-slate-100 text-slate-600" aria-label="Close"><X className="size-4" /></button>
        </div>
        <ul className="divide-y divide-slate-100 overflow-y-auto px-5 pt-4 pb-[var(--bottom-clear)]">
          {announcements.map((announcement) => (
            <AnnouncementItem key={announcement.announcement_id} announcement={announcement}
              isNew={isNewSince(seenAt)(announcement)} onViewImage={onViewImage} />
          ))}
        </ul>
      </div>
    </div>
  )
}

// Latest announcements for a phone app's Home screen. Shows nothing until there is one.
// preview: how many show before "See all".
export default function AnnouncementsPanel({ preview = PREVIEW_COUNT }) {
  const announcements = useLoad(() => call('app_list_announcements', { p_limit: 30 }), [], { live: [LIVE.announcements] })
  // What counted as "seen" when this screen opened; opening it marks everything as seen.
  const [seenAt] = useState(() => window.localStorage.getItem(SEEN_KEY))
  useEffect(() => {
    window.localStorage.setItem(SEEN_KEY, new Date().toISOString())
  }, [])
  const [showAll, setShowAll] = useState(false)
  const [image, setImage] = useState(null)

  const list = announcements.data ?? []
  if (announcements.loading || announcements.error || list.length === 0) return null
  const newCount = list.filter(isNewSince(seenAt)).length

  const closeImage = () => {
    if (image) URL.revokeObjectURL(image.url)
    setImage(null)
  }

  return (
    <>
      <Panel
        className={cx(newCount > 0 && 'ring-2 ring-gold-300')}
        title={(
          <span className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-brand-700 text-gold-300"><Megaphone className="size-3.5" /></span>
            Announcements
            {newCount > 0 && <span className="rounded-full bg-gold-400 px-2 py-0.5 text-[10px] font-bold text-brand-950">{newCount} new</span>}
          </span>
        )}
        action={list.length > preview && (
          <button type="button" onClick={() => setShowAll(true)} className="text-xs font-semibold text-gold-700">See all ({list.length})</button>
        )}
      >
        <ul className="divide-y divide-slate-100">
          {list.slice(0, preview).map((announcement) => (
            <AnnouncementItem key={announcement.announcement_id} announcement={announcement}
              isNew={isNewSince(seenAt)(announcement)} onViewImage={setImage} />
          ))}
        </ul>
      </Panel>
      {showAll && <AllAnnouncements announcements={list} seenAt={seenAt} onClose={() => setShowAll(false)} onViewImage={setImage} />}
      <ImageViewer image={image} onClose={closeImage} />
    </>
  )
}
