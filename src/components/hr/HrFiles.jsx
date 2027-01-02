import { useCallback, useEffect, useState } from 'react'
import { ArrowUpRight, ChevronRight, FilePlus2, Search, X } from 'lucide-react'
import { Alert, Button, Card, cx } from '../ui'
import { LIVE, useLiveRefresh } from '../../lib/liveUpdates'
import useHiddenPages from '../../lib/useHiddenPages'
import HrFileForm from './HrFileForm'
import HrFileList from './HrFileList'
import PeriodPicker from './PeriodPicker'
import { countFiles, shortDate } from './hrFileParts'
import { hrApi as api } from './hrFilesApi'
import { HR_FOLDERS, folderCode, folderOf } from './hrFolders'
import { useViewOnly } from '../../lib/viewOnly'

/*
  HR Files: every branch's filing cabinet (BR-001, BR-002, ...) with the same 12 folders.
  TAFI Admin starts at all cabinets, a Branch Admin at their own. role: tafi_admin, super_admin or
  branch_admin. pages: [{ name, label, icon }] of the workspace, for the links to live records.
*/

const PLACE_KEY = 'triton-hr-place'
const readPlace = () => {
  try {
    return JSON.parse(window.sessionStorage.getItem(PLACE_KEY)) ?? {}
  } catch {
    return {}
  }
}
const fieldClass = 'h-11 rounded-xl border-0 bg-white px-3 text-sm text-slate-900 ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-500'
const totalOf = (cabinet, field = 'total') => cabinet.folders.reduce((sum, item) => sum + item[field], 0)

const isNew = (item) => item.last_filed_at && Date.now() - new Date(item.last_filed_at).getTime() < 2 * 86400000
const NewMark = () => <span className="shrink-0 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800">New</span>

// The number tab sticking out of a paper folder.
function NumberTab({ number, muted }) {
  return (
    <span className={cx('grid h-7 w-9 shrink-0 place-items-center rounded-t-md rounded-br-md text-xs font-bold tabular-nums',
      muted ? 'bg-slate-100 text-slate-600' : 'bg-gold-200 text-gold-900')}>
      {folderCode(number)}
    </span>
  )
}

// Standing folders in slightly lighter teal, behind the top of the page.
function FolderPattern() {
  return (
    <svg className="pointer-events-none absolute -bottom-px right-0 hidden h-full sm:block" viewBox="0 0 420 220" aria-hidden="true">
      {['#0c5253', '#0d5859', '#0e5e5f'].map((fill, n) => (
        <path key={fill} fill={fill} transform={`translate(${n * 62} ${n * 34})`} d="M8 230V28a12 12 0 0 1 12-12h70a12 12 0 0 1 10 5l10 14a12 12 0 0 0 10 5h400v178" />
      ))}
    </svg>
  )
}

