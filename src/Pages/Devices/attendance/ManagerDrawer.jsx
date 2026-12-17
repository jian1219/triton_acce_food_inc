import { useEffect, useMemo, useState } from 'react'
import { Check, Fingerprint, KeyRound, Lock, LogOut, Plus, RefreshCw, ScanFace, Search, ShieldCheck, Trash2, Volume2, X, Zap } from 'lucide-react'
import { Alert, Button, Field, Input, PasswordInput, cx } from '../../../components/ui'
import { tabletApi } from './tabletApi'

const ROLE_NAME = { branch_admin: 'Branch Admin', store_manager: 'Store Manager', tafi_admin: 'TAFI Admin', super_admin: 'Super Admin' }

function Countdown({ expiresAt, onExpire }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const left = Math.max(0, new Date(expiresAt).getTime() - now)
  useEffect(() => { if (left === 0) onExpire() }, [left, onExpire])
  const minutes = Math.floor(left / 60000)
  const seconds = String(Math.floor((left % 60000) / 1000)).padStart(2, '0')
  return <span className="tabular-nums">{minutes}:{seconds}</span>
}

function UnlockForm({ token, onUnlocked }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await tabletApi.unlock(token, email, password)
      setPassword('')
      onUnlocked(result)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
        <p className="font-semibold">Manager only</p>
        <p className="mt-1 text-amber-800">
          Enrolling faces needs the Branch Admin or Store Manager of this branch (or TAFI Admin). Use your own email and
          password. The tablet locks itself again after 10 minutes without use.
        </p>
      </div>
      <Alert>{error}</Alert>
      <Field label="Your email" htmlFor="mgr-email">
        <Input id="mgr-email" type="email" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Your password" htmlFor="mgr-password">
        <PasswordInput id="mgr-password" autoComplete="off" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" tone="dark" icon={KeyRound} loading={busy} className="w-full py-3">Unlock</Button>
    </form>
  )
}

