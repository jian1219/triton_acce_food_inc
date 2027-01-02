import { useCallback, useEffect, useMemo, useState } from 'react'
import { Building2, Calculator, ChevronDown, Eye, EyeOff, PanelLeft, Store, UserRound } from 'lucide-react'
import { Alert, Badge, Button, Card, cx } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'
import { WORKSPACE_SECTIONS } from '../../lib/workspaceSections'

// Super Admin > Workspace pages: hide sidebar pages from the TAFI Admin, Accountant, Branch Admin and
// Owner workspaces (for example pages that wait for hardware), and show them again later. Hiding only
// takes the page out of the sidebar and page search; no data is touched. Migration 20261223100000.
// A page can also stay while some of its tabs and boxes are hidden (lib/workspaceSections.js).

// Each workspace's sidebar, read from its dashboard so this list always matches what they see.
const WORKSPACES = [
  { id: 'tafi_admin', label: 'TAFI Admin', overview: 'overview', icon: Building2, load: () => import('../TAFI_Admin/TAFI_Dashboard') },
  { id: 'accountant', label: 'Accountant', overview: 'overview', icon: Calculator, load: () => import('../Accountant/Accountant_Dashboard') },
  { id: 'branch_admin', label: 'Branch Admin', overview: 'Overview', icon: Store, load: () => import('../Branch_admin/Branch_admin_dashboard') },
  {
    id: 'owner',
    label: 'Owner',
    overview: 'overview',
    icon: UserRound,
    load: () => import('../TAFI_Admin/tafiNavigation'),
    notes: { 'requests-forms': 'The Owner accepts or denies leave requests here. If you hide it, leave requests stop at that step.' },
  },
]

function ShowBox({ checked, disabled, onChange, label }) {
  return (
    <label className={cx('flex shrink-0 items-center gap-2 text-sm font-medium', disabled ? 'text-slate-400' : 'text-slate-700')}>
      <input type="checkbox" className="size-4 accent-slate-900" checked={checked} disabled={disabled} onChange={onChange} aria-label={label} />
      Show
    </label>
  )
}

