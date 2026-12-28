import { useCallback, useEffect, useState } from 'react'
import { Copy, Save, Smartphone } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Input } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'
import StoreWifi from './Store_Wifi'

// Super Admin > Phone attendance: per branch, whether employees, Branch Admins and Store Managers
// may time in and out with their face in their phone app, and the hours it works (Manila time).
// For days when the branch's attendance tablet is not used. Migration 20261219120000.

const hhmm = (value) => (value ?? '').slice(0, 5)
const clock = (value) => {
  const [h, m] = hhmm(value).split(':').map(Number)
  if (!Number.isFinite(h)) return ''
  return new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, h, m))
}
const manilaNow = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())

function BranchRow({ row, wifi, here, onWifiChange, onSaved, onCopyToAll }) {
  const [form, setForm] = useState({ enabled: row.enabled, start: hhmm(row.start_time), end: hhmm(row.end_time) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = form.enabled !== row.enabled || form.start !== hhmm(row.start_time) || form.end !== hhmm(row.end_time)
  const now = manilaNow()
  const openNow = row.enabled && now >= hhmm(row.start_time) && now <= hhmm(row.end_time)

  const save = async (next = form) => {
    setError('')
    if (!next.start || !next.end || next.start >= next.end) return setError('The start time must be before the end time.')
    setBusy(true)
    try {
      await controlApi.savePhoneAttendance({ branchId: row.branch_id, enabled: next.enabled, startTime: next.start, endTime: next.end })
      onSaved(`${row.branch_name}: phone face attendance ${next.enabled ? `on, ${clock(next.start)} to ${clock(next.end)}` : 'off'}.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="space-y-3 px-4 py-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-900">{row.branch_name}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {row.enabled
              ? <Badge tone={openNow ? 'green' : 'amber'}>{openNow ? 'Open now' : 'Closed now'} · {clock(row.start_time)} – {clock(row.end_time)}</Badge>
              : <Badge tone="slate">Off</Badge>}
            {wifi?.required && <Badge tone="green">Store WiFi only</Badge>}
            {row.phone_scans_today > 0 && <Badge tone="blue">{row.phone_scans_today} phone scan{row.phone_scans_today === 1 ? '' : 's'} today</Badge>}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" className="size-4 accent-slate-900" checked={form.enabled}
            onChange={(e) => {
              const next = { ...form, enabled: e.target.checked }
              setForm(next)
              save(next)
            }} disabled={busy} />
          On
        </label>
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <span>From</span>
          <Input type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} className="w-32" aria-label={`${row.branch_name} start time`} />
          <span>to</span>
          <Input type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} className="w-32" aria-label={`${row.branch_name} end time`} />
        </div>
        <div className="flex gap-2">
          <Button icon={Save} onClick={() => save()} loading={busy} disabled={busy || !changed}>Save</Button>
          <Button tone="ghost" icon={Copy} title="Use these hours for every branch" aria-label="Use these hours for every branch"
            onClick={() => onCopyToAll(form)} disabled={busy} />
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
      {wifi && <StoreWifi branchName={row.branch_name} wifi={wifi} here={here} onChange={onWifiChange} />}
    </li>
  )
}

export default function PhoneAttendance() {
  const [rows, setRows] = useState(null)
  const [wifi, setWifi] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [version, setVersion] = useState(0)

  const load = useCallback(() => {
    controlApi.phoneAttendance()
      .then((data) => { setRows(data ?? []); setVersion((v) => v + 1) })
      .catch((err) => setError(err.message))
  }, [])
  useEffect(load, [load])
  const loadWifi = useCallback(
    () => controlApi.storeWifi().then(setWifi).catch((err) => setError(err.message)),
    [],
  )
  useEffect(() => { loadWifi() }, [loadWifi])

  const onSaved = (text) => {
    setNotice(text)
    load()
  }

  const copyToAll = async (form) => {
    setError('')
    setNotice('')
    if (!form.start || !form.end || form.start >= form.end) return setError('The start time must be before the end time.')
    try {
      for (const row of rows) {
        await controlApi.savePhoneAttendance({ branchId: row.branch_id, enabled: form.enabled, startTime: form.start, endTime: form.end })
      }
      onSaved(`Every branch: phone face attendance ${form.enabled ? `on, ${clock(form.start)} to ${clock(form.end)}` : 'off'}.`)
    } catch (err) {
      setError(err.message)
      load()
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <p className="flex items-center gap-2 font-semibold text-slate-900"><Smartphone className="size-5 text-amber-500" /> Phone face attendance</p>
        <p className="mt-1 text-sm text-slate-500">
          For days when a branch&apos;s attendance tablet is not used. While it is on, employees, Branch Admins and Store Managers
          can time in and out with their face in their phone app, only between the hours set here (Manila time). The face must match
          the one enrolled on the tablet. Each scan keeps a photo in Attendance scans, marked Phone. Shift and late rules are the same as the tablet.
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Turn on <strong>Store WiFi only</strong> to stop people from timing in away from the store. Phones do not tell a website the
          name of their WiFi, so the store WiFi is known by its internet address: phones on the same WiFi share one, and mobile data has another.
        </p>
        {error && <div className="mt-3"><Alert>{error}</Alert></div>}
        {notice && <div className="mt-3"><Alert tone="green">{notice}</Alert></div>}
      </Card>
      <Card>
        {rows === null ? <p className="p-6 text-sm text-slate-500">Loading…</p>
          : rows.length === 0 ? <EmptyState icon={Smartphone} title="No branches yet" />
            : (
              <ul className="divide-y divide-slate-100">
                {rows.map((row) => <BranchRow key={`${row.branch_id}-${version}`} row={row}
                  wifi={wifi?.branches.find((w) => w.branch_id === row.branch_id)} here={wifi?.here} onWifiChange={loadWifi} onSaved={onSaved} onCopyToAll={copyToAll} />)}
              </ul>
            )}
      </Card>
    </div>
  )
}
