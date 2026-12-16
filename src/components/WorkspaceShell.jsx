import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronsLeft, ChevronsRight, ExternalLink, LogOut, Menu, Search, X } from 'lucide-react'
import { BrandMark, cx } from './ui'

// Adds the Triton palette (see styles/workspace-theme.css) while a workspace is open,
// including dialogs that render outside the page.
export function useWorkspaceTheme() {
  useEffect(() => {
    document.documentElement.classList.add('ws-theme')
    return () => document.documentElement.classList.remove('ws-theme')
  }, [])
}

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

function NavItem({ item, hint, activeName, collapsed, onSelect }) {
  const Icon = item.icon
  const active = item.name === activeName
  return (
    <button
      type="button"
      onClick={() => onSelect(item.name)}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? item.label : undefined}
      className={cx(
        'group relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13px] font-medium transition',
        active ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white',
        collapsed && 'lg:justify-center lg:px-0',
      )}
    >
      {active && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-amber-400" />}
      <Icon className={cx('size-4 shrink-0', active ? 'text-amber-400' : 'text-slate-500 group-hover:text-slate-300')} aria-hidden="true" />
      <span className={cx('min-w-0 flex-1 truncate', collapsed && 'lg:hidden')}>{item.label}</span>
      {hint && <span className={cx('truncate text-[11px] text-slate-500', collapsed && 'lg:hidden')}>{hint}</span>}
    </button>
  )
}

