import { useRef, useState } from 'react'
import { FilePlus2, Pencil, UploadCloud, X } from 'lucide-react'
import FormModal from '../FormModal'
import { Alert, Button, cx } from '../ui'
import { loadPhoto } from '../../lib/loadPhoto'
import { HR_FOLDERS, branchTitle, folderCode, folderOf } from './hrFolders'
import { FileKind, fileSize } from './hrFileParts'

const MAX_SIZE = 20 * 1024 * 1024
const TYPES = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
const ACCEPT = Object.keys(TYPES).map((extension) => `.${extension}`).join(',')
const OTHER = '__other'
const extensionOf = (name) => name.split('.').pop()?.toLowerCase() ?? ''
const manilaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())
const titleFrom = (name) => name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)

// Phone photos of a paper are 4 to 10 MB; 2200 px is still easy to read.
async function shrinkPhoto(file) {
  if (!['image/jpeg', 'image/webp'].includes(file.type) || file.size < 1.5 * 1024 * 1024) return file
  const photo = await loadPhoto(file)
  try {
    const scale = Math.min(1, 2200 / Math.max(photo.width, photo.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(photo.width * scale)
    canvas.height = Math.round(photo.height * scale)
    canvas.getContext('2d').drawImage(photo.image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.85) })
    return blob && blob.size < file.size ? blob : file
  } finally {
    photo.release()
  }
}

let nextKey = 0
function checkFiles(fileList) {
  const good = []
  const problems = []
  for (const file of fileList) {
    const type = TYPES[extensionOf(file.name)]
    if (!type) problems.push(`${file.name}: use a PDF, photo, Word or Excel file.`)
    else if (!file.size) problems.push(`${file.name} is empty.`)
    else if (file.size > MAX_SIZE) problems.push(`${file.name} is larger than 20 MB.`)
    else good.push({ key: (nextKey += 1), file, type, title: titleFrom(file.name) })
  }
  return { good, problems }
}

