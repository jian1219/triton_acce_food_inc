import { useCallback, useEffect, useMemo, useState } from 'react'
import { Building2, Calculator, Eye, EyeOff, PanelLeft, Store } from 'lucide-react'
import { Alert, Badge, Button, Card, cx } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin > Workspace pages: hide sidebar pages from the TAFI Admin, Accountant and Branch Admin
// workspaces (for example pages that wait for hardware), and show them again later. Hiding only
// takes the page out of the sidebar and page search; no data is touched. Migration 20261223100000.

// Each workspace's sidebar, read from its dashboard so this list always matches what they see.
const WORKSPACES = [
  { id: 'tafi_admin', label: 'TAFI Admin', icon: Building2, load: () => import('../TAFI_Admin/TAFI_Dashboard') },
  { id: 'accountant', label: 'Accountant', icon: Calculator, load: () => import('../Accountant/Accountant_Dashboard') },
  { id: 'branch_admin', label: 'Branch Admin', icon: Store, load: () => import('../Branch_admin/Branch_admin_dashboard') },
]

function PageRow({ item, hidden, busy, onToggle }) {
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <span className={cx('min-w-0 flex-1 text-sm', hidden ? 'text-slate-400 line-through' : 'text-slate-800')}>{item.label}</span>
      {hidden ? <Badge tone="slate">Hidden</Badge> : <Badge tone="green">Shown</Badge>}
      <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <input
          type="checkbox"
          className="size-4 accent-slate-900"
          checked={!hidden}
          disabled={busy}
          onChange={() => onToggle([item.name], !hidden)}
          aria-label={`Show ${item.label} in the sidebar`}
        />
        Show
      </label>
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
  const label = WORKSPACES.find((w) => w.id === workspace).label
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
      const what = names.length === 1
        ? groups.flatMap((g) => g.items).find((i) => i.name === names[0])?.label ?? names[0]
        : `${names.length} pages`
      setNotice(`${label}: ${what} ${hide ? 'hidden from' : 'shown in'} the sidebar. It changes the next time they open or reload the workspace.`)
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
          them back on later. A hidden page is only taken out of the sidebar and page search. Nothing is deleted. The Overview always stays.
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
          {groups.map((g) => {
            const names = g.items.map((i) => i.name)
            const hiddenCount = names.filter((n) => hiddenHere.has(n)).length
            const sections = g.sections ?? [{ id: g.id, label: '', items: g.items }]
            return (
              <Card key={g.id}>
                <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
                  <p className="min-w-0 flex-1 font-semibold text-slate-900">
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
                        <PageRow key={item.name} item={item} hidden={hiddenHere.has(item.name)} busy={busy} onToggle={toggle} />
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