/*
  Shared frame for the role workspaces.
  - overview: { name, label, icon }
  - groups: [{ id, label, icon, sections?: [{ id, label, items }], items }]
  - items: { name, label, icon }
  - signOutInHeader: show the person and the Sign out button in the top bar instead of the sidebar footer
*/
export default function WorkspaceShell({
  workspaceLabel,
  contextTitle,
  contextSubtitle,
  person,
  overview,
  groups,
  activeName,
  onSelect,
  quickLinks = [],
  helpNote,
  onSignOut,
  signOutInHeader = false,
  children,
}) {
  useWorkspaceTheme()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => window.localStorage.getItem('triton-nav-collapsed') === '1')
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(() => {
    const group = groups.find((g) => g.items.some((i) => i.name === activeName))
    return { [group?.id ?? groups[0]?.id]: true }
  })

  useEffect(() => {
    window.localStorage.setItem('triton-nav-collapsed', collapsed ? '1' : '0')
  }, [collapsed])

  const activeGroup = groups.find((g) => g.items.some((i) => i.name === activeName))
  const activeItem = activeName === overview.name ? overview : activeGroup?.items.find((i) => i.name === activeName)

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null
    return groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })))
      .filter((i) => `${i.label} ${i.group}`.toLowerCase().includes(q))
  }, [query, groups])

  const select = (name) => {
    onSelect(name)
    setMobileOpen(false)
    setQuery('')
    const group = groups.find((g) => g.items.some((i) => i.name === name))
    if (group) setExpanded((e) => ({ ...e, [group.id]: true }))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const navProps = { activeName, collapsed, onSelect: select }

  return (
    <div className="min-h-screen">
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex w-72 flex-col bg-slate-950 transition-[transform,width] duration-200 lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
          collapsed && 'lg:w-[76px]',
        )}
      >
        <div className={cx('flex items-center justify-between px-5 pt-5', collapsed && 'lg:justify-center lg:px-0')}>
          <div className={cx(collapsed && 'lg:hidden')}><BrandMark size="sm" /></div>
          <button type="button" onClick={() => setMobileOpen(false)} className="rounded-lg p-1 text-slate-400 lg:hidden" aria-label="Close menu"><X className="size-5" /></button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="hidden rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-white lg:block"
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          </button>
        </div>

        <div className={cx('mx-4 mt-5 rounded-2xl bg-gradient-to-br from-amber-400/15 via-amber-400/5 to-transparent p-3.5 ring-1 ring-amber-400/20', collapsed && 'lg:hidden')}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-300">{workspaceLabel}</p>
          <p className="mt-1 truncate text-sm font-semibold text-white">{contextTitle}</p>
          {contextSubtitle && <p className="truncate text-xs text-slate-400">{contextSubtitle}</p>}
        </div>

        <div className={cx('mx-4 mt-4', collapsed && 'lg:hidden')}>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a page…"
              className="w-full rounded-xl border-0 bg-white/5 py-2 pl-8 pr-3 text-sm text-white ring-1 ring-white/10 placeholder:text-slate-500 focus:ring-amber-400/60 focus:outline-none"
              aria-label="Find a page"
            />
          </div>
        </div>

        <nav className="mt-3 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4 [scrollbar-width:thin]" aria-label={`${workspaceLabel} pages`}>
          {matches ? (
            matches.length ? matches.map((item) => <NavItem key={item.name} item={item} hint={item.group} {...navProps} />)
              : <p className="px-3 py-6 text-center text-xs text-slate-500">No page matches “{query}”.</p>
          ) : (
            <>
              <NavItem item={overview} {...navProps} />
              {groups.map((group) => {
                const open = collapsed || Boolean(expanded[group.id])
                const hasActive = group.items.some((i) => i.name === activeName)
                const GroupIcon = group.icon
                return (
                  <div key={group.id} className="pt-3">
                    <button
                      type="button"
                      onClick={() => setExpanded((e) => ({ ...e, [group.id]: !e[group.id] }))}
                      aria-expanded={open}
                      className={cx(
                        'flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] transition',
                        hasActive ? 'text-amber-300' : 'text-slate-500 hover:text-slate-300',
                        collapsed && 'lg:hidden',
                      )}
                    >
                      {GroupIcon && <GroupIcon className="size-3.5" aria-hidden="true" />}
                      <span className="flex-1 text-left">{group.label}</span>
                      <ChevronDown className={cx('size-3.5 transition', open && 'rotate-180')} aria-hidden="true" />
                    </button>
                    {collapsed && <div className="mx-4 my-2 hidden border-t border-white/10 lg:block" />}
                    {open && (
                      <div className="mt-1 space-y-0.5">
                        {group.sections
                          ? group.sections.map((section) => (
                            <div key={section.id} className="pb-1">
                              {group.sections.length > 1 && (
                                <p className={cx('px-3 pb-0.5 pt-1.5 text-[11px] text-slate-600', collapsed && 'lg:hidden')}>{section.label}</p>
                              )}
                              {section.items.map((item) => <NavItem key={item.name} item={item} {...navProps} />)}
                            </div>
                          ))
                          : group.items.map((item) => <NavItem key={item.name} item={item} {...navProps} />)}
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
              <a key={href} href={href} className="flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-300 hover:bg-white/5 hover:text-white">
                <Icon className="size-4 text-amber-400" aria-hidden="true" />
                <span className={cx('flex-1 truncate', collapsed && 'lg:hidden')}>{label}</span>
                <ExternalLink className={cx('size-3 text-slate-500', collapsed && 'lg:hidden')} aria-hidden="true" />
              </a>
            ))}
          </div>
        )}
        {helpNote && (
          <p className={cx('mx-4 mb-3 rounded-xl bg-white/[0.03] px-3 py-2.5 text-xs leading-relaxed text-slate-400 ring-1 ring-white/5', collapsed && 'lg:hidden')}>
            {helpNote}
          </p>
        )}
        <div className={cx('flex items-center gap-3 border-t border-white/10 px-4 py-4', collapsed && 'lg:flex-col lg:px-2')}>
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-amber-400 text-sm font-bold text-slate-950">
            {(person.name || '?').trim().slice(0, 1).toUpperCase()}
          </span>
          <div className={cx('min-w-0 flex-1', collapsed && 'lg:hidden')}>
            <p className="truncate text-sm font-medium text-white">{person.name}</p>
            <p className="truncate text-xs text-slate-400">{person.detail}</p>
          </div>
          {!signOutInHeader && (
            <button type="button" onClick={onSignOut} className="rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white" aria-label="Sign out" title="Sign out">
              <LogOut className="size-4" />
            </button>
          )}
        </div>
      </aside>
      {mobileOpen && <div className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-sm lg:hidden" onClick={() => setMobileOpen(false)} />}

      <div className={cx('transition-[padding] duration-200', collapsed ? 'lg:pl-[76px]' : 'lg:pl-72')}>
        <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/80 backdrop-blur-md">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Open menu">
              <Menu className="size-5" />
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-slate-500">
                {workspaceLabel}{activeGroup && <> <span className="text-slate-300">/</span> {activeGroup.label}</>}
              </p>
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
                <Icon className="size-4 text-amber-600" aria-hidden="true" />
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
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-700"
                  title="Sign out"
                >
                  <LogOut className="size-4" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        </header>

        {/* signOutInHeader workspaces also leave room at the bottom so a corner badge covers nothing. */}
        <main className={cx('px-4 py-5 sm:px-6 lg:px-8 lg:py-7', signOutInHeader && 'pb-20 lg:pb-20')}>
          <div className="ws-page tab-content">{children}</div>
        </main>
      </div>
    </div>
  )
}
