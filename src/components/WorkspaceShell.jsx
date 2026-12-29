import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, Clock3, ExternalLink, LogOut, Menu, Search, Star, X } from 'lucide-react'
import { BrandMark, cx } from './ui'
import useHiddenPages from '../lib/useHiddenPages'
import { HiddenSectionsProvider } from '../lib/hiddenSections'

// Adds the Triton palette (see styles/workspace-theme.css) while a workspace is open,
// including dialogs that render outside the page. A layout effect: the palette is on before the
// first paint, so the page does not flash its plain colours on a refresh.
export function useWorkspaceTheme() {
  useLayoutEffect(() => {
    document.documentElement.classList.add('ws-theme')
    // The real page is here: the startup frame from index.html is no longer needed.
    document.documentElement.classList.remove('ws-boot', 'ws-boot-collapsed')
    return () => document.documentElement.classList.remove('ws-theme')
  }, [])
}

const readList = (key) => {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []
  } catch {
    return []
  }
}

// A list of page names kept in localStorage, one per workspace.
function useStoredList(key) {
  const [list, setList] = useState(() => readList(key))
  useEffect(() => {
    window.localStorage.setItem(key, JSON.stringify(list))
  }, [key, list])
  return [list, setList]
}

const MAX_RECENT = 3

function LiveClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <div className="hidden text-right leading-tight md:block" aria-label="Current date and time in Manila">
      <p className="text-sm font-semibold tabular-nums text-slate-900">
        {now.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Manila' })}
      </p>
      <p className="text-xs text-slate-500">
        {now.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' })}
      </p>
    </div>
  )
}

