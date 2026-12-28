import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Building2, ChevronDown, ClipboardList, PackageCheck, Search, Store, X } from 'lucide-react'
import { Alert, Button, Field, Select, cx } from '../../components/ui'
import { useWorkspaceTheme } from '../../components/WorkspaceShell'
import { controlApi } from '../../lib/controlApi'
import { navigationGroups, overviewPage } from '../TAFI_Admin/tafiNavigation'

// The Control Center's right side: every TAFI Admin page, with Inventory first (and the Super
// Admin's own Inventory editor in it), and the Branch Admin pages the Super Admin works in.
// Migrations 20261228210000_super_admin_tafi_pages, 20261228250000_super_admin_branch_request_stock.

const TafiPage = lazy(() => import('../TAFI_Admin/TafiPages'))
const BranchRequestStock = lazy(() => import('../Branch_admin/Branch_Request_Stock'))

// Control Center section names: TAFI pages start with "tafi:", Branch Admin pages with "branch:".
const PREFIX = 'tafi:'
export const isTafiSection = (section) => section.startsWith(PREFIX)
export const isBranchSection = (section) => section.startsWith('branch:')
const BRANCH_GROUP = {
  id: 'branch-admin', label: 'Branch Admin', icon: Store,
  items: [{ id: 'branch:request-stock', label: 'Request Stock', icon: ClipboardList }],
}
const INVENTORY_EDITOR = { id: 'inventory-editor', label: 'Inventory editor', icon: PackageCheck }
const toItem = (item) => ({ id: PREFIX + item.id, label: item.label, icon: item.icon })
const TAFI_GROUPS = [...navigationGroups]
  .sort((a, b) => Number(b.id === 'inventory') - Number(a.id === 'inventory'))
  .map((group) => ({
    id: group.id, label: group.label, icon: group.icon,
    items: [...(group.id === 'inventory' ? [INVENTORY_EDITOR] : []), ...group.items.map(toItem)],
  }))
// Inventory first, then Branch Admin, then the rest of TAFI.
const GROUPS = [TAFI_GROUPS[0], BRANCH_GROUP, ...TAFI_GROUPS.slice(1)]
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

// Opened with the TAFI Admin button of the left menu. Beside the page on wide screens, over it on
// smaller ones.
export function TafiSideNav({ section, onSelect, open, onClose }) {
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
      <aside className={cx('fixed inset-y-0 right-0 z-40 flex w-72 max-w-[85vw] flex-col bg-brand-900 transition-[transform,visibility] duration-200 xl:z-30 xl:w-64',
        open ? 'visible translate-x-0' : 'invisible translate-x-full')} id="tafi-side-menu">
        <div className="flex items-center gap-3 px-4 pb-3 pt-5">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gold-400 text-brand-950"><Building2 className="size-5" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white">TAFI Admin</p>
            <p className="text-xs text-brand-100">Head office, all branches</p>
          </div>
          <button type="button" onClick={onClose} className="grid size-9 place-items-center rounded-lg text-brand-50 hover:bg-white/10" aria-label="Close the TAFI menu" title="Close the TAFI menu"><X className="size-5" /></button>
        </div>
        <label className="relative mx-4 mb-3 block">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-brand-100" aria-hidden="true" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a page" aria-label="Find a page"
            className="block w-full rounded-xl border-0 bg-white/10 py-2 pl-9 pr-3 text-sm text-white placeholder:text-brand-100 focus:outline-none focus:ring-2 focus:ring-gold-400" />
        </label>
        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-6 [scrollbar-width:thin]" aria-label="TAFI Admin and Branch Admin pages">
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

// The session the pages work with: opened with `open`, and again before it runs out.
function useSideSession(open) {
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    let timer
    open()
      .then((data) => {
        if (!active) return
        setSession((current) => (current?.session_token === data.session_token ? current : data))
        const left = new Date(data.expires_at).getTime() - Date.now()
        timer = window.setTimeout(() => setAttempt((count) => count + 1), Math.max(60_000, left - 60 * 60_000))
      })
      .catch((err) => active && setError(err.message))
    return () => { active = false; window.clearTimeout(timer) }
  }, [open, attempt])

  return { session, error, retry: () => { setError(''); setAttempt((count) => count + 1) } }
}

// A TAFI page in the middle of the Control Center.
export function TafiSection({ section, onSelect }) {
  const { session, error, retry } = useSideSession(controlApi.openTafiSession)

  // The TAFI pages' own colours (styles/workspace-theme.css), only while one is open.
  useWorkspaceTheme()

  if (error && !session) {
    return (
      <div className="space-y-3">
        <Alert>The TAFI pages could not be opened: {error}</Alert>
        <Button onClick={retry}>Try again</Button>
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

function BranchStock({ branchId }) {
  const open = useCallback(() => controlApi.openBranchStockSession(branchId), [branchId])
  const { session, error, retry } = useSideSession(open)
  if (error && !session) {
    return (
      <div className="space-y-3">
        <Alert>The branch's page could not be opened: {error}</Alert>
        <Button onClick={retry}>Try again</Button>
      </div>
    )
  }
  if (!session) return <p className="text-sm text-slate-500" role="status">Opening the branch's page…</p>
  return (
    <Suspense fallback={<p className="text-sm text-slate-500" role="status">Loading…</p>}>
      <BranchRequestStock branchName={session.branch_name} branchAdmin={session} />
    </Suspense>
  )
}

// A Branch Admin page in the middle of the Control Center, for the branch chosen at the top.
const BRANCH_KEY = 'triton-control-branch'
export function BranchSection() {
  const [branches, setBranches] = useState(null)
  const [error, setError] = useState('')
  const [branchId, setBranchId] = useState(() => window.localStorage.getItem(BRANCH_KEY) ?? '')

  useEffect(() => {
    let active = true
    controlApi.listBranches()
      .then((data) => active && setBranches(data ?? []))
      .catch((err) => active && setError(err.message))
    return () => { active = false }
  }, [])

  useWorkspaceTheme()

  if (error) return <Alert>The branches could not be loaded: {error}</Alert>
  if (!branches) return <p className="text-sm text-slate-500" role="status">Loading the branches…</p>
  const branch = branches.find((row) => row.branch_id === branchId)
  return (
    <div className="space-y-4">
      <div className="max-w-sm">
        <Field label="Branch" htmlFor="side-branch">
          <Select id="side-branch" value={branch ? branchId : ''} onChange={(event) => { setBranchId(event.target.value); window.localStorage.setItem(BRANCH_KEY, event.target.value) }}>
            <option value="" disabled>Choose a branch</option>
            {branches.map((row) => <option key={row.branch_id} value={row.branch_id}>{row.branch_name}</option>)}
          </Select>
        </Field>
      </div>
      {branch ? (
        <>
          <Alert tone="amber">You are working for {branch.branch_name}. A request you send goes to TAFI Admin as this branch's request, and a delivery you confirm goes into this branch's inventory.</Alert>
          <div className="ws-page tab-content min-w-0"><BranchStock key={branchId} branchId={branchId} /></div>
        </>
      ) : <p className="text-sm text-slate-500">Choose a branch to see its stock requests and deliveries.</p>}
    </div>
  )
}
