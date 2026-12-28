import { useState } from 'react'
import { ChevronDown, Plus, TabletSmartphone, Trash2, Wifi } from 'lucide-react'
import { Alert, Button, cx } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin > Phone attendance, per branch: phone face attendance opens only on the store WiFi.
// The attendance tablet's connection is accepted by itself, so a new address from the internet
// provider does not lock everyone out. Migration 20261228280000.

const address = (network) => network.replace(/\/32$/, '')
const when = (value) => new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
}).format(new Date(value))

export default function StoreWifi({ branchName, wifi, here, onChange }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tablet = wifi.follow_tablet ? wifi.tablet : null
  const known = wifi.accepted.length > 0 || Boolean(tablet)
  const hereAccepted = wifi.accepted.some((w) => w.network === here)

  const run = async (action) => {
    setError('')
    setBusy(true)
    try {
      await action()
      await onChange()
    } catch (err) {
      setError(err.message)
      setOpen(true)
    } finally {
      setBusy(false)
    }
  }
  const saveRule = (change) => run(() => controlApi.saveStoreWifiRule({
    branchId: wifi.branch_id, required: wifi.required, followTablet: wifi.follow_tablet, ...change,
  }))
  const setWifi = (network, accept) => run(() => controlApi.setStoreWifi({ branchId: wifi.branch_id, network, accept }))

  return (
    <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200/70">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
        <label className="flex min-w-40 flex-1 items-center gap-2 text-sm font-medium text-slate-800">
          <input type="checkbox" className="size-4 shrink-0 accent-slate-900" checked={wifi.required} disabled={busy}
            onChange={(e) => saveRule({ required: e.target.checked })} aria-label={`${branchName}: store WiFi only`} />
          <Wifi className="size-4 shrink-0 text-amber-500" aria-hidden="true" /> Store WiFi only
        </label>
        <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={`${branchName}: set the store WiFi`}
          className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:underline">
          Set the store WiFi <ChevronDown className={cx('size-3.5 transition', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>
      {error && <div className="px-3 pb-3"><Alert>{error}</Alert></div>}
      {wifi.required && !known && (
        <div className="px-3 pb-3"><Alert>No store WiFi is known now, so nobody can time in by phone. Add it below, or turn off Store WiFi only.</Alert></div>
      )}
      {open && (
        <div className="space-y-4 border-t border-slate-200/70 px-3 py-3 text-sm">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Accepted store WiFi</p>
            {!known && <p className="mt-1 text-slate-500">None yet.</p>}
            <ul className="mt-1 space-y-1.5">
              {tablet && (
                <li className="flex items-center gap-2 text-slate-800">
                  <TabletSmartphone className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span className="min-w-0 flex-1 break-all">{address(tablet.network)}
                    <span className="block text-xs text-slate-500">From the attendance tablet, last seen {when(tablet.last_seen_at)}</span>
                  </span>
                </li>
              )}
              {wifi.accepted.map((w) => (
                <li key={w.network} className="flex items-center gap-2 text-slate-800">
                  <Wifi className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span className="min-w-0 flex-1 break-all">{address(w.network)}
                    <span className="block text-xs text-slate-500">Added {when(w.added_at)}{w.network === here ? ' · you are on it now' : ''}</span>
                  </span>
                  <button type="button" disabled={busy} onClick={() => setWifi(w.network, false)} aria-label={`Remove ${address(w.network)}`}
                    className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-rose-600"><Trash2 className="size-4" /></button>
                </li>
              ))}
            </ul>
            <label className="mt-3 flex items-start gap-2 text-slate-700">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-slate-900" checked={wifi.follow_tablet} disabled={busy}
                onChange={(e) => saveRule({ followTablet: e.target.checked })} />
              <span>Accept the attendance tablet&apos;s WiFi by itself
                <span className="block text-xs text-slate-500">Keeps working when the internet provider changes the address. Keep the tablet on the store WiFi.</span>
              </span>
            </label>
          </div>
          <div>
            <Button tone="subtle" icon={Plus} disabled={busy || hereAccepted || !here} onClick={() => setWifi(null, true)}>
              {hereAccepted ? 'The WiFi you are on is added' : 'Add the WiFi I am on now'}
            </Button>
            <p className="mt-1 text-xs text-slate-500">Only press this while you are at {branchName} and on its WiFi.</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Phones that opened the app, last 7 days</p>
            {wifi.phones.length === 0 ? <p className="mt-1 text-slate-500">None yet.</p> : (
              <ul className="mt-1 divide-y divide-slate-200/70">
                {wifi.phones.map((p) => (
                  <li key={p.network} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1 text-slate-800">
                      {p.names.length} {p.names.length === 1 ? 'person' : 'people'}: {p.names.slice(0, 4).join(', ')}{p.names.length > 4 ? ' and more' : ''}
                      <span className="block break-all text-xs text-slate-500">{address(p.network)} · last {when(p.last_seen_at)}</span>
                    </span>
                    {p.accepted
                      ? <span className="shrink-0 text-xs font-medium text-emerald-700">Store WiFi</span>
                      : <Button tone="subtle" className="shrink-0 text-xs" disabled={busy} onClick={() => setWifi(p.network, true)}>This is the store</Button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