// Adds files (start: the folder being looked at, files: dropped on the page) or corrects one (record).
export default function HrFileForm({ api, cabinets, start = {}, record = null, onClose, onSaved }) {
  const [initial] = useState(() => checkFiles(start.files ?? []))
  const [items, setItems] = useState(initial.good)
  const [branchId, setBranchId] = useState(record?.branch_id ?? start.branchId ?? (cabinets.length === 1 ? cabinets[0].branch_id : ''))
  const [folder, setFolder] = useState(record?.folder ?? start.folder ?? '')
  const knownType = !record || folderOf(record.folder).types.includes(record.document_type)
  const [type, setType] = useState(record ? (knownType ? record.document_type : OTHER) : '')
  const [otherType, setOtherType] = useState(knownType ? '' : record.document_type)
  const [title, setTitle] = useState(record?.title ?? '')
  const [date, setDate] = useState(record?.document_date ?? manilaToday())
  const [notes, setNotes] = useState(record?.notes ?? '')
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(initial.problems.join(' '))
  const picker = useRef(null)
  const types = folder ? folderOf(folder).types : []

  const addFiles = (fileList) => {
    const { good, problems } = checkFiles(fileList)
    setItems((current) => [...current, ...good])
    setError(problems.join(' '))
  }
  const chooseFolder = (value) => {
    setFolder(Number(value))
    if (type !== OTHER) setType('')
  }

  const submit = async (event) => {
    event.preventDefault()
    const details = { folder, type: (type === OTHER ? otherType : type).trim(), date, notes: notes.trim() }
    if (!record && !items.length) { setError('Choose at least one file.'); return }
    setError('')
    let saved = 0
    try {
      if (record) {
        setBusy('Saving…')
        await api.update(record.id, { ...details, title: title.trim() })
      } else {
        for (const item of items) {
          setBusy(items.length > 1 ? `Saving ${saved + 1} of ${items.length}…` : 'Saving…')
          const small = await shrinkPhoto(new File([item.file], item.file.name, { type: item.type }))
          const fileName = small.type === item.type ? item.file.name : item.file.name.replace(/\.[^.]+$/, '.jpg')
          await api.add({ ...details, branchId, title: item.title.trim(), file: small, fileName })
          saved += 1
        }
      }
      onSaved({ branchId, folder, count: saved })
    } catch (err) {
      // Files already saved leave the list, so trying again does not add them twice.
      setItems((current) => current.slice(saved))
      setError(`${saved ? `${saved} saved. ` : ''}${err.message}`)
      if (saved) onSaved({ branchId, folder, count: saved, keepOpen: true })
    } finally {
      setBusy('')
    }
  }

  return (
    <FormModal
      title={record ? 'Edit file details' : 'Add files'}
      subtitle={record ? `${record.reference} · ${record.file_name}` : 'Choose the folder, then add photos, PDFs, Word or Excel files.'}
      icon={record ? Pencil : FilePlus2}
      busy={Boolean(busy)}
      onClose={onClose}
    >
      <form className="fm-keep-layout" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          {cabinets.length > 1 && !record && (
            <label className="sm:col-span-2">
              <span>Branch</span>
              <select required value={branchId} onChange={(event) => setBranchId(event.target.value)}>
                <option value="" disabled>Choose a branch</option>
                {cabinets.map((cabinet) => <option key={cabinet.branch_id} value={cabinet.branch_id}>{branchTitle(cabinet)}</option>)}
              </select>
            </label>
          )}
          <label className="sm:col-span-2">
            <span>Folder</span>
            <select required value={folder} onChange={(event) => chooseFolder(event.target.value)}>
              <option value="" disabled>Choose a folder</option>
              {HR_FOLDERS.map((item) => <option key={item.number} value={item.number}>{folderCode(item.number)} {item.name}</option>)}
            </select>
          </label>
          <label className={cx(type === OTHER && 'sm:col-start-1')}>
            <span>Kind of document</span>
            <select required value={type} disabled={!folder} onChange={(event) => setType(event.target.value)}>
              <option value="" disabled>{folder ? 'Choose a kind' : 'Choose a folder first'}</option>
              {types.map((name) => <option key={name}>{name}</option>)}
              <option value={OTHER}>Other…</option>
            </select>
          </label>
          <label>
            <span>Date of the document</span>
            <input type="date" required value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          {type === OTHER && (
            <label className="sm:col-span-2">
              <span>What kind of document is it?</span>
              <input required maxLength={80} value={otherType} onChange={(event) => setOtherType(event.target.value)} />
            </label>
          )}

          {record ? (
            <label className="sm:col-span-2">
              <span>Title</span>
              <input required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
            </label>
          ) : (
            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={() => picker.current?.click()}
                onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => { event.preventDefault(); event.stopPropagation(); setDragging(false); addFiles(event.dataTransfer.files) }}
                className={cx('flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center transition',
                  dragging ? 'border-brand-500 bg-brand-50' : 'border-slate-300 bg-slate-50 hover:border-brand-400 hover:bg-brand-50')}
              >
                <UploadCloud className="size-7 text-brand-600" aria-hidden="true" />
                <span className="text-sm font-semibold text-slate-900">Choose files or drop them here</span>
                <span className="text-xs text-slate-600">PDF, photo, Word or Excel, up to 20 MB each</span>
              </button>
              <input ref={picker} type="file" hidden multiple accept={ACCEPT} aria-label="Files to add"
                onChange={(event) => { addFiles(event.target.files); event.target.value = '' }} />
              {items.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {items.map((item) => (
                    <li key={item.key} className="flex items-end gap-3">
                      <span className="pb-1"><FileKind type={item.type} /></span>
                      <label className="min-w-0 flex-1">
                        <span>Title <small className="font-normal">({fileSize(item.file.size)})</small></span>
                        <input required maxLength={200} value={item.title}
                          onChange={(event) => setItems((current) => current.map((other) => (other.key === item.key ? { ...other, title: event.target.value } : other)))} />
                      </label>
                      <button type="button" aria-label={`Remove ${item.file.name}`} title="Remove"
                        onClick={() => setItems((current) => current.filter((other) => other.key !== item.key))}
                        className="mb-0.5 grid size-10 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900">
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <label className="sm:col-span-2">
            <span>Notes (optional)</span>
            <textarea rows={2} maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)}
              placeholder="Names or details that will help you find it later" />
          </label>
        </div>

        {error && <div className="mt-4"><Alert>{error}</Alert></div>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button tone="subtle" onClick={onClose} disabled={Boolean(busy)}>Cancel</Button>
          <Button type="submit" tone="brand" loading={Boolean(busy)}>
            {busy || (record ? 'Save changes' : items.length > 1 ? `Save ${items.length} files` : 'Save file')}
          </Button>
        </div>
      </form>
    </FormModal>
  )
}
