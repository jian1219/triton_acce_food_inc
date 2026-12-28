import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Building2, ChevronDown, PanelRightClose, PanelRightOpen, PackageCheck, Search, X } from 'lucide-react'
import { Alert, Button, cx } from '../../components/ui'
import { useWorkspaceTheme } from '../../components/WorkspaceShell'
import { controlApi } from '../../lib/controlApi'
import { navigationGroups, overviewPage } from '../TAFI_Admin/tafiNavigation'

// The Control Center's right side: every TAFI Admin page, with Inventory first (and the Super
// Admin's own Inventory editor in it). Migration 20261228210000_super_admin_tafi_pages.

const TafiPage = lazy(() => import('../TAFI_Admin/TafiPages'))

// Control Center section names: TAFI pages start with "tafi:".
const PREFIX = 'tafi:'
export const isTafiSection = (section) => section.startsWith(PREFIX)
const INVENTORY_EDITOR = { id: 'inventory-editor', label: 'Inventory editor', icon: PackageCheck }
const toItem = (item) => ({ id: PREFIX + item.id, label: item.label, icon: item.icon })
const GROUPS = [...navigationGroups]
  .sort((a, b) => Number(b.id === 'inventory') - Number(a.id === 'inventory'))
  .map((group) => ({
    id: group.id, label: group.label, icon: group.icon,
    items: [...(group.id === 'inventory' ? [INVENTORY_EDITOR] : []), ...group.items.map(toItem)],
  }))
const OVERVIEW = { ...toItem(overviewPage), label: 'TAFI Overview' }
const ITEMS = [OVERVIEW, ...GROUPS.flatMap((group) => group.items)]
const groupOf = (section) => GROUPS.find((group) => group.items.some((item) => item.id === section))?.id
export const tafiSideTitle = (section) => ITEMS.find((item) => item.id === section)?.label

function NavItem({ item, active, onSelect }) {
  const Icon = item.icon
  return (
    <button type="button" onClick={() => onSelect(item.id)} aria-current={active ? 'page' : undefined}
      className={cx('flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition',
        active ? 'bg-white text-brand-900' : 'text-brand-50 hover:bg-white/10')}>
      <Icon className={cx('size-4 shrink-0', active ? 'text-gold-600' : 'text-gold-300')} aria-hidden="true" />
      <span className="min-w-0 leading-snug">{item.label}</span>
    </button>
  )
}

