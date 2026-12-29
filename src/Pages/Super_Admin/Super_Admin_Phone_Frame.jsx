import { useEffect, useRef, useState } from 'react'
import { IdCard, LogOut, RefreshCw } from 'lucide-react'
import { InstallAppPanel } from '../../components/InstallApp'
import { BrandMark, Button, Modal, cx } from '../../components/ui'
import { isInstalledApp } from '../../lib/nativeApp'

const SHORT_LABEL = { people: 'People', faces: 'Faces' }

function AccountSheet({ workspace, onMyInfo, onSignOut, onClose }) {
  return (
    <Modal open title={workspace?.full_name || 'Super Admin'} description={workspace?.email} onClose={onClose}>
      <div className="space-y-6">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">My Info</h3>
          <Button icon={IdCard} className="w-full py-3" onClick={onMyInfo}>Open My Info</Button>
        </section>
        {!isInstalledApp() && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Install the app</h3>
            <InstallAppPanel />
          </section>
        )}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">Other pages</h3>
          <p className="text-sm text-slate-600">
            Branches, devices and the TAFI Admin pages are in the <a href="/control" className="font-semibold text-brand-700 underline">full Control Center</a>, best on a computer.
          </p>
        </section>
        <Button tone="subtle" icon={LogOut} className="w-full py-3" onClick={onSignOut}>Sign out</Button>
      </div>
    </Modal>
  )
}

// The phone app's frame around a Control Center page: header, the group's pages as pills, and the
// groups as a bottom tab bar, except My Info, which opens from the account button.
// groups: NAV_GROUPS without what the app leaves out.
export default function PhoneFrame({ groups, section, onSelect, title, workspace, onSignOut, onRefresh, loading, notice, actions, children }) {
  const [accountOpen, setAccountOpen] = useState(false)
  const group = groups.find((entry) => entry.items.some((item) => item.id === section)) ?? groups[0]
  const pills = useRef(null)

  // The open page's pill is always in view.
  useEffect(() => {
    const row = pills.current
    const pill = row?.querySelector('[aria-current="page"]')
    if (pill) row.scrollLeft = pill.offsetLeft - (row.clientWidth - pill.offsetWidth) / 2
  }, [section])

  return (
    <div className="min-h-screen bg-slate-100 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      <header className="sticky top-0 z-20 bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] pt-[max(0.75rem,env(safe-area-inset-top))] text-white shadow-md">
        <div className="mx-auto max-w-3xl px-4 pb-3">
          <div className="flex items-center justify-between gap-3">
            <BrandMark size="sm" />
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" onClick={onRefresh} disabled={loading} aria-label="Refresh" className="grid size-10 place-items-center rounded-full bg-white/10">
                <RefreshCw className={cx('size-4', loading && 'animate-spin')} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setAccountOpen(true)} aria-label="My account" className="grid size-10 place-items-center rounded-full bg-gold-400 text-sm font-bold text-brand-950">
                {(workspace?.full_name || 'S').slice(0, 1).toUpperCase()}
              </button>
            </div>
          </div>
          <h1 className="mt-3 text-xl font-semibold tracking-tight">{title}</h1>
          {group.items.length > 1 && (
            <nav ref={pills} className="relative -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]" aria-label={`${group.label} pages`}>
              {group.items.map(({ id, label }) => (
                <button key={id} type="button" onClick={() => onSelect(id)} aria-current={section === id ? 'page' : undefined}
                  className={cx('shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium',
                    section === id ? 'bg-white text-brand-900' : 'bg-white/10 text-brand-50')}>
                  {label}
                </button>
              ))}
            </nav>
          )}
        </div>
      </header>

      <main className="mx-auto min-w-0 max-w-3xl space-y-4 px-4 py-4">
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        {children}
      </main>

      {notice && (
        <p role="status" className="fixed inset-x-4 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md rounded-2xl bg-emerald-700 px-4 py-3 text-center text-sm font-medium text-white shadow-xl">{notice}</p>
      )}

      <nav className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" aria-label="Super Admin app">
        <div className="mx-auto grid max-w-xl grid-cols-5 gap-1 rounded-3xl bg-white p-1.5 shadow-[0_-4px_24px_rgba(15,23,42,0.12)] ring-1 ring-slate-200">
          {groups.filter(({ id }) => id !== 'my-info').map(({ id, label, icon, items }) => {
            const Icon = icon ?? items[0].icon
            const active = group.id === id
            return (
              <button key={id} type="button" onClick={() => onSelect(items[0].id)} aria-current={active ? 'page' : undefined}
                className={cx('flex min-w-0 flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-medium',
                  active ? 'bg-gold-100 text-gold-700' : 'text-slate-500')}>
                <Icon className="size-5" aria-hidden="true" />
                <span className="max-w-full truncate">{SHORT_LABEL[id] ?? label ?? items[0].label}</span>
              </button>
            )
          })}
        </div>
      </nav>

      {accountOpen && <AccountSheet workspace={workspace} onMyInfo={() => { setAccountOpen(false); onSelect('my-summary') }} onSignOut={onSignOut} onClose={() => setAccountOpen(false)} />}
    </div>
  )
}
