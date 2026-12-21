import { useCallback, useEffect, useState } from 'react'
import { Power, PowerOff, ScanFace } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin > Manager face enrollment: per branch, whether its Branch Admins and Store Managers
// may enroll employees' faces from their phone app (own branch only). Off by default; turning it
// off stops them at once. Migration 20261221120000_manager_face_enroll.

const when = (value) => (value
  ? new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : '')

export default function ManagerFaceEnroll() {
  const [rows, setRows] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(() => {
    controlApi.managerFaceEnroll()
      .then((data) => setRows(data ?? []))
      .catch((err) => setError(err.message))
  }, [])
  useEffect(load, [load])

  const save = async (branchIds, enabled, key) => {
    setError('')
    setNotice('')
    setBusy(key)
    try {
      await controlApi.saveManagerFaceEnroll(branchIds, enabled)
      const names = (rows ?? []).filter((r) => branchIds.includes(r.branch_id)).map((r) => r.branch_name)
      setNotice(`Face enrollment ${enabled ? 'turned on' : 'turned off'} for ${names.length > 3 ? `${names.length} branches` : names.join(', ')}.`)
      setSelected(new Set())
      load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const all = rows ?? []
  const allSelected = all.length > 0 && all.every((r) => selected.has(r.branch_id))
  const toggle = (id) => setSelected((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const chosen = [...selected]
  const onCount = all.filter((r) => r.enabled).length

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <p className="flex items-center gap-2 font-semibold text-slate-900"><ScanFace className="size-5 text-amber-500" /> Manager face enrollment</p>
        <p className="mt-1 text-sm text-slate-500">
          Choose the branches whose Branch Admins and Store Managers may enroll employees&apos; faces from their phone app.
          They only see their own branch&apos;s employees, and the faces go straight to that branch&apos;s attendance tablet.
          Turning a branch off removes the enroll screen from their app right away. Faces already enrolled stay.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button icon={Power} disabled={!chosen.length || Boolean(busy)} loading={busy === 'bulk-on'}
            onClick={() => save(chosen, true, 'bulk-on')}>Turn on for {chosen.length || ''} selected</Button>
          <Button tone="subtle" icon={PowerOff} disabled={!chosen.length || Boolean(busy)} loading={busy === 'bulk-off'}
            onClick={() => save(chosen, false, 'bulk-off')}>Turn off for selected</Button>
          <span className="text-xs text-slate-500">{onCount} of {all.length} branch{all.length === 1 ? '' : 'es'} on</span>
        </div>
        {error && <div className="mt-3"><Alert>{error}</Alert></div>}
        {notice && <div className="mt-3"><Alert tone="green">{notice}</Alert></div>}
      </Card>

      <Card>
        {rows === null ? <p className="p-6 text-sm text-slate-500">Loading…</p>
          : rows.length === 0 ? <EmptyState icon={ScanFace} title="No branches yet" />
            : (
              <ul className="divide-y divide-slate-100">
                <li className="flex items-center gap-3 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-600">
                  <input type="checkbox" className="size-4 accent-slate-900" checked={allSelected} aria-label="Select every branch"
                    onChange={() => setSelected(allSelected ? new Set() : new Set(all.map((r) => r.branch_id)))} />
                  <span className="flex-1">Branch</span>
                </li>
                {rows.map((row) => (
                  <li key={row.branch_id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input type="checkbox" className="size-4 shrink-0 accent-slate-900" checked={selected.has(row.branch_id)}
                        onChange={() => toggle(row.branch_id)} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-900">{row.branch_name}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {row.enrolled} of {row.employees} employees enrolled{row.updated_at ? ` · changed ${when(row.updated_at)}` : ''}
                        </span>
                      </span>
                    </label>
                    <Badge tone={row.enabled ? 'green' : 'slate'}>{row.enabled ? 'On · managers can enroll' : 'Off'}</Badge>
                    <Button tone={row.enabled ? 'subtle' : 'primary'} className="text-xs" icon={row.enabled ? PowerOff : Power}
                      disabled={Boolean(busy)} loading={busy === row.branch_id}
                      onClick={() => save([row.branch_id], !row.enabled, row.branch_id)}>
                      {row.enabled ? 'Turn off' : 'Turn on'}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
      </Card>
    </div>
  )
}
