import { useEffect, useState } from 'react'
import { BadgeCheck, Download, Plus, Receipt, X } from 'lucide-react'
import { Alert, Badge, Button, Field, Input, inputClass } from '../../components/ui'
import { downloadCashAdvanceForm, downloadCashAdvanceReceipt, pesosInWords } from '../../lib/requestForms'
import { LIVE } from '../../lib/liveUpdates'
import { HEAD_OFFICE_BRANCH, cashAdvanceStatus, employeeApi, formatDate, peso, signRequest, workflowApi } from '../../lib/workflowApi'
import SignatureField from '../../components/SignaturePad'
import { Panel, Stat, useLoad } from './employeeUi'

// Full-screen approved receipt the employee shows the cashier. The live clock shows it is open
// now in the app, not an old screenshot.
function ReceiptView({ request, profile, onClose, onDownload, downloading }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    const onKey = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => { window.clearInterval(timer); window.removeEventListener('keydown', onKey) }
  }, [onClose])
  const time = now.toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Manila' })
  const detail = (label, value) => value ? (
    <div className="flex items-start justify-between gap-4 py-2">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="text-right text-sm font-semibold text-slate-900">{value}</dd>
    </div>
  ) : null

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 p-4" role="dialog" aria-modal="true" aria-labelledby="ca-receipt-title">
      <div className="mx-auto max-w-md overflow-hidden rounded-3xl bg-white shadow-xl">
        <div className="bg-emerald-600 px-5 py-5 text-center text-white">
          <BadgeCheck className="mx-auto size-10" aria-hidden="true" />
          <p id="ca-receipt-title" className="mt-1 text-xl font-bold tracking-wide">CASH ADVANCE APPROVED</p>
          <p className="text-xs opacity-90">Show this receipt to the cashier to receive the money</p>
        </div>
        <div className="px-5 py-4">
          <div className="rounded-2xl bg-emerald-50 p-4 text-center ring-1 ring-emerald-200">
            <p className="text-xs font-medium text-emerald-800">Amount to release</p>
            <p className="mt-1 text-3xl font-bold tracking-tight text-emerald-900">{peso(request.amount)}</p>
            <p className="mt-1 text-xs italic text-emerald-800">{pesosInWords(request.amount)}</p>
          </div>
          <dl className="mt-3 divide-y divide-slate-100">
            {detail('CA No.', request.ca_no)}
            {detail('Employee', request.employee_name ?? profile.name)}
            {detail('Employee code', request.employee_code ?? profile.employee_code)}
            {detail('Branch', request.branch_name ?? profile.branch_name)}
            {detail('Purpose', request.purpose)}
            {detail('Prepared by', request.prepared_by_name && `${request.prepared_by_name} · ${formatDate(request.prepared_at)}`)}
            {detail('Approved by', request.approved_by_name)}
            {detail('Approved on', formatDate(request.approved_at, { dateStyle: 'medium', timeStyle: 'short' }))}
          </dl>
          <p className="mt-3 flex items-center justify-center gap-2 rounded-2xl bg-slate-50 py-2 text-xs text-slate-600" aria-live="off">
            <span className="size-2 animate-pulse rounded-full bg-emerald-500" aria-hidden="true" />
            Live as of {time}
          </p>
          <div className="mt-4 flex gap-2">
            <Button tone="subtle" icon={Download} className="flex-1" loading={downloading} onClick={onDownload}>Download PDF</Button>
            <Button className="flex-1" onClick={onClose}>Close</Button>
          </div>
        </div>
      </div>
    </div>
  )
}

