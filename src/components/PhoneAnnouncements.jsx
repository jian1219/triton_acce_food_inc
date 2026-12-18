import { useEffect, useState } from 'react'
import { ChevronRight, Download, FileText, ImageIcon, Megaphone, X } from 'lucide-react'
import { supabase } from '../lib/client'
import { formatDate } from '../lib/workflowApi'
import { LIVE } from '../lib/liveUpdates'
import { Panel, useLoad } from '../Pages/Employee_Account/employeeUi'
import { cx } from './ui'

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

const toBlobUrl = (file) => {
  const bytes = Uint8Array.from(atob(file.file_base64), (char) => char.charCodeAt(0))
  return URL.createObjectURL(new Blob([bytes], { type: file.content_type }))
}

// A tappable file row: images open in the viewer, other files download. loadFile returns
// { file_name, content_type, file_base64 }. Also used by memos (PhoneMenu).
export function FileAttachment({ name, contentType, sizeBytes, loadFile, onViewImage }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const image = isImage(contentType)

  const open = async () => {
    setBusy(true)
    setError('')
    try {
      const file = await loadFile()
      if (!file) throw new Error('The file was not found')
      const url = toBlobUrl(file)
      if (image) {
        onViewImage({ url, name: file.file_name })
      } else {
        const link = document.createElement('a')
        link.href = url
        link.download = file.file_name
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 60000)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const Icon = image ? ImageIcon : FileText
  return (
    <>
      <button type="button" onClick={open} disabled={busy}
        className="mt-2 flex w-full items-center gap-3 rounded-2xl bg-slate-50 p-2.5 text-left ring-1 ring-slate-200/70 active:scale-[0.99] disabled:opacity-60">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-brand-600 ring-1 ring-slate-200"><Icon className="size-4" /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-slate-900">{name}</span>
          <span className="block text-[11px] text-slate-500">{fileSize(sizeBytes)} · {busy ? 'Opening…' : image ? 'Tap to view' : 'Tap to download'}</span>
        </span>
        {image ? <ChevronRight className="size-4 text-slate-300" /> : <Download className="size-4 text-slate-400" />}
      </button>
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

export function ImageViewer({ image, onClose }) {
  if (!image) return null
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-slate-950" role="dialog" aria-modal="true" aria-label={image.name}>
      <div className="flex items-center gap-3 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{image.name}</p>
        <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-white/10" aria-label="Close"><X className="size-5" /></button>
      </div>
      <div className="flex flex-1 items-center justify-center overflow-auto p-3">
        <img src={image.url} alt={image.name} className="max-h-full max-w-full rounded-xl object-contain" />
      </div>
    </div>
  )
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
export default function AnnouncementsPanel() {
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
        action={list.length > PREVIEW_COUNT && (
          <button type="button" onClick={() => setShowAll(true)} className="text-xs font-semibold text-gold-700">See all ({list.length})</button>
        )}
      >
        <ul className="divide-y divide-slate-100">
          {list.slice(0, PREVIEW_COUNT).map((announcement) => (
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
