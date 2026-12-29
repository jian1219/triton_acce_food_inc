import { Fragment, useCallback, useEffect, useState } from 'react'
import { Download, FolderOpen, Loader2, Pencil, SearchX, Trash2 } from 'lucide-react'
import FileViewer from '../FileViewer'
import { Alert, Button, EmptyState, cx } from '../ui'
import { useConfirm } from '../../lib/ConfirmationContext'
import { saveBlob } from '../../lib/nativeApp'
import { FileKind, countFiles, fileSize, monthName, shortDate } from './hrFileParts'
import { folderCode, folderOf } from './hrFolders'

const PAGE = 50

function IconButton({ icon: Icon, label, busy, danger, onClick }) {
  return (
    <button type="button" onClick={onClick} disabled={busy} aria-label={label} title={label.split(':')[0]}
      className={cx('grid size-9 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 disabled:opacity-60',
        danger ? 'hover:text-rose-700' : 'hover:text-brand-700')}>
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Icon className="size-4" aria-hidden="true" />}
    </button>
  )
}

/*
  A list of files. query: what to show (see hrFilesApi list). version: changes when the list must load again.
  place: show the branch and folder of each file (search results, last filed).
  byMonth: month headings. top: only the first `top` files, without paging.
*/
export default function HrFileList({ api, query, version, place = false, byMonth = false, top = 0, showBranch, canDelete, emptyText, emptyAction, onEdit, onOpenFolder, onChanged }) {
  const confirm = useConfirm()
  const key = JSON.stringify(query)
  const [limit, setLimit] = useState({ key, count: top || PAGE })
  const count = limit.key === key ? limit.count : top || PAGE
  const [result, setResult] = useState(null) // { key, total, files }
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')
  const [viewing, setViewing] = useState(null)

  useEffect(() => {
    let current = true
    api.list({ ...JSON.parse(key), limit: count })
      .then((data) => { if (current) { setResult({ key, ...data }); setError('') } })
      .catch((err) => { if (current) setError(err.message) })
    return () => { current = false }
  }, [api, key, count, version])

  const closeViewer = useCallback(() => setViewing((file) => {
    if (file) URL.revokeObjectURL(file.url)
    return null
  }), [])

  const withFile = async (record, action, handle) => {
    setBusyId(`${action}:${record.id}`)
    setError('')
    try {
      await handle(await api.open(record))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyId('')
    }
  }
  const view = (record) => withFile(record, 'view', async (blob) => setViewing({
    name: record.file_name, contentType: record.content_type, url: URL.createObjectURL(blob), bytes: new Uint8Array(await blob.arrayBuffer()),
  }))
  const download = (record) => withFile(record, 'download', (blob) => saveBlob(blob, `${record.reference} ${record.file_name}`))
  const remove = async (record) => {
    if (!await confirm({
      title: 'Delete this file?', message: `"${record.title}" (${record.reference}) leaves the folder for everyone.`, confirmLabel: 'Delete file',
    })) return
    setBusyId(`delete:${record.id}`)
    try {
      await api.remove(record.id)
      onChanged(`"${record.title}" was deleted.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyId('')
    }
  }

  if (!result || result.key !== key) {
    return error ? <div className="p-4"><Alert>{error}</Alert></div> : (
      <div className="space-y-3 p-4" role="status" aria-label="Loading files">
        {[0, 1, 2].map((n) => <div key={n} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}
      </div>
    )
  }

  return (
    <div>
      {error && <div className="p-4"><Alert>{error}</Alert></div>}
      {!result.files.length ? (
        <div className="pb-8">
          <EmptyState icon={query.search || query.type || query.month ? SearchX : FolderOpen} title={emptyText[0]}>{emptyText[1]}</EmptyState>
          {emptyAction && <div className="-mt-8 text-center">{emptyAction}</div>}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {result.files.map((record, index) => {
            const month = record.document_date.slice(0, 7)
            const newMonth = byMonth && result.files[index - 1]?.document_date.slice(0, 7) !== month
            return (
              <Fragment key={record.id}>
                {newMonth && <li className="bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700">{monthName(month)}</li>}
                <li className="flex items-center gap-1 pr-2 transition hover:bg-brand-50/50">
                  <button type="button" onClick={() => view(record)} disabled={busyId === `view:${record.id}`}
                    className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600"
                    aria-label={`View ${record.title}`}>
                    <FileKind type={record.content_type} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{record.title}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-slate-600">
                        {record.document_type} · {shortDate(record.document_date)}
                        {place && ` · ${showBranch ? `${record.branch_name.replace('Tuna Republik ', '')}, ` : ''}${folderCode(record.folder)} ${folderOf(record.folder).short}`}
                      </span>
                      {record.notes && <span className="mt-0.5 block truncate text-xs text-slate-500">{record.notes}</span>}
                    </span>
                    <span className="hidden w-32 shrink-0 text-xs tabular-nums text-slate-600 md:block">{record.reference}</span>
                    <span className="hidden w-44 shrink-0 whitespace-nowrap text-xs leading-relaxed text-slate-600 xl:block">
                      <span className="block truncate text-slate-800">{record.uploaded_by_name}</span>
                      Added {shortDate(record.created_at)} · {fileSize(record.file_size)}
                    </span>
                    {busyId === `view:${record.id}` && <Loader2 className="size-4 shrink-0 animate-spin text-brand-600" aria-label="Opening" />}
                  </button>
                  <span className="flex shrink-0">
                    {place && onOpenFolder && <span className="hidden sm:block"><IconButton icon={FolderOpen} label={`Open folder: ${record.title}`} onClick={() => onOpenFolder(record)} /></span>}
                    <IconButton icon={Download} label={`Download: ${record.title}`} busy={busyId === `download:${record.id}`} onClick={() => download(record)} />
                    {record.can_edit && <IconButton icon={Pencil} label={`Edit details: ${record.title}`} onClick={() => onEdit(record)} />}
                    {canDelete && !top && <IconButton icon={Trash2} danger label={`Delete: ${record.title}`} busy={busyId === `delete:${record.id}`} onClick={() => remove(record)} />}
                  </span>
                </li>
              </Fragment>
            )
          })}
        </ul>
      )}
      {!top && result.files.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
          <p className="text-xs text-slate-600">Showing {result.files.length} of {countFiles(result.total)}</p>
          {result.files.length < result.total && <Button tone="subtle" onClick={() => setLimit({ key, count: count + PAGE })}>Show more</Button>}
        </div>
      )}
      <FileViewer file={viewing} onClose={closeViewer} />
    </div>
  )
}