function RequestForm({ profile, requesterRole, onDone, onCancel }) {
  const [amount, setAmount] = useState('')
  const [purpose, setPurpose] = useState('')
  const [department, setDepartment] = useState(profile.position ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [signature, setSignature] = useState({ image: '', save: false })

  const submit = async (event) => {
    event.preventDefault()
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) return setError('Enter the amount you need.')
    if (!purpose.trim()) return setError('Write the purpose of the cash advance.')
    if (!signature.image) return setError('Sign in the box. Your signature is printed on the Cash Advance Form.')
    setBusy(true)
    setError('')
    try {
      const id = await employeeApi.submitCashAdvance({ amount: value, purpose: purpose.trim(), department: department.trim() })
      const warning = await signRequest('cash_advance', id, 'applicant', signature)
      if (warning) return setError(`Your request was sent. ${warning}`)
      onDone()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="Request a cash advance" action={<button type="button" onClick={onCancel} aria-label="Close" className="rounded-full p-1 text-slate-400"><X className="size-5" /></button>}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Amount (₱)" htmlFor="ca-amount">
          <Input id="ca-amount" type="number" inputMode="decimal" min="1" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" />
        </Field>
        <Field label="Purpose" htmlFor="ca-purpose">
          <textarea id="ca-purpose" rows={3} maxLength={2000} value={purpose} onChange={(event) => setPurpose(event.target.value)} className={inputClass} />
        </Field>
        <Field label="Department" htmlFor="ca-department" hint="Shown on the Cash Advance Form.">
          <Input id="ca-department" value={department} maxLength={100} onChange={(event) => setDepartment(event.target.value)} />
        </Field>
        <SignatureField onChange={setSignature} label="Your signature (employee)" />
        <p className="rounded-2xl bg-slate-50 p-3 text-xs text-slate-600">
          {profile.branch_name === HEAD_OFFICE_BRANCH
            ? 'Your request goes straight to the TAFI Admin for approval.'
            : requesterRole === 'store_manager' ? 'Your request goes straight to the Branch Admin for approval.'
              : requesterRole === 'branch_admin' ? 'Your request goes straight to the Store Manager for approval.'
                : 'Your Branch Admin prepares the request, then the Store Manager approves it.'} Once approved, the amount is deducted from your salary.
        </p>
        <Alert>{error}</Alert>
        <Button type="submit" loading={busy} className="w-full">Send request</Button>
      </form>
    </Panel>
  )
}

export default function EmployeeCashAdvance({ profile, requesterRole = 'employee' }) {
  const [showForm, setShowForm] = useState(false)
  const loans = useLoad(() => employeeApi.cashAdvances(), [], { live: [LIVE.cashAdvances] })
  const requests = useLoad(async () => (await workflowApi.listCashAdvances() ?? []).filter((row) => row.employee_id === profile.id), [profile.id], { live: [LIVE.cashAdvances] })
  const [actionError, setActionError] = useState('')
  const [busyId, setBusyId] = useState('')
  const [receiptId, setReceiptId] = useState('')
  const receiptRequest = (requests.data ?? []).find((request) => request.id === receiptId && request.status === 'approved')
  const downloadReceipt = (request) => run(`receipt-${request.id}`, async () =>
    downloadCashAdvanceReceipt(await workflowApi.getCashAdvanceForm(request.id)))

  const balance = (loans.data ?? []).reduce((sum, loan) => sum + Number(loan.balance), 0)
  const hasOpen = (requests.data ?? []).some((request) => ['pending', 'prepared'].includes(request.status))

  const run = async (id, task) => {
    setBusyId(id)
    setActionError('')
    try {
      await task()
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="space-y-4">
      <Stat tone="dark" label="Cash advance balance" value={loans.loading ? '…' : peso(balance)} hint="deducted from your salary every payroll" />

      {showForm ? (
        <RequestForm profile={profile} requesterRole={requesterRole} onCancel={() => setShowForm(false)} onDone={() => { setShowForm(false); requests.reload() }} />
      ) : (
        <Button icon={Plus} className="w-full" disabled={hasOpen} onClick={() => setShowForm(true)}>
          {hasOpen ? 'A request is waiting for approval' : 'Request a cash advance'}
        </Button>
      )}

      <Alert>{actionError || requests.error || loans.error}</Alert>

      <Panel title="My requests">
        {requests.loading ? <p className="text-sm text-slate-500">Loading…</p>
          : !requests.data?.length ? <p className="text-sm text-slate-500">No cash advance requests yet.</p>
            : (
              <ul className="space-y-3">
                {requests.data.map((request) => {
                  const status = cashAdvanceStatus(request)
                  return (
                    <li key={request.id} className="rounded-2xl bg-slate-50 p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-base font-semibold text-slate-900">{peso(request.amount)}</p>
                          <p className="text-xs text-slate-500">{request.ca_no} · {formatDate(request.advance_date)}</p>
                        </div>
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </div>
                      <p className="mt-2 text-sm text-slate-600">{request.purpose}</p>
                      <div className="mt-2 space-y-0.5 text-xs text-slate-500">
                        {request.prepared_by_name && <p>Prepared by {request.prepared_by_name} · {formatDate(request.prepared_at)}</p>}
                        {request.approved_by_name && <p>Approved by {request.approved_by_name} · {formatDate(request.approved_at)}</p>}
                        {request.status === 'rejected' && <p className="text-rose-600">Denied by {request.rejected_by_name}: {request.rejection_reason}</p>}
                        {request.status === 'approved' && <p>Balance left: <strong className="text-slate-700">{peso(request.loan_balance)}</strong></p>}
                      </div>
                      {request.status === 'approved' && (
                        <div className="mt-3 flex gap-2">
                          <Button icon={Receipt} className="flex-1 px-3 py-2 text-xs" onClick={() => setReceiptId(request.id)}>
                            Show receipt
                          </Button>
                          <Button tone="subtle" icon={Download} className="flex-1 px-3 py-2 text-xs" loading={busyId === `receipt-${request.id}`}
                            onClick={() => downloadReceipt(request)}>
                            Download receipt
                          </Button>
                        </div>
                      )}
                      <div className="mt-2 flex gap-2">
                        <Button tone="subtle" icon={Download} className="flex-1 px-3 py-2 text-xs" loading={busyId === `pdf-${request.id}`}
                          onClick={() => run(`pdf-${request.id}`, async () => downloadCashAdvanceForm(await workflowApi.getCashAdvanceForm(request.id)))}>
                          CA form
                        </Button>
                        {['pending', 'prepared'].includes(request.status) && (
                          <Button tone="ghost" className="px-3 py-2 text-xs text-rose-600" loading={busyId === request.id}
                            onClick={() => run(request.id, async () => {
                              if (!window.confirm('Cancel this cash advance request?')) return
                              await workflowApi.cashAdvanceAction(request.id, 'cancel')
                              requests.reload()
                            })}>
                            Cancel
                          </Button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
      </Panel>

      {receiptRequest && (
        <ReceiptView
          request={receiptRequest}
          profile={profile}
          onClose={() => setReceiptId('')}
          onDownload={() => downloadReceipt(receiptRequest)}
          downloading={busyId === `receipt-${receiptRequest.id}`}
        />
      )}

      <Panel title="Deduction history">
        {loans.loading ? <p className="text-sm text-slate-500">Loading…</p>
          : !loans.data?.length ? <p className="text-sm text-slate-500">No cash advances on record.</p>
            : (
              <ul className="space-y-3">
                {loans.data.map((loan) => (
                  <li key={loan.loan_id} className="rounded-2xl ring-1 ring-slate-200">
                    <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{peso(loan.advance_amount)}</p>
                        <p className="text-xs text-slate-500">{loan.ca_no ? `${loan.ca_no} · ` : ''}released {formatDate(loan.advance_date)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-500">Balance</p>
                        <p className={`text-sm font-semibold ${Number(loan.balance) > 0 ? 'text-amber-700' : 'text-emerald-600'}`}>{Number(loan.balance) > 0 ? peso(loan.balance) : 'Fully paid'}</p>
                      </div>
                    </div>
                    {loan.payments?.length > 0 && (
                      <ul className="divide-y divide-slate-100 border-t border-slate-100 text-xs">
                        {loan.payments.map((payment) => (
                          <li key={payment.period_start} className="flex justify-between px-3 py-1.5 text-slate-600">
                            <span>{formatDate(payment.period_start)} – {formatDate(payment.period_end)}</span>
                            <span>− {peso(payment.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
      </Panel>
    </div>
  )
}