function EmployeeRow({ employee, busy, onEnroll, onRemove }) {
  const [confirming, setConfirming] = useState(false)
  const count = employee.profile_count
  const initials = employee.employee_name.replace(/,/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('')
  return (
    <li className="flex items-center gap-3 py-3">
      <span className={cx('grid size-11 shrink-0 place-items-center rounded-2xl text-sm font-bold',
        count ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500')}>
        {count ? <Check className="size-5" /> : initials}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900">{employee.employee_name}</p>
        <p className="truncate text-xs text-slate-500">
          {employee.employee_position || 'Employee'} · {employee.employee_code}
        </p>
        <p className={cx('mt-0.5 text-[11px] font-semibold', count ? 'text-emerald-600' : 'text-amber-600')}>
          {count === 0 ? 'Not enrolled' : count === 1 ? 'Enrolled · 1 look' : 'Enrolled · 2 looks'}
          {count > 0 && employee.learned_days > 0 && (
            <span className="font-medium text-violet-600"> · learning {employee.learned_days} day{employee.learned_days === 1 ? '' : 's'}</span>
          )}
        </p>
      </div>
      {confirming ? (
        <div className="flex items-center gap-1">
          <Button tone="danger" className="px-3 py-2 text-xs" loading={busy} onClick={() => onRemove(employee).finally(() => setConfirming(false))}>Remove</Button>
          <Button tone="ghost" className="px-2 py-2" icon={X} aria-label="Keep" onClick={() => setConfirming(false)} />
        </div>
      ) : (
        <div className="flex items-center gap-1">
          {count === 0 ? (
            <Button className="px-3 py-2 text-xs" icon={ScanFace} onClick={() => onEnroll(employee, 1)}>Enroll</Button>
          ) : (
            <>
              <Button tone="subtle" className="px-3 py-2 text-xs" icon={RefreshCw} onClick={() => onEnroll(employee, 1)}>Redo</Button>
              {count < 2 && (
                <Button tone="subtle" className="px-2.5 py-2 text-xs" icon={Plus} title="Add a second look (e.g. with makeup or glasses)" onClick={() => onEnroll(employee, 2)}>Look 2</Button>
              )}
              <Button tone="ghost" className="px-2 py-2 text-rose-600 hover:bg-rose-50" icon={Trash2} aria-label={`Remove face of ${employee.employee_name}`} onClick={() => setConfirming(true)} />
            </>
          )}
        </div>
      )}
    </li>
  )
}

export default function ManagerDrawer({
  open, token, unlock, roster, settings, onSettings, onUnlocked, onLock, onClose, onEnroll, onRosterChanged, onSignOut,
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('todo')
  const [busyCode, setBusyCode] = useState('')
  const [error, setError] = useState('')

  const enrolled = roster.filter((e) => e.profile_count > 0).length
  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return roster
      .filter((e) => filter === 'all' || (filter === 'todo' ? e.profile_count === 0 : e.profile_count > 0))
      .filter((e) => !q || `${e.employee_name} ${e.employee_code} ${e.employee_position ?? ''}`.toLowerCase().includes(q))
  }, [roster, query, filter])

  if (!open) return null

  const remove = async (employee) => {
    setBusyCode(employee.employee_code)
    setError('')
    try {
      await tabletApi.deleteFace(token, unlock.token, employee.employee_code)
      onUnlocked({ ...unlock, expires_at: new Date(Date.now() + 10 * 60000).toISOString() })
      await onRosterChanged()
    } catch (err) {
      setError(err.message)
      if (/unlock/i.test(err.message)) onLock()
    } finally {
      setBusyCode('')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Manager">
      <button type="button" className="flex-1 cursor-default" aria-label="Close" onClick={onClose} />
      <aside className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
        <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
          <span className="grid size-10 place-items-center rounded-2xl bg-slate-900 text-amber-400"><ShieldCheck className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-slate-900">Manager</h2>
            {unlock ? (
              <p className="truncate text-xs text-slate-500">
                {unlock.name} · {ROLE_NAME[unlock.role] ?? unlock.role} · locks in <Countdown expiresAt={unlock.expires_at} onExpire={onLock} />
              </p>
            ) : <p className="text-xs text-slate-500">Face enrollment and tablet settings</p>}
          </div>
          {unlock && <Button tone="subtle" icon={Lock} className="text-xs" onClick={onLock}>Lock</Button>}
          <Button tone="ghost" icon={X} aria-label="Close" onClick={onClose} />
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {!unlock ? (
            <UnlockForm token={token} onUnlocked={onUnlocked} />
          ) : (
            <div className="space-y-6">
              <section>
                <div className="flex items-end justify-between">
                  <div>
                    <h3 className="font-semibold text-slate-900">Employee faces</h3>
                    <p className="text-xs text-slate-500">{enrolled} of {roster.length} enrolled</p>
                  </div>
                  <div className="h-2 w-32 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${roster.length ? (enrolled / roster.length) * 100 : 0}%` }} />
                  </div>
                </div>
                <div className="mt-3 flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                    <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or code" className="pl-9" aria-label="Search employees" />
                  </div>
                </div>
                <div className="mt-2 flex gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
                  {[['todo', `Not enrolled (${roster.length - enrolled})`], ['done', `Enrolled (${enrolled})`], ['all', 'All']].map(([id, label]) => (
                    <button key={id} type="button" onClick={() => setFilter(id)}
                      className={cx('flex-1 rounded-lg px-2 py-2 transition', filter === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}>
                      {label}
                    </button>
                  ))}
                </div>
                <div className="mt-2"><Alert>{error}</Alert></div>
                {list.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-500">
                    {filter === 'todo' && !query ? 'Everyone is enrolled. 🎉' : 'No employees match.'}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {list.map((employee) => (
                      <EmployeeRow key={employee.employee_code} employee={employee} busy={busyCode === employee.employee_code}
                        onEnroll={onEnroll} onRemove={remove} />
                    ))}
                  </ul>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="font-semibold text-slate-900">Tablet</h3>
                <label className="flex items-center gap-3 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
                  <Zap className="size-5 text-amber-600" />
                  <span className="flex-1">
                    <span className="block text-sm font-semibold text-slate-900">Hands-free scanning</span>
                    <span className="block text-xs text-slate-500">Records time in / out as soon as a known face looks at the camera. Off = employees tap “Scan”.</span>
                  </span>
                  <input type="checkbox" className="size-5 accent-amber-500" checked={settings.autoScan}
                    onChange={(e) => onSettings({ ...settings, autoScan: e.target.checked })} />
                </label>
                <label className="flex items-center gap-3 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
                  <Volume2 className="size-5 text-amber-600" />
                  <span className="flex-1">
                    <span className="block text-sm font-semibold text-slate-900">Sound</span>
                    <span className="block text-xs text-slate-500">Beep when a scan is saved or refused.</span>
                  </span>
                  <input type="checkbox" className="size-5 accent-amber-500" checked={settings.sound}
                    onChange={(e) => onSettings({ ...settings, sound: e.target.checked })} />
                </label>
                <p className="flex gap-2 px-1 text-xs text-slate-500">
                  <Fingerprint className="mt-0.5 size-4 shrink-0" />
                  A face template (numbers) and one enrollment photo are saved; recognition uses only the template. Each employee can have 2 looks, for example with and without glasses.
                  The tablet also learns each employee's recent look from their first sure scan of the day (last 7 days). “Redo” starts the learning over.
                </p>
                <Button tone="subtle" icon={LogOut} className="w-full py-3" onClick={onSignOut}>Sign out this tablet</Button>
              </section>
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}