// open: the drawer on smaller screens. collapsed: only a strip of icons on wide screens.
export function TafiSideNav({ section, onSelect, open, onClose, collapsed, onCollapse }) {
  const [openGroups, setOpenGroups] = useState(() => new Set([groupOf(section) ?? 'inventory']))
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const found = useMemo(() => (term ? ITEMS.filter((item) => item.label.toLowerCase().includes(term)) : []), [term])

  const toggle = (id) => setOpenGroups((current) => {
    const next = new Set(current)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const select = (id) => {
    setQuery('')
    setOpenGroups((current) => new Set(current).add(groupOf(id) ?? 'inventory'))
    onSelect(id)
  }

  return (
    <>
      {collapsed && (
        <aside className="fixed inset-y-0 right-0 z-30 hidden w-16 flex-col items-center gap-1 overflow-y-auto bg-brand-900 py-4 xl:flex" aria-label="TAFI Admin menu, folded">
          <button type="button" onClick={() => onCollapse(false)} className="mb-2 grid size-10 place-items-center rounded-xl text-brand-50 hover:bg-white/10" aria-label="Unfold the TAFI menu" title="Unfold the TAFI menu">
            <PanelRightOpen className="size-5" />
          </button>
          {GROUPS.map((group) => (
            <button key={group.id} type="button" title={group.label} aria-label={group.label}
              onClick={() => { setOpenGroups((current) => new Set(current).add(group.id)); onCollapse(false) }}
              className={cx('grid size-10 shrink-0 place-items-center rounded-xl', groupOf(section) === group.id ? 'bg-white text-brand-900' : 'text-gold-300 hover:bg-white/10')}>
              <group.icon className="size-5" aria-hidden="true" />
            </button>
          ))}
        </aside>
      )}
      <aside className={cx('fixed inset-y-0 right-0 z-40 flex w-72 max-w-[85vw] flex-col bg-brand-900 transition-transform xl:z-30 xl:w-64',
        open ? 'translate-x-0' : 'translate-x-full', collapsed ? 'xl:hidden' : 'xl:translate-x-0')}>
        <div className="flex items-center gap-3 px-4 pb-3 pt-5">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gold-400 text-brand-950"><Building2 className="size-5" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white">TAFI Admin</p>
            <p className="text-xs text-brand-100">Head office, all branches</p>
          </div>
          <button type="button" onClick={onClose} className="grid size-9 place-items-center rounded-lg text-brand-50 hover:bg-white/10 xl:hidden" aria-label="Close the TAFI menu"><X className="size-5" /></button>
          <button type="button" onClick={() => onCollapse(true)} className="hidden size-9 place-items-center rounded-lg text-brand-50 hover:bg-white/10 xl:grid" aria-label="Fold the TAFI menu" title="Fold the TAFI menu"><PanelRightClose className="size-5" /></button>
        </div>
        <label className="relative mx-4 mb-3 block">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-brand-100" aria-hidden="true" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a TAFI page" aria-label="Find a TAFI page"
            className="block w-full rounded-xl border-0 bg-white/10 py-2 pl-9 pr-3 text-sm text-white placeholder:text-brand-100 focus:outline-none focus:ring-2 focus:ring-gold-400" />
        </label>
        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-6 [scrollbar-width:thin]" aria-label="TAFI Admin pages">
          {term ? (
            found.length ? found.map((item) => <NavItem key={item.id} item={item} active={section === item.id} onSelect={select} />)
              : <p className="px-3 py-2 text-sm text-brand-100">No page matches.</p>
          ) : (
            <>
              <NavItem item={OVERVIEW} active={section === OVERVIEW.id} onSelect={select} />
              {GROUPS.map((group) => {
                const unfolded = openGroups.has(group.id)
                return (
                  <div key={group.id}>
                    <button type="button" onClick={() => toggle(group.id)} aria-expanded={unfolded}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-white hover:bg-white/10">
                      <group.icon className="size-4 shrink-0 text-gold-300" aria-hidden="true" />
                      <span className="min-w-0 flex-1 leading-snug">{group.label}</span>
                      <ChevronDown className={cx('size-4 shrink-0 text-brand-100 transition', unfolded && 'rotate-180')} aria-hidden="true" />
                    </button>
                    {unfolded && (
                      <div className="mb-1 ml-4 space-y-0.5 border-l border-white/15 pl-2">
                        {group.items.map((item) => <NavItem key={item.id} item={item} active={section === item.id} onSelect={select} />)}
                      </div>
                    )}
                  </div>
                )
              })}
            </>
          )}
        </nav>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-950/40 xl:hidden" onClick={onClose} />}
    </>
  )
}

// A TAFI page in the middle of the Control Center.
export function TafiSection({ section, onSelect }) {
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  // Opened once, and again before it runs out.
  useEffect(() => {
    let active = true
    let timer
    controlApi.openTafiSession()
      .then((data) => {
        if (!active) return
        setSession((current) => (current?.session_token === data.session_token ? current : data))
        const left = new Date(data.expires_at).getTime() - Date.now()
        timer = window.setTimeout(() => setAttempt((count) => count + 1), Math.max(60_000, left - 60 * 60_000))
      })
      .catch((err) => active && setError(err.message))
    return () => { active = false; window.clearTimeout(timer) }
  }, [attempt])

  // The TAFI pages' own colours (styles/workspace-theme.css), only while one is open.
  useWorkspaceTheme()

  if (error && !session) {
    return (
      <div className="space-y-3">
        <Alert>The TAFI pages could not be opened: {error}</Alert>
        <Button onClick={() => { setError(''); setAttempt((count) => count + 1) }}>Try again</Button>
      </div>
    )
  }
  if (!session) return <p className="text-sm text-slate-500" role="status">Opening the TAFI pages…</p>
  return (
    <div className="ws-page tab-content min-w-0">
      <Suspense fallback={<p className="text-sm text-slate-500" role="status">Loading…</p>}>
        <TafiPage page={section.slice(PREFIX.length)} sessionToken={session.session_token} role="super_admin" onNavigate={(id) => onSelect(PREFIX + id)} />
      </Suspense>
    </div>
  )
}