// The tabs, or the boxes, of one page. One tab always stays, or the page would open empty.
function SectionBlock({ entry, hiddenNames, busy, onToggle }) {
  const shownCount = entry.items.filter((item) => !hiddenNames.has(item.key)).length
  return (
    <div>
      <p className="px-3 pb-1 pt-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{entry.title}</p>
      <ul>
        {entry.items.map((item) => {
          const hidden = hiddenNames.has(item.key)
          const isLastTab = entry.kind === 'tabs' && !hidden && shownCount === 1
          return (
            <li key={item.key} className="flex items-center gap-3 px-3 py-1.5">
              <span className={cx('min-w-0 flex-1 text-sm', hidden ? 'text-slate-400 line-through' : 'text-slate-800')}>
                {item.label}
                {isLastTab && <span className="block text-xs text-slate-500">One tab must stay.</span>}
              </span>
              {hidden && <Badge tone="slate">Hidden</Badge>}
              <ShowBox
                checked={!hidden}
                disabled={busy || isLastTab}
                onChange={() => onToggle([item.key], !hidden)}
                label={`Show ${item.label} (${entry.title})`}
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function PageRow({ item, blocks = [], hiddenNames, busy, onToggle, note, fixed = false }) {
  const [open, setOpen] = useState(false)
  const hidden = hiddenNames.has(item.name)
  // Boxes of a hidden tab are not listed: they are gone with it.
  const listed = blocks.filter((entry) => !entry.under || !hiddenNames.has(entry.under))
  const hiddenInside = listed.flatMap((entry) => entry.items).filter((entry) => hiddenNames.has(entry.key)).length
  return (
    <li className="px-4 py-2.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <span className={cx('block text-sm', hidden ? 'text-slate-400 line-through' : 'text-slate-800')}>{item.label}</span>
          {note && <span className="block text-xs text-slate-500">{note}</span>}
          {blocks.length > 0 && !hidden && (
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-label={`Tabs and parts of ${item.label}`}
              className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:underline"
            >
              Tabs and parts
              {hiddenInside > 0 && <span className="text-slate-500">· {hiddenInside} hidden</span>}
              <ChevronDown className={cx('size-3.5 transition', open && 'rotate-180')} aria-hidden="true" />
            </button>
          )}
        </div>
        {hidden ? <Badge tone="slate">Hidden</Badge> : <Badge tone="green">Shown</Badge>}
        {fixed
          ? <span className="shrink-0 text-sm text-slate-500">Always stays</span>
          : <ShowBox checked={!hidden} disabled={busy} onChange={() => onToggle([item.name], !hidden)} label={`Show ${item.label} in the sidebar`} />}
      </div>
      {open && !hidden && (
        <div className="mt-2 rounded-xl bg-slate-50 pb-2 ring-1 ring-slate-200/70">
          {listed.map((entry) => (
            <SectionBlock key={entry.id} entry={entry} hiddenNames={hiddenNames} busy={busy} onToggle={onToggle} />
          ))}
        </div>
      )}
    </li>
  )
}

export default function WorkspacePages() {
  const [workspace, setWorkspace] = useState(WORKSPACES[0].id)
  const [navigation, setNavigation] = useState({})
  const [hidden, setHidden] = useState(null) // { [workspace]: Set(page names) }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(() => {
    controlApi.workspaceHiddenPages()
      .then((rows) => {
        const map = {}
        ;(rows ?? []).forEach((row) => {
          map[row.workspace] = map[row.workspace] ?? new Set()
          map[row.workspace].add(row.page_name)
        })
        setHidden(map)
      })
      .catch((err) => setError(err.message))
  }, [])
  useEffect(load, [load])

  useEffect(() => {
    const entry = WORKSPACES.find((w) => w.id === workspace)
    if (navigation[workspace]) return
    entry.load()
      .then((module) => setNavigation((current) => ({ ...current, [workspace]: module.navigationGroups ?? [] })))
      .catch(() => setError(`Unable to load the ${entry.label} pages.`))
  }, [workspace, navigation])

  const groups = navigation[workspace]
  const hiddenHere = useMemo(() => hidden?.[workspace] ?? new Set(), [hidden, workspace])
  const { label, overview, notes } = WORKSPACES.find((w) => w.id === workspace)
  const sectionsOf = WORKSPACE_SECTIONS[workspace]
  const pageCount = groups?.reduce((sum, g) => sum + g.items.length, 0) ?? 0

  const toggle = async (names, hide) => {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await controlApi.setWorkspacePagesHidden(workspace, names, hide)
      setHidden((current) => {
        const next = new Set(current?.[workspace] ?? [])
        names.forEach((name) => (hide ? next.add(name) : next.delete(name)))
        return { ...current, [workspace]: next }
      })
      const pages = [{ name: overview, label: 'Overview' }, ...groups.flatMap((g) => g.items)]
      const pageLabel = (name) => pages.find((i) => i.name === name)?.label ?? name
      const section = Object.entries(sectionsOf).flatMap(([page, blocks]) => blocks.flatMap((entry) => entry.items.map((i) => ({ ...i, page }))))
        .filter((i) => i.key === names[0])
      const what = section.length
        ? `${section[0].label} ${hide ? 'hidden in' : 'shown in'} ${section.map((i) => pageLabel(i.page)).join(', ')}`
        : `${names.length === 1 ? pageLabel(names[0]) : `${names.length} pages`} ${hide ? 'hidden from' : 'shown in'} the sidebar`
      setNotice(`${label}: ${what}. It changes the next time they open or reload the workspace.`)
    } catch (err) {
      setError(err.message)
      load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <p className="flex items-center gap-2 font-semibold text-slate-900"><PanelLeft className="size-5 text-amber-500" /> Workspace pages</p>
        <p className="mt-1 text-sm text-slate-500">
          Hide sidebar pages that are not useful yet, for example pages that need hardware you are still waiting for, and turn
          them back on later. To keep a page but hide only a tab or a box in it, open its <strong>Tabs and parts</strong>.
          Nothing is deleted. The Overview always stays.
        </p>
        <div className="mt-4 inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Workspace">
          {WORKSPACES.map(({ id, label: name, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={workspace === id}
              onClick={() => { setWorkspace(id); setNotice('') }}
              className={cx(
                'flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium',
                workspace === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
              )}
            >
              <Icon className="size-4" aria-hidden="true" /> {name}
              {hidden?.[id]?.size > 0 && <span className="rounded-full bg-slate-900 px-1.5 text-[11px] text-white">{hidden[id].size} hidden</span>}
            </button>
          ))}
        </div>
        {error && <div className="mt-3"><Alert>{error}</Alert></div>}
        {notice && <div className="mt-3"><Alert tone="green">{notice}</Alert></div>}
      </Card>

      {!groups || hidden === null ? (
        <Card><p className="p-6 text-sm text-slate-500">Loading…</p></Card>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            {label}: {pageCount - [...hiddenHere].filter((n) => groups.some((g) => g.items.some((i) => i.name === n))).length} of {pageCount} pages shown
          </p>
          <Card>
            <ul>
              <PageRow key={workspace} item={{ name: overview, label: 'Overview' }} blocks={sectionsOf[overview]} hiddenNames={hiddenHere} busy={busy} onToggle={toggle} fixed />
            </ul>
          </Card>
          {groups.map((g) => {
            const names = g.items.map((i) => i.name)
            const hiddenCount = names.filter((n) => hiddenHere.has(n)).length
            const sections = g.sections ?? [{ id: g.id, label: '', items: g.items }]
            return (
              <Card key={g.id}>
                <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
                  <p className="min-w-40 flex-1 font-semibold text-slate-900">
                    {g.label}
                    <span className="ml-2 text-xs font-normal text-slate-500">{names.length - hiddenCount} of {names.length} shown</span>
                  </p>
                  <Button tone="subtle" icon={Eye} disabled={busy || hiddenCount === 0} onClick={() => toggle(names.filter((n) => hiddenHere.has(n)), false)}>
                    Show all
                  </Button>
                  <Button tone="subtle" icon={EyeOff} disabled={busy || hiddenCount === names.length} onClick={() => toggle(names.filter((n) => !hiddenHere.has(n)), true)}>
                    Hide all
                  </Button>
                </div>
                {sections.map((section) => (
                  <div key={section.id}>
                    {section.label && sections.length > 1 && (
                      <p className="bg-slate-50 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{section.label}</p>
                    )}
                    <ul className="divide-y divide-slate-100">
                      {section.items.map((item) => (
                        <PageRow key={`${workspace}:${item.name}`} item={item} blocks={sectionsOf[item.name]} note={notes?.[item.name]} hiddenNames={hiddenHere} busy={busy} onToggle={toggle} />
                      ))}
                    </ul>
                  </div>
                ))}
              </Card>
            )
          })}
        </>
      )}
    </div>
  )
}
