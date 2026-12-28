import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, LoaderCircle, ScanFace, Search, Send, Tablet, Trash2, X } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Input, Modal, Select, cx } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'

// Super Admin sends a face enrollment to a branch's attendance tablet. The tablet picks it up within
// about 10 seconds, shows an alert, and the employee taps Start to enroll in front of it.

const STATUS_TEXT = {
  pending: { label: 'Sent · waiting for the tablet', tone: 'amber' },
  claimed: { label: 'On the tablet · employee can start', tone: 'blue' },
  completed: { label: 'Enrolled', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
  expired: { label: 'Expired (not done within 10 minutes)', tone: 'slate' },
}

const when = (value) => (value ? new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '')

function PhotoThumb({ src, label, onOpen }) {
  if (!src) return null
  return (
    <button type="button" onClick={onOpen} title={`${label} · tap to enlarge`}
      className="h-14 w-11 shrink-0 overflow-hidden rounded-xl ring-1 ring-slate-200 transition hover:ring-amber-400">
      <img src={src} alt={label} className="size-full object-cover" loading="lazy" />
    </button>
  )
}

const lookText = (count) => (count === 0 ? 'Not enrolled' : count === 1 ? 'Enrolled · 1 look' : 'Enrolled · 2 looks')

export default function RemoteEnrollment({ branches }) {
  const [branchId, setBranchId] = useState('')
  const [employees, setEmployees] = useState({ loading: false, error: '', rows: [] })
  const [status, setStatus] = useState(null)
  const [query, setQuery] = useState('')
  const [pick, setPick] = useState(null) // employee about to be sent
  const [slot, setSlot] = useState('')
  const [consent, setConsent] = useState(false)
  const [sending, setSending] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [viewPhoto, setViewPhoto] = useState(null) // { src, title, description }
  const [removing, setRemoving] = useState(null) // employee whose enrollment is about to be deleted
  const [removeSlot, setRemoveSlot] = useState('')
  const [deleting, setDeleting] = useState(false)

  const loadEmployees = useCallback(async (id) => {
    if (!id) return
    setEmployees((s) => ({ ...s, loading: true, error: '' }))
    try {
      setEmployees({ loading: false, error: '', rows: (await controlApi.faceEnrollment(id)) ?? [] })
    } catch (err) {
      setEmployees({ loading: false, error: err.message, rows: [] })
    }
  }, [])

  useEffect(() => { loadEmployees(branchId) }, [branchId, loadEmployees])

  // Tablet online state and the latest request, refreshed every 4 seconds.
  useEffect(() => {
    if (!branchId) return undefined
    let active = true
    let lastStatus = null
    const tick = async () => {
      try {
        const row = (await controlApi.tabletEnrollmentStatus(branchId))?.[0] ?? null
        if (!active) return
        setStatus(row)
        if (lastStatus && lastStatus !== 'completed' && row?.status === 'completed') {
          setNotice(`${row.employee_name} is enrolled. They can now time in and out on the tablet.`)
          loadEmployees(branchId)
          // The enrollment photo arrives a few seconds after the face template.
          window.setTimeout(() => { if (active) loadEmployees(branchId) }, 12_000)
        }
        lastStatus = row?.status ?? null
      } catch (err) {
        if (active) setError(err.message)
      }
    }
    tick()
    const timer = window.setInterval(tick, 4000)
    return () => { active = false; window.clearInterval(timer) }
  }, [branchId, loadEmployees])

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return employees.rows.filter((e) => !q || `${e.employee_name} ${e.employee_code} ${e.employee_position ?? ''}`.toLowerCase().includes(q))
  }, [employees.rows, query])

  const openRequest = status && ['pending', 'claimed'].includes(status.status) ? status : null
  const online = status?.tablet_online === true

  const changeBranch = (id) => {
    setBranchId(id)
    setStatus(null)
    setError('')
    setNotice('')
    setEmployees({ loading: Boolean(id), error: '', rows: [] })
  }

  const openSend = (employee) => {
    setPick(employee)
    setSlot('')
    setConsent(false)
    setError('')
  }

  const send = async () => {
    setSending(true)
    setError('')
    setNotice('')
    try {
      await controlApi.requestFaceEnrollment(branchId, pick.employee_code, consent, slot ? Number(slot) : null)
      setNotice(`Sent to the tablet. ${pick.employee_name} should see an alert there within about 10 seconds and tap Start.`)
      setPick(null)
      setStatus((await controlApi.tabletEnrollmentStatus(branchId))?.[0] ?? null)
    } catch (err) {
      setError(err.message)
    } finally {
      setSending(false)
    }
  }

  const openRemove = (employee) => {
    setRemoving(employee)
    setRemoveSlot('')
    setError('')
  }

  const remove = async () => {
    setDeleting(true)
    setError('')
    setNotice('')
    try {
      const slot = removeSlot ? Number(removeSlot) : null
      const count = await controlApi.deleteFaceEnrollment(branchId, removing.employee_code, slot)
      setNotice(count
        ? `${removing.employee_name}: ${slot ? `look ${slot}` : 'all face enrollment'} deleted.${slot ? '' : ' They must be enrolled again before the tablet recognizes them.'}`
        : `${removing.employee_name} had nothing to delete.`)
      setRemoving(null)
      await loadEmployees(branchId)
    } catch (err) {
      setError(err.message)
    } finally {
      setDeleting(false)
    }
  }

  const cancel = async () => {
    if (!openRequest) return
    setCancelling(true)
    setError('')
    try {
      await controlApi.cancelFaceEnrollment(openRequest.request_id)
      setNotice('The enrollment request was cancelled.')
      setStatus((await controlApi.tabletEnrollmentStatus(branchId))?.[0] ?? null)
    } catch (err) {
      setError(err.message)
    } finally {
      setCancelling(false)
    }
  }

  const statusMeta = status?.status ? STATUS_TEXT[status.status] : null

  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
        <Select value={branchId} onChange={(e) => changeBranch(e.target.value)} className="lg:w-72" aria-label="Branch">
          <option value="">Choose a branch…</option>
          {branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
        </Select>
        {branchId && (
          <>
            <span className={cx('inline-flex items-center gap-2 text-sm font-medium', online ? 'text-emerald-700' : 'text-rose-600')}>
              <span className={cx('size-2 rounded-full', online ? 'bg-emerald-500' : 'bg-rose-500')} />
              <Tablet className="size-4" aria-hidden="true" />
              {status === null ? 'Checking tablet…' : online ? 'Tablet online' : 'Tablet offline'}
            </span>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search employee" className="pl-10" />
            </div>
          </>
        )}
      </Card>

      <p className="text-sm text-slate-500">
        Choose a branch and an employee, then send. The branch&apos;s attendance tablet must be open. It shows an alert within about
        10 seconds, and the employee taps <strong>Start</strong> and follows the steps on the tablet. At the end the tablet takes a clear
        enrollment photo, shown here next to the employee. A request expires after 10 minutes.
      </p>

      <Alert>{error || employees.error}</Alert>
      <Alert tone="green">{notice}</Alert>

      {branchId && status?.request_id && statusMeta && (
        <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <span className="grid size-10 place-items-center rounded-2xl bg-slate-900 text-amber-400">
            {openRequest ? <LoaderCircle className="size-5 animate-spin" /> : status.status === 'completed' ? <Check className="size-5" /> : <ScanFace className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-medium text-slate-900">
              Latest request: {status.employee_name} · {status.profile_slot === 2 ? 'Look 2' : 'Look 1'}
            </p>
            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
          </div>
          {openRequest && <Button tone="subtle" icon={X} loading={cancelling} onClick={cancel}>Cancel request</Button>}
        </Card>
      )}

      {!branchId ? (
        <Card><EmptyState icon={ScanFace} title="Choose a branch">Employees of the branch are listed here with their face enrollment.</EmptyState></Card>
      ) : employees.loading ? (
        <Card className="p-8 text-center text-sm text-slate-500">Loading employees…</Card>
      ) : list.length === 0 ? (
        <Card><EmptyState icon={ScanFace} title="No employees">{query ? 'No employee matches the search.' : 'This branch has no active employees.'}</EmptyState></Card>
      ) : (
        <Card>
          <ul className="divide-y divide-slate-100">
            {list.map((employee) => (
              <li key={employee.employee_code} className="flex flex-wrap items-center gap-3 sm:flex-nowrap px-5 py-3">
                {employee.photo_1 || employee.photo_2 ? (
                  <div className="flex gap-1.5">
                    <PhotoThumb src={employee.photo_1} label={`${employee.employee_name} · look 1`}
                      onOpen={() => setViewPhoto({ src: employee.photo_1, title: employee.employee_name, description: `Look 1 · enrolled ${when(employee.photo_1_at)}` })} />
                    <PhotoThumb src={employee.photo_2} label={`${employee.employee_name} · look 2`}
                      onOpen={() => setViewPhoto({ src: employee.photo_2, title: employee.employee_name, description: `Look 2 · enrolled ${when(employee.photo_2_at)}` })} />
                  </div>
                ) : (
                  <span className={cx('grid size-10 shrink-0 place-items-center rounded-2xl',
                    employee.profile_count ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500')}>
                    {employee.profile_count ? <Check className="size-5" /> : <ScanFace className="size-5" />}
                  </span>
                )}
                <div className="min-w-[11rem] flex-1 sm:min-w-0">
                  <p className="break-words font-medium text-slate-900">{employee.employee_name}</p>
                  <p className="truncate text-xs text-slate-500">{employee.employee_position || 'Employee'} · {employee.employee_code}</p>
                  <p className={cx('text-[11px] font-semibold', employee.profile_count ? 'text-emerald-600' : 'text-amber-600')}>{lookText(employee.profile_count)}</p>
                </div>
                <Button icon={Send} className="ml-auto text-xs" disabled={!online || Boolean(openRequest)}
                  title={!online ? 'The tablet is offline' : openRequest ? 'Another request is open' : 'Send to the tablet'}
                  onClick={() => openSend(employee)}>
                  {employee.profile_count ? 'Enroll again' : 'Enroll'}
                </Button>
                {employee.profile_count > 0 && (
                  <Button tone="ghost" icon={Trash2} className="px-2 text-rose-600 hover:bg-rose-50"
                    aria-label={`Delete face enrollment of ${employee.employee_name}`} title="Delete face enrollment"
                    onClick={() => openRemove(employee)} />
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Modal open={Boolean(removing)} onClose={() => setRemoving(null)}
        title={removing ? `Delete face enrollment of ${removing.employee_name}` : ''}
        description="Deletes the face template and enrollment photo. Attendance records and scan photos stay."
        footer={(
          <>
            <Button tone="subtle" onClick={() => setRemoving(null)}>Keep</Button>
            <Button tone="danger" icon={Trash2} loading={deleting} onClick={remove}>Delete</Button>
          </>
        )}>
        {removing && (
          <div className="space-y-4">
            <Alert>{error}</Alert>
            {removing.profile_count > 1 && (
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">What to delete</span>
                <Select value={removeSlot} onChange={(e) => setRemoveSlot(e.target.value)}>
                  <option value="">All looks (start over)</option>
                  <option value="1">Look 1 only</option>
                  <option value="2">Look 2 only</option>
                </Select>
              </label>
            )}
            <p className="text-sm text-slate-600">
              {removeSlot
                ? `The tablet will still recognize ${removing.employee_name} with the other look.`
                : `The tablet will no longer recognize ${removing.employee_name} until they are enrolled again. This cannot be undone.`}
            </p>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(viewPhoto)} onClose={() => setViewPhoto(null)} title={viewPhoto?.title ?? ''}
        description={viewPhoto?.description ?? ''} width="max-w-md">
        {viewPhoto && <img src={viewPhoto.src} alt={viewPhoto.title} className="mx-auto w-full max-w-xs rounded-2xl object-cover" />}
      </Modal>

      <Modal open={Boolean(pick)} onClose={() => setPick(null)} title={pick ? `Enroll ${pick.employee_name}` : ''}
        description="The request goes to this branch's attendance tablet."
        footer={(
          <>
            <Button tone="subtle" onClick={() => setPick(null)}>Back</Button>
            <Button icon={Send} loading={sending} disabled={!consent} onClick={send}>Send to tablet</Button>
          </>
        )}>
        {pick && (
          <div className="space-y-4">
            <Alert>{error}</Alert>
            {pick.profile_count > 0 && (
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">Which look</span>
                <Select value={slot} onChange={(e) => setSlot(e.target.value)}>
                  <option value="">{pick.profile_count === 1 ? 'Add look 2 (e.g. with glasses or makeup)' : 'Redo look 2'}</option>
                  <option value="1">Redo look 1 (everyday look)</option>
                  {pick.profile_count === 2 && <option value="2">Redo look 2</option>}
                </Select>
              </label>
            )}
            <label className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-slate-200">
              <input type="checkbox" className="mt-0.5 size-4 accent-amber-500" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>The employee agrees to face enrollment for attendance: a face template and one enrollment photo are saved.</span>
            </label>
          </div>
        )}
      </Modal>
    </div>
  )
}