// The page's top: where you are, the numbers and the search (children).
function Top({ code, title, note, cabinets, children }) {
  const folders = cabinets.flatMap((cabinet) => cabinet.folders)
  const sum = (field) => folders.reduce((total, item) => total + item[field], 0)
  const figures = [[sum('total'), 'files'], [sum('this_month'), 'added this month'], [folders.filter((item) => !item.total).length, 'empty folders']]
  return (
    <section className="relative overflow-hidden rounded-3xl bg-brand-800 text-white shadow-lg shadow-brand-950/20">
      {title && <FolderPattern />}
      <div className="relative p-4 sm:p-6">
        {title && (
          <div className="mb-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
            <div className="min-w-0">
              {code && <p className="mb-2 inline-block rounded-md bg-gold-50 px-2.5 py-1 text-sm font-bold tabular-nums text-brand-900 ring-2 ring-gold-400">{code}</p>}
              <h2 className="text-2xl font-semibold leading-tight tracking-tight text-white sm:text-3xl">{title}</h2>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-brand-100">{note}</p>
            </div>
            <dl className="flex gap-7">
              {figures.map(([value, label]) => (
                <div key={label} className="flex flex-col-reverse justify-end">
                  <dt className="mt-1 text-xs text-brand-100">{label}</dt>
                  <dd className="text-2xl font-semibold leading-none tabular-nums text-gold-200">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {children}
      </div>
    </section>
  )
}

// One branch on the TAFI Admin start screen: a cabinet with its name plate and its 12 folders.
function Cabinet({ cabinet, onOpen }) {
  return (
    <Card className="overflow-hidden rounded-3xl shadow-md shadow-brand-950/5">
      <button type="button" onClick={() => onOpen(cabinet.branch_id)}
        className="group flex w-full items-center gap-4 border-b-4 border-gold-300 bg-gold-50 px-5 py-4 text-left transition hover:bg-gold-100 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-brand-600">
        <span className="shrink-0 rounded-lg bg-brand-800 px-3 py-2.5 text-sm font-bold tabular-nums text-gold-200">{cabinet.code}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-semibold leading-snug text-slate-900">{cabinet.branch_name}</span>
          <span className="block text-sm text-gold-800">{countFiles(totalOf(cabinet))}, {totalOf(cabinet, 'this_month')} added this month</span>
        </span>
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-brand-700 ring-1 ring-gold-200 transition group-hover:bg-brand-700 group-hover:text-white">
          <ChevronRight className="size-5" aria-hidden="true" />
        </span>
      </button>
      <ul className="p-2">
        {cabinet.folders.map((item) => {
          const { name, icon: Icon } = folderOf(item.folder)
          return (
            <li key={item.folder}>
              <button type="button" onClick={() => onOpen(cabinet.branch_id, item.folder)}
                className="group flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-1.5 text-left transition hover:bg-gold-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600">
                <NumberTab number={item.folder} muted={!item.total} />
                <Icon className={cx('hidden size-[18px] shrink-0 sm:block', item.total ? 'text-brand-600' : 'text-slate-400')} aria-hidden="true" />
                <span className="min-w-0 flex-1 text-sm font-medium leading-snug text-slate-800 group-hover:text-brand-800">{name}</span>
                {isNew(item) && <NewMark />}
                <span className={cx('w-8 shrink-0 text-right text-sm tabular-nums', item.total ? 'font-semibold text-slate-900' : 'text-slate-500')} aria-label={countFiles(item.total)}>{item.total}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

// One paper folder: the back with its number tab, the papers inside (only when it has files), and the
// front. The papers rise a little under the mouse.
function PaperFolder({ item, onClick }) {
  const { name, types, icon: Icon } = folderOf(item.folder)
  const full = item.total > 0
  const paper = 'absolute top-10 h-12 rounded-t-lg bg-white shadow ring-1 ring-slate-200 transition-transform duration-300 ease-out motion-reduce:transition-none'
  return (
    <button type="button" onClick={onClick} className="group relative flex h-full w-full flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-600">
      <span className={cx('flex h-9 w-28 items-center justify-between rounded-t-2xl px-4 text-base font-bold tabular-nums', full ? 'bg-gold-300 text-gold-900' : 'bg-slate-200 text-slate-600')}>
        {folderCode(item.folder)}
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <span className={cx('absolute inset-x-0 bottom-0 top-9 rounded-2xl rounded-tl-none', full ? 'bg-gold-300' : 'bg-slate-200')} aria-hidden="true" />
      {item.total > 1 && <span className={cx(paper, 'left-6 right-3 rotate-1 group-hover:-translate-y-2.5 group-hover:rotate-2')} aria-hidden="true" />}
      {full && <span className={cx(paper, 'left-4 right-6 group-hover:-translate-y-1.5')} aria-hidden="true" />}
      <span className={cx('relative mt-4 flex w-full flex-1 flex-col rounded-2xl p-4 ring-1 ring-inset transition-shadow group-hover:shadow-lg group-hover:shadow-gold-900/15',
        full ? 'bg-gold-50 ring-gold-200' : 'bg-slate-50 ring-slate-200')}>
        <span className="flex items-start gap-2">
          <span className="min-w-0 flex-1 text-[15px] font-semibold leading-snug text-slate-900">{name}</span>
          {isNew(item) && <NewMark />}
        </span>
        <span className="mt-1.5 block flex-1 text-xs leading-relaxed text-slate-600">{types.join(', ')}</span>
        <span className={cx('mt-4 flex items-baseline justify-between gap-2 border-t pt-3 text-xs text-slate-600', full ? 'border-gold-200' : 'border-slate-200')}>
          <span className="text-sm font-semibold text-slate-900">{full ? countFiles(item.total) : 'Empty'}</span>
          {item.last_filed_at && <span>Last added {shortDate(item.last_filed_at)}</span>}
        </span>
      </span>
    </button>
  )
}

function FolderGrid({ cabinet, onOpen }) {
  return (
    <ul className="grid gap-x-5 gap-y-7 pt-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {cabinet.folders.map((item) => <li key={item.folder}><PaperFolder item={item} onClick={() => onOpen(cabinet.branch_id, item.folder)} /></li>)}
    </ul>
  )
}

function FolderRail({ cabinet, active, onOpen }) {
  return (
    <>
      <label className="block lg:hidden">
        <span className="sr-only">Folder</span>
        <select value={active} onChange={(event) => onOpen(cabinet.branch_id, Number(event.target.value))} className={cx(fieldClass, 'w-full')}>
          {cabinet.folders.map((item) => <option key={item.folder} value={item.folder}>{folderCode(item.folder)} {folderOf(item.folder).name} ({item.total})</option>)}
        </select>
      </label>
      <nav aria-label="Folders" className="hidden lg:block">
        <Card className="p-2">
          {cabinet.folders.map((item) => {
            const open = item.folder === active
            return (
              <button key={item.folder} type="button" onClick={() => onOpen(cabinet.branch_id, item.folder)} aria-current={open ? 'page' : undefined} title={folderOf(item.folder).name}
                className={cx('flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm transition', open ? 'bg-brand-700 font-semibold text-white' : 'text-slate-700 hover:bg-gold-50')}>
                <NumberTab number={item.folder} muted={!item.total && !open} />
                <span className="min-w-0 flex-1 truncate">{folderOf(item.folder).short}</span>
                <span className={cx('text-xs tabular-nums', open ? 'text-brand-100' : 'text-slate-600')}>{item.total}</span>
              </button>
            )
          })}
        </Card>
      </nav>
    </>
  )
}

export default function HrFiles({ role, pages = [], onNavigate }) {
  const viewOnly = useViewOnly()
  const isBranch = role === 'branch_admin'
  const hiddenPages = useHiddenPages()
  const [cabinets, setCabinets] = useState(null)
  const [version, setVersion] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [place, setPlace] = useState(readPlace) // { branchId, folder }
  const [filter, setFilter] = useState({ type: '', month: '' })
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const [searchIn, setSearchIn] = useState({ branchId: '', folder: '', month: '' })
  const [form, setForm] = useState(null) // { start } or { record }
  const [dragging, setDragging] = useState(false)

  const reload = useCallback(() => setVersion((n) => n + 1), [])
  useLiveRefresh([LIVE.hrFiles], reload)

  useEffect(() => {
    let current = true
    api.overview()
      .then((data) => { if (current) { setCabinets(data ?? []); setError('') } })
      .catch((err) => { if (current) setError(err.message) })
    return () => { current = false }
  }, [version])

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(text.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [text])

  useEffect(() => {
    if (!notice) return undefined
    const timer = window.setTimeout(() => setNotice(''), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const open = (branchId = null, folder = null) => {
    const next = { branchId, folder }
    setPlace(next)
    setFilter({ type: '', month: '' })
    setText('')
    setSearch('')
    setSearchIn({ branchId: '', folder: '', month: '' })
    try { window.sessionStorage.setItem(PLACE_KEY, JSON.stringify(next)) } catch { /* the place is only kept for a refresh */ }
    window.scrollTo({ top: 0 })
  }
  const changed = (message) => { setNotice(message); reload() }

  if (!cabinets) {
    return error
      ? <div className="space-y-3"><Alert>The files could not be opened: {error}</Alert><Button tone="brand" onClick={reload}>Try again</Button></div>
      : <p className="text-sm text-slate-600" role="status">Opening the cabinets…</p>
  }
  if (!cabinets.length) return <Alert tone="amber">There is no branch cabinet for this account yet. Ask the Super Admin to check your branch.</Alert>

  const cabinet = isBranch ? cabinets[0] : cabinets.find((item) => item.branch_id === place.branchId)
  const folder = cabinet && place.folder ? folderOf(place.folder) : null
  const searching = search !== ''
  const canDelete = !isBranch && !viewOnly
  const shared = { api, version, canDelete, onEdit: (record) => setForm({ record }), onChanged: changed, onOpenFolder: (record) => open(record.branch_id, record.folder) }
  const matchingFolders = searching ? HR_FOLDERS.filter((item) => search.toLowerCase().split(/\s+/).every((word) => `${folderCode(item.number)} ${item.name} ${item.types.join(' ')}`.toLowerCase().includes(word))) : []
  const livePages = folder?.live
    ? folder.live[isBranch ? 'branch' : 'tafi'].filter((name) => !hiddenPages.includes(name)).map((name) => pages.find((page) => page.name === name)).filter(Boolean)
    : []
  const startForm = (files) => setForm({ start: { branchId: cabinet?.branch_id, folder: folder?.number, files } })

  return (
    <div className="space-y-5">
      <Top cabinets={cabinet ? [cabinet] : cabinets} {...(folder || searching ? {} : cabinet
        ? { code: cabinet.code, title: cabinet.branch_name, note: 'Open a folder, or search every file at once.' }
        : { title: 'All branch files in one place', note: 'Open any folder, or search every branch at once.' })}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 flex-1 basis-64">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-brand-600" aria-hidden="true" />
            <input value={text} onChange={(event) => setText(event.target.value)} aria-label="Search all files"
              placeholder="Search a title, name or file number"
              className="h-12 w-full rounded-2xl border-0 bg-white pl-12 pr-12 text-base text-slate-900 shadow-sm placeholder:text-slate-500 focus:outline-none focus:ring-4 focus:ring-gold-400" />
            {text && (
              <button type="button" onClick={() => { setText(''); setSearch('') }} aria-label="Clear the search" className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-slate-500 hover:bg-slate-100">
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <Button data-write tone="primary" icon={FilePlus2} className="h-12 grow rounded-2xl px-5 sm:grow-0" onClick={() => startForm()}>Add files</Button>
        </div>
      </Top>

      <div aria-live="polite">{notice && <Alert tone="green">{notice}</Alert>}</div>
      {error && <Alert>{error}</Alert>}

      {searching ? (
        <section aria-label="Search results" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-lg font-semibold text-slate-900">Results for “{search}”</h2>
            {!isBranch && (
              <label>
                <span className="sr-only">Branch</span>
                <select value={searchIn.branchId} onChange={(event) => setSearchIn({ ...searchIn, branchId: event.target.value })} className={fieldClass}>
                  <option value="">All branches</option>
                  {cabinets.map((item) => <option key={item.branch_id} value={item.branch_id}>{item.code} {item.branch_name}</option>)}
                </select>
              </label>
            )}
            <label>
              <span className="sr-only">Folder</span>
              <select value={searchIn.folder} onChange={(event) => setSearchIn({ ...searchIn, folder: event.target.value })} className={fieldClass}>
                <option value="">All folders</option>
                {HR_FOLDERS.map((item) => <option key={item.number} value={item.number}>{folderCode(item.number)} {item.short}</option>)}
              </select>
            </label>
            <PeriodPicker value={searchIn.month} onChange={(month) => setSearchIn({ ...searchIn, month })} />
          </div>
          {matchingFolders.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {matchingFolders.slice(0, 4).flatMap((item) => cabinets.map((c) => (
                <button key={`${c.code}-${item.number}`} type="button" onClick={() => open(c.branch_id, item.number)}
                  className="flex items-center gap-2 rounded-xl bg-white py-1.5 pl-2 pr-3 text-sm font-medium text-slate-800 ring-1 ring-slate-200 hover:bg-gold-50">
                  <NumberTab number={item.number} /> {item.short}{!isBranch && <span className="text-slate-600">{c.code}</span>}
                </button>
              )))}
            </div>
          )}
          <Card className="overflow-hidden">
            <HrFileList {...shared} place showBranch={!isBranch} byMonth
              query={{ search, branchId: searchIn.branchId || (isBranch ? cabinet.branch_id : null), folder: Number(searchIn.folder) || null, month: searchIn.month || null }}
              emptyText={['No file matches', 'Try fewer words, a file number like 03-0007, or the name of the person who added it.']} />
          </Card>
        </section>
      ) : (
        <>
          {(folder || (cabinet && !isBranch)) && (
            <nav aria-label="Where you are" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
              {!isBranch && <button type="button" onClick={() => open()} className="rounded font-medium text-brand-700 hover:underline">All branches</button>}
              {!isBranch && <ChevronRight className="size-4 text-slate-400" aria-hidden="true" />}
              {folder ? (
                <>
                  <button type="button" onClick={() => open(cabinet.branch_id)} className="rounded font-medium text-brand-700 hover:underline">{isBranch ? 'All folders' : `${cabinet.code} ${cabinet.branch_name}`}</button>
                  <ChevronRight className="size-4 text-slate-400" aria-hidden="true" />
                  <span>{folderCode(folder.number)} {folder.short}</span>
                </>
              ) : <span>{cabinet.code} {cabinet.branch_name}</span>}
            </nav>
          )}

          {!cabinet && (
            <>
              <div className="grid items-start gap-5 lg:grid-cols-2 2xl:grid-cols-3">
                {cabinets.map((item) => <Cabinet key={item.branch_id} cabinet={item} onOpen={open} />)}
              </div>
              <section aria-labelledby="hr-recent">
                <h2 id="hr-recent" className="mb-3 text-lg font-semibold text-slate-900">Newest files</h2>
                <Card className="overflow-hidden">
                  <HrFileList {...shared} place showBranch top={6} query={{ recent: true }} emptyText={['No files yet', 'New files from any branch appear here.']} />
                </Card>
              </section>
            </>
          )}

          {cabinet && !folder && (
            <>
              <FolderGrid cabinet={cabinet} onOpen={open} />
            </>
          )}

          {folder && (
            <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
              <FolderRail cabinet={cabinet} active={folder.number} onOpen={open} />
              <section aria-labelledby="hr-folder" className={cx('min-w-0 rounded-2xl transition', dragging && 'ring-4 ring-brand-300 ring-offset-4')}
                onDragOver={(event) => { if (!viewOnly && event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true) } }}
                onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
                onDrop={(event) => { event.preventDefault(); setDragging(false); if (!viewOnly && event.dataTransfer.files.length) startForm([...event.dataTransfer.files]) }}>
                <span className="flex h-9 w-28 items-center justify-between rounded-t-2xl bg-gold-300 px-4 text-base font-bold tabular-nums text-gold-900" aria-hidden="true">
                  {folderCode(folder.number)}<folder.icon className="size-[18px]" />
                </span>
                <Card className="overflow-hidden rounded-tl-none shadow-md shadow-brand-950/5">
                  <header className="border-t-4 border-gold-300 bg-gold-50 px-4 pb-4 pt-4 sm:px-5">
                    <h2 id="hr-folder" className="text-xl font-semibold leading-snug text-slate-900"><span className="sr-only">{folderCode(folder.number)} </span>{folder.name}</h2>
                    <p className="mt-1 text-sm text-slate-600">{cabinet.code} {cabinet.branch_name}<span data-write className="hidden lg:inline">. Drop files here to add them to this folder.</span></p>
                    {livePages.length > 0 && (
                      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                        Already recorded in the system:
                        {livePages.map((page) => (
                          <button key={page.name} type="button" onClick={() => onNavigate(page.name)} className="inline-flex items-center gap-1 rounded font-medium text-brand-700 hover:underline">
                            {page.label}<ArrowUpRight className="size-3.5" aria-hidden="true" />
                          </button>
                        ))}
                      </p>
                    )}
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <div role="group" aria-label="Kind of document" className="flex min-w-0 flex-1 flex-wrap gap-2">
                        {['', ...folder.types].map((type) => (
                          <button key={type} type="button" aria-pressed={filter.type === type} onClick={() => setFilter({ ...filter, type })}
                            className={cx('rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition', filter.type === type ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300 hover:bg-gold-50')}>
                            {type || 'All'}
                          </button>
                        ))}
                      </div>
                      <PeriodPicker value={filter.month} onChange={(month) => setFilter({ ...filter, month })} />
                    </div>
                  </header>
                  <div className="border-t border-slate-200">
                    <HrFileList {...shared} byMonth
                      query={{ branchId: cabinet.branch_id, folder: folder.number, type: filter.type || null, month: filter.month || null }}
                      emptyText={filter.type || filter.month ? ['No file matches', 'Choose All or Any month to see the whole folder.'] : ['This folder is empty', `Put here: ${folder.types.join(', ').toLowerCase().replace('dtr', 'DTR')}.`]}
                      emptyAction={!filter.type && !filter.month && <Button data-write tone="brand" icon={FilePlus2} onClick={() => startForm()}>Add files</Button>} />
                  </div>
                </Card>
              </section>
            </div>
          )}
        </>
      )}

      {form && (
        <HrFileForm {...form} api={api} cabinets={cabinets} onClose={() => setForm(null)}
          onSaved={({ branchId, folder: savedFolder, count, keepOpen }) => {
            const where = `${folderCode(savedFolder)} ${folderOf(savedFolder).name}`
            changed(form.record ? 'The details were saved.' : `${countFiles(count)} added to ${where}.`)
            if (keepOpen) return
            setForm(null)
            if (!form.record) open(branchId, savedFolder)
          }} />
      )}
    </div>
  )
}