function NavItem({ item, hint, activeName, collapsed, onSelect, pinned, onTogglePin }) {
  const Icon = item.icon
  const active = item.name === activeName
  return (
    <div className="group/item relative">
      <button
        type="button"
        onClick={() => onSelect(item.name)}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? item.label : undefined}
        className={cx(
          'relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13.5px] font-medium transition',
          active ? 'bg-white text-slate-900 shadow-lg shadow-black/20' : 'text-brand-100/80 hover:bg-white/10 hover:text-white',
          onTogglePin && !collapsed && 'pr-9',
          collapsed && 'lg:justify-center lg:px-0',
        )}
      >
        <Icon className={cx('size-[17px] shrink-0', active ? 'text-brand-600' : 'text-brand-200/70 group-hover/item:text-gold-300')} aria-hidden="true" />
        <span className={cx('min-w-0 flex-1 whitespace-normal break-words leading-snug', collapsed && 'lg:hidden')}>{item.label}</span>
        {hint && <span className={cx('shrink-0 text-[11px]', active ? 'text-slate-500' : 'text-brand-200/70', collapsed && 'lg:hidden')}>{hint}</span>}
      </button>
      {onTogglePin && (
        <button
          type="button"
          onClick={() => onTogglePin(item.name)}
          aria-label={pinned ? `Unpin ${item.label}` : `Pin ${item.label}`}
          aria-pressed={pinned}
          title={pinned ? 'Unpin' : 'Pin to the top'}
          className={cx(
            'absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md transition',
            pinned
              ? 'text-gold-400 opacity-100'
              : 'text-brand-200/70 opacity-0 hover:text-gold-300 focus-visible:opacity-100 group-hover/item:opacity-100',
            active && !pinned && 'text-brand-200/70 hover:text-gold-500',
            collapsed && 'lg:hidden',
          )}
        >
          <Star className="size-3.5" fill={pinned ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function SideHeading({ icon: Icon, children, collapsed }) {
  return (
    <p className={cx('flex items-center gap-2 px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-200/80', collapsed && 'lg:hidden')}>
      <Icon className="size-3.5" aria-hidden="true" />
      {children}
    </p>
  )
}

/*
  Shared frame for the role workspaces.
  - overview: { name, label, icon }
  - groups: [{ id, label, icon, area?, sections?: [{ id, label, items }], items }]
    area: heading above the groups of the same part (HR, Operations). Keep those groups together.
  - items: { name, label, icon }
  - signOutInHeader: show the person and the Sign out button in the top bar instead of the sidebar footer
*/
export default function WorkspaceShell({
  // tafi_admin | accountant | branch_admin: the workspaces whose tabs and boxes can be hidden
  workspace,
  workspaceLabel,
  contextTitle,
  contextSubtitle,
  person,
  overview,
  groups: allGroups,
  activeName,
  onSelect,
  quickLinks = [],
  helpNote,
  onSignOut,
  signOutInHeader = false,
  children,
}) {
  useWorkspaceTheme()
  // Pages the Super Admin hid from this workspace are left out, and so is a group or section left empty.
  const hiddenPages = useHiddenPages()
  const groups = useMemo(() => {
    if (!hiddenPages.length) return allGroups
    const hidden = new Set(hiddenPages)
    const keep = (items) => items.filter((item) => !hidden.has(item.name))
    return allGroups
      .map((g) => ({
        ...g,
        sections: g.sections?.map((section) => ({ ...section, items: keep(section.items) })).filter((section) => section.items.length),
        items: keep(g.items),
      }))
      .filter((g) => g.items.length)
  }, [allGroups, hiddenPages])
  // Someone on a page that just got hidden goes back to the Overview.
  useEffect(() => {
    if (activeName !== overview.name && hiddenPages.includes(activeName)) onSelect(overview.name)
  }, [activeName, hiddenPages, overview.name, onSelect])
  const searchRef = useRef(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => window.localStorage.getItem('triton-nav-collapsed') === '1')
  const [query, setQuery] = useState('')
  const [openGroupId, setOpenGroupId] = useState(
    () => groups.find((g) => g.items.some((i) => i.name === activeName))?.id ?? null
  )
  const [pins, setPins] = useStoredList(`triton-nav-pins:${workspaceLabel}`)
  const [recent, setRecent] = useStoredList(`triton-nav-recent:${workspaceLabel}`)

  useEffect(() => {
    window.localStorage.setItem('triton-nav-collapsed', collapsed ? '1' : '0')
  }, [collapsed])

  // Ctrl+K (or Cmd+K) jumps to "Find a page".
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setCollapsed(false)
        setMobileOpen(true)
        window.requestAnimationFrame(() => searchRef.current?.focus())
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const itemByName = useMemo(() => {
    const map = new Map()
    groups.forEach((g) => g.items.forEach((i) => map.set(i.name, { ...i, group: g.label })))
    return map
  }, [groups])

  const activeGroup = groups.find((g) => g.items.some((i) => i.name === activeName))
  const activeSection = activeGroup?.sections?.find((s) => s.items.some((i) => i.name === activeName))
  const activeItem = activeName === overview.name ? overview : activeGroup?.items.find((i) => i.name === activeName)
  // Pages next to the current one, shown as tabs under the page title.
  const siblingPages = activeSection?.items ?? (activeGroup && !activeGroup.sections ? activeGroup.items : [])

  const pinnedItems = pins.map((name) => itemByName.get(name)).filter(Boolean)
  const recentItems = recent
    .filter((name) => name !== activeName && !pins.includes(name))
    .map((name) => itemByName.get(name))
    .filter(Boolean)
    .slice(0, MAX_RECENT)

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null
    return [...itemByName.values()].filter((i) => `${i.label} ${i.group}`.toLowerCase().includes(q))
  }, [query, itemByName])

  const select = (name) => {
    onSelect(name)
    // Remember the pages opened most recently.
    if (itemByName.has(name)) setRecent((list) => [name, ...list.filter((n) => n !== name)].slice(0, MAX_RECENT + 1))
    setMobileOpen(false)
    setQuery('')
    const group = groups.find((g) => g.items.some((i) => i.name === name))
    if (group) setOpenGroupId(group.id)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const togglePin = (name) => setPins((list) => (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]))
  const navProps = { activeName, collapsed, onSelect: select }
  const pinProps = (item) => ({ pinned: pins.includes(item.name), onTogglePin: togglePin })

  return (
    <div className="min-h-screen">
      <aside
        className={cx(
          'ws-sidebar fixed inset-y-0 left-0 z-40 flex w-72 flex-col transition-[transform,width] duration-200 lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          collapsed && 'lg:w-[76px]',
        )}
      >
        <div className={cx('flex items-center justify-between px-5 pt-5', collapsed && 'lg:justify-center lg:px-0')}>
          <div className={cx(collapsed && 'lg:hidden')}><BrandMark size="sm" /></div>
          <button type="button" onClick={() => setMobileOpen(false)} className="rounded-lg p-1 text-brand-100/80 lg:hidden" aria-label="Close menu"><X className="size-5" /></button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="hidden rounded-lg p-1.5 text-brand-100/80 hover:bg-white/10 hover:text-white lg:block"
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
            title={collapsed ? 'Expand menu' : 'Collapse menu'}
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          </button>
        </div>

        <div className={cx('mx-4 mt-5 rounded-2xl bg-gradient-to-br from-gold-400/20 via-gold-400/5 to-transparent p-3.5 ring-1 ring-gold-300/25', collapsed && 'lg:hidden')}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-300">{workspaceLabel}</p>
          <p className="mt-1 truncate text-sm font-semibold text-white">{contextTitle}</p>
          {contextSubtitle && <p className="truncate text-xs text-brand-100/80">{contextSubtitle}</p>}
        </div>

        <div className={cx('mx-4 mt-4', collapsed && 'lg:hidden')}>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-brand-200/70" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matches?.length) select(matches[0].name)
                if (e.key === 'Escape') setQuery('')
              }}
              placeholder="Find a page…"
              className="w-full rounded-xl border-0 bg-white/10 py-2 pl-8 pr-14 text-sm text-white ring-1 ring-white/15 placeholder:text-brand-200/70 focus:bg-white/15 focus:ring-gold-400/70 focus:outline-none"
              aria-label="Find a page"
            />
            <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-md bg-white/10 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-brand-100/80 ring-1 ring-white/15">Ctrl K</kbd>
          </div>
        </div>

        <nav className="mt-3 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4 [scrollbar-width:thin]" aria-label={`${workspaceLabel} pages`}>
          {matches ? (
            matches.length ? matches.map((item) => <NavItem key={item.name} item={item} hint={item.group} {...navProps} />)
              : <p className="px-3 py-6 text-center text-xs text-brand-200/70">No page matches “{query}”.</p>
          ) : (
            <>
              <NavItem item={overview} {...navProps} />

              {pinnedItems.length > 0 && (
                <div className={cx('pt-3', collapsed && 'lg:hidden')}>
                  <SideHeading icon={Star} collapsed={collapsed}>Pinned</SideHeading>
                  {pinnedItems.map((item) => <NavItem key={item.name} item={item} {...navProps} {...pinProps(item)} />)}
                </div>
              )}

              {recentItems.length > 0 && (
                <div className={cx('pt-3', collapsed && 'lg:hidden')}>
                  <SideHeading icon={Clock3} collapsed={collapsed}>Recent</SideHeading>
                  {recentItems.map((item) => <NavItem key={item.name} item={item} {...navProps} />)}
                </div>
              )}

              <div className={cx('mx-3 mb-1 mt-4 border-t border-white/10', collapsed && 'lg:hidden')} />

              {groups.map((group, index) => {
                const heading = group.area && group.area !== groups[index - 1]?.area && (
                  <p className={cx('flex items-center gap-3 px-3 pb-1 text-sm font-semibold text-gold-300', index ? 'pt-5' : 'pt-2', collapsed && 'lg:hidden')}>
                    {group.area}
                    <span className="h-px flex-1 bg-gold-300/30" aria-hidden="true" />
                  </p>
                )
                // A group that is only one page of the same name opens it directly.
                if (group.items.length === 1 && group.items[0].label === group.label) {
                  const [item] = group.items
                  const active = item.name === activeName
                  return (
                    <div key={group.id} className="pt-1">
                      {heading}
                      <button
                        type="button"
                        onClick={() => select(item.name)}
                        aria-current={active ? 'page' : undefined}
                        title={collapsed ? item.label : undefined}
                        className={cx(
                          'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-semibold transition',
                          active ? 'bg-white text-slate-900 shadow-lg shadow-black/20' : 'text-brand-50 hover:bg-white/5 hover:text-white',
                          collapsed && 'lg:justify-center lg:px-0',
                        )}
                      >
                        <span className={cx('grid size-7 shrink-0 place-items-center rounded-lg', active ? 'bg-brand-700 text-white' : 'bg-white/10 text-brand-100/80')}>
                          <item.icon className="size-4" aria-hidden="true" />
                        </span>
                        <span className={cx('min-w-0 flex-1', collapsed && 'lg:hidden')}>{item.label}</span>
                      </button>
                    </div>
                  )
                }
                const open = collapsed || openGroupId === group.id
                const hasActive = group.items.some((i) => i.name === activeName)
                const GroupIcon = group.icon
                return (
                  <div key={group.id} className="pt-1">
                    {heading}
                    <button
                      type="button"
                      onClick={() => setOpenGroupId((id) => (id === group.id ? null : group.id))}
                      aria-expanded={open}
                      className={cx(
                        'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-semibold transition',
                        hasActive ? 'text-gold-300' : 'text-brand-50 hover:bg-white/5 hover:text-white',
                        open && !collapsed && 'bg-white/5',
                        collapsed && 'lg:hidden',
                      )}
                    >
                      {GroupIcon && (
                        <span className={cx('grid size-7 shrink-0 place-items-center rounded-lg', hasActive ? 'bg-gold-400/20 text-gold-300' : 'bg-white/10 text-brand-100/80')}>
                          <GroupIcon className="size-4" aria-hidden="true" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1 whitespace-normal break-words text-left leading-snug">{group.label}</span>
                      <span className="rounded-full bg-white/10 px-1.5 py-px text-[10px] font-semibold text-brand-100/80">{group.items.length}</span>
                      <ChevronDown className={cx('size-3.5 transition', open && 'rotate-180')} aria-hidden="true" />
                    </button>
                    {collapsed && <div className="mx-4 my-2 hidden border-t border-white/10 lg:block" />}
                    {open && (
                      <div className={cx('mt-1 space-y-0.5 pb-1', !collapsed && 'ml-[22px] border-l border-white/10 pl-2')}>
                        {group.sections
                          ? group.sections.map((section) => (
                            <div key={section.id} className="pb-1">
                              {group.sections.length > 1 && (
                                <p className={cx('px-3 pb-0.5 pt-1.5 text-[11px] font-medium text-brand-200/70', collapsed && 'lg:hidden')}>{section.label}</p>
                              )}
                              {section.items.map((item) => <NavItem key={item.name} item={item} {...navProps} {...pinProps(item)} />)}
                            </div>
                          ))
                          : group.items.map((item) => <NavItem key={item.name} item={item} {...navProps} {...pinProps(item)} />)}
                      </div>
                    )}
                  </div>
                )
              })}
            </>
          )}
        </nav>

        {quickLinks.length > 0 && (
          <div className="mx-3 mb-3 space-y-0.5 xl:hidden">
            {quickLinks.map(({ href, label, icon: Icon }) => (
              <a key={href} href={href} className="flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium text-brand-50 hover:bg-white/10 hover:text-white">
                <Icon className="size-4 text-gold-400" aria-hidden="true" />
                <span className={cx('flex-1 whitespace-normal break-words leading-snug', collapsed && 'lg:hidden')}>{label}</span>
                <ExternalLink className={cx('size-3 text-brand-200/70', collapsed && 'lg:hidden')} aria-hidden="true" />
              </a>
            ))}
          </div>
        )}
        {helpNote && (
          <p className={cx('mx-4 mb-3 rounded-xl bg-white/[0.06] px-3 py-2.5 text-xs leading-relaxed text-brand-100/80 ring-1 ring-white/10', collapsed && 'lg:hidden')}>
            {helpNote}
          </p>
        )}
        <div className={cx('flex items-center gap-3 border-t border-white/10 px-4 py-4', collapsed && 'lg:flex-col lg:px-2')}>
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gold-400 text-sm font-bold text-slate-950">
            {(person.name || '?').trim().slice(0, 1).toUpperCase()}
          </span>
          <div className={cx('min-w-0 flex-1', collapsed && 'lg:hidden')}>
            <p className="truncate text-sm font-medium text-white">{person.name}</p>
            <p className="truncate text-xs text-brand-100/80">{person.detail}</p>
          </div>
          {!signOutInHeader && (
            <button type="button" onClick={onSignOut} className="rounded-lg p-2 text-brand-100/80 hover:bg-white/10 hover:text-white" aria-label="Sign out" title="Sign out">
              <LogOut className="size-4" />
            </button>
          )}
        </div>
      </aside>
      {mobileOpen && <div className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-sm lg:hidden" onClick={() => setMobileOpen(false)} />}

      <div className={cx('transition-[padding] duration-200', collapsed ? 'lg:pl-[76px]' : 'lg:pl-72')}>
        <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/85 backdrop-blur-md">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Open menu">
              <Menu className="size-5" />
            </button>
            <div className="min-w-0 flex-1">
              <nav className="flex min-w-0 items-center gap-1 text-xs font-medium text-slate-500" aria-label="Breadcrumb">
                <button type="button" onClick={() => select(overview.name)} className="shrink-0 rounded hover:text-brand-700">{workspaceLabel}</button>
                {activeGroup && (
                  <>
                    <ChevronRight className="size-3 shrink-0 text-slate-300" aria-hidden="true" />
                    <span className="truncate">{activeGroup.label === activeItem?.label ? activeGroup.area ?? activeGroup.label : activeGroup.label}</span>
                  </>
                )}
                {activeSection && activeSection.label !== activeGroup.label && (
                  <>
                    <ChevronRight className="size-3 shrink-0 text-slate-300" aria-hidden="true" />
                    <span className="truncate">{activeSection.label}</span>
                  </>
                )}
              </nav>
              <h1 className="truncate text-lg font-semibold tracking-tight text-slate-900">{activeItem?.label ?? overview.label}</h1>
            </div>
            {quickLinks.map(({ href, label, icon: Icon }) => (
              <a
                key={href}
                href={href}
                target="_blank"
                rel="noreferrer"
                className="hidden items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-50 xl:inline-flex"
              >
                <Icon className="size-4 text-gold-600" aria-hidden="true" />
                {label}
                <ExternalLink className="size-3 text-slate-400" aria-hidden="true" />
              </a>
            ))}
            <LiveClock />
            {signOutInHeader && (
              <div className="flex shrink-0 items-center gap-2 border-l border-slate-200 pl-3">
                <div className="hidden text-right leading-tight sm:block">
                  <p className="max-w-[12rem] truncate text-sm font-semibold text-slate-900">{person.name}</p>
                  <p className="max-w-[12rem] truncate text-xs text-slate-500">{person.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-2 rounded-xl bg-brand-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-brand-600"
                  title="Sign out"
                >
                  <LogOut className="size-4" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
          {siblingPages.length > 1 && (
            <div className="flex gap-1 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none] sm:px-6 lg:px-8" role="tablist" aria-label={`${activeSection?.label ?? activeGroup.label} pages`}>
              {siblingPages.map((item) => {
                const Icon = item.icon
                const active = item.name === activeName
                return (
                  <button
                    key={item.name}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => select(item.name)}
                    className={cx(
                      'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition',
                      active ? 'bg-brand-700 text-white shadow-sm' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-brand-50 hover:text-brand-800 hover:ring-brand-200',
                    )}
                  >
                    <Icon className={cx('size-3.5', active ? 'text-gold-400' : 'text-brand-500')} aria-hidden="true" />
                    {item.label}
                  </button>
                )
              })}
            </div>
          )}
        </header>

        {/* signOutInHeader workspaces also leave room at the bottom so a corner badge covers nothing. */}
        <main className={cx('px-4 py-5 sm:px-6 lg:px-8 lg:py-7', signOutInHeader && 'pb-20 lg:pb-20')}>
          <div className="ws-page tab-content">
            <HiddenSectionsProvider workspace={workspace} hiddenNames={hiddenPages}>{children}</HiddenSectionsProvider>
          </div>
        </main>
      </div>
    </div>
  )
}
