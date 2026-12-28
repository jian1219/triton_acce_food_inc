import { useState } from 'react'
import { Lock, LockOpen } from 'lucide-react'
import { Alert, Badge, Button, Card, Select } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'
import { LIVE } from '../../lib/liveUpdates'
import { useLoad } from '../Employee_Account/employeeUi'

// Super Admin: Branch Admins cannot change an employee's assigned shift until their branch is
// unlocked here, for some hours. Migration 20261228180000_assigned_shift_lock.

const HOURS = [[1, '1 hour'], [4, '4 hours'], [24, '1 day'], [72, '3 days']]
const when = (value) => new Date(value).toLocaleString('en-PH', {
  timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
})
const useShiftLocks = () => useLoad(() => controlApi.shiftLocks(), [], { live: [LIVE.shiftLock, LIVE.shiftUnlockRequests] })

// Above every other Control Center page while a branch is waiting for an answer.
export function ShiftUnlockNotice({ onOpen }) {
  const locks = useShiftLocks()
  const waiting = (locks.data ?? []).filter((row) => row.request_id)
  if (!waiting.length) return null
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200" role="status">
      <Lock className="size-5 shrink-0" aria-hidden="true" />
      <p className="min-w-[14rem] flex-1">
        <strong>{waiting.map((row) => row.branch_name).join(', ')}</strong> {waiting.length === 1 ? 'asks' : 'ask'} to unlock assigned shifts.
      </p>
      <Button onClick={onOpen}>Review</Button>
    </div>
  )
}

export default function ShiftLockCard() {
  const locks = useShiftLocks()
  const [hours, setHours] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const run = async (row, task, message) => {
    setBusy(row.branch_id)
    setError('')
    setNotice('')
    try {
      await task()
      setNotice(message)
      locks.reload()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <Card className="p-5">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900"><Lock className="size-5 text-amber-500" aria-hidden="true" /> Assigned shift lock</h2>
      <p className="mt-1 text-sm text-slate-500">
        Branch Admins cannot change an employee&apos;s assigned shift until you unlock their branch. It locks again by itself when the time ends.
      </p>
      <div className="mt-3 space-y-2 empty:hidden">
        <Alert>{error || locks.error}</Alert>
        <Alert tone="green">{notice}</Alert>
      </div>
      <ul className="mt-3 divide-y divide-slate-100">
        {(locks.data ?? []).map((row) => {
          const chosen = hours[row.branch_id] ?? 24
          const label = HOURS.find(([value]) => value === chosen)?.[1]
          return (
            <li key={row.branch_id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-[14rem] flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                  {row.branch_name}
                  {row.unlocked_until ? <Badge tone="green">Unlocked until {when(row.unlocked_until)}</Badge> : <Badge>Locked</Badge>}
                  {row.request_id && <Badge tone="amber">Asks to unlock</Badge>}
                </p>
                {row.request_id && (
                  <p className="mt-1 break-words text-sm text-slate-600">{row.requested_name}, {when(row.requested_at)}: “{row.reason}”</p>
                )}
              </div>
              {row.unlocked_until ? (
                <Button tone="subtle" icon={Lock} loading={busy === row.branch_id} disabled={Boolean(busy)}
                  onClick={() => run(row, () => controlApi.setShiftLock(row.branch_id, 0), `${row.branch_name}: locked.`)}>Lock now</Button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-32">
                    <Select aria-label={`How long to unlock ${row.branch_name}`} value={chosen} disabled={Boolean(busy)}
                      onChange={(event) => setHours({ ...hours, [row.branch_id]: Number(event.target.value) })}>
                      {HOURS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </Select>
                  </div>
                  <Button tone={row.request_id ? 'primary' : 'subtle'} icon={LockOpen} loading={busy === row.branch_id} disabled={Boolean(busy)}
                    onClick={() => run(row, () => controlApi.setShiftLock(row.branch_id, chosen), `${row.branch_name}: unlocked for ${label}.`)}>Unlock</Button>
                  {row.request_id && (
                    <Button tone="ghost" disabled={Boolean(busy)}
                      onClick={() => run(row, () => controlApi.denyShiftUnlock(row.request_id), `${row.branch_name}: request not approved.`)}>Don&apos;t approve</Button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
