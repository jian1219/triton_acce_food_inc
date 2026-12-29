import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ban, Download, Power, PowerOff, Printer, QrCode, RefreshCw, Search, X } from 'lucide-react'
import { Alert, Badge, Button, Card, EmptyState, Input, Select, cx } from '../../components/ui'
import { controlApi } from '../../lib/controlApi'
import { QR_APPS } from '../../components/QrSignIn'
import QRCode from 'qrcode'
import { downloadLoginQrPdf, nextTimeText } from './loginQrPdf'

// Super Admin > QR sign-in. Tick phone app accounts (every role in QR_APPS), make a QR sign-in
// code for each, and print them; each opens that account's phone app. A code works for a few hours (2 by default) and can be scanned any number of times until
// then: with the phone camera (opens <app path>?c=<code>) or the "Scan QR code" button on the
// app's sign-in screen (components/QrSignIn.jsx; migrations 20261218380000, 20261218390000 and
// 20261218400000). Codes are only shown right after they are made; the database keeps just a hash.

const VALIDITY = [
  { minutes: 60, label: '1 hour' },
  { minutes: 120, label: '2 hours' },
  { minutes: 240, label: '4 hours' },
  { minutes: 480, label: '8 hours' },
  { minutes: 0, label: 'No limit' },
]
// The database accepts 15 minutes to 24 hours, or 0 for no time limit (sa_create_login_codes).
// A code can be turned off and on again (sa_set_login_code_on, migration 20261226130000).
const MIN_MINUTES = 15
const MAX_MINUTES = 1440

const ROLE_LABEL = { employee: 'Employee', branch_admin: 'Branch Admin', store_manager: 'Store Manager', tafi_admin: 'TAFI Admin', accountant: 'Accountant', attendance_device: 'Attendance tablet' }
// Accounts that open payroll and the company's money: the page warns before a code without a time limit.
const OFFICE_ROLES = ['tafi_admin', 'accountant']

const shortTime = (value) => new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
// A code that is not cancelled or expired. It may still be turned off (paused_at).
const isActive = (code) => Boolean(code) && !code.revoked_at && (code.no_limit || new Date(code.expires_at) > new Date())
const isOn = (code) => isActive(code) && !code.paused_at
const untilText = (expiresAt) => (!expiresAt || expiresAt === 'infinity' ? 'it is turned off' : shortTime(expiresAt))
const uses = (code) => (code?.use_count ? ` · used ${code.use_count}×` : ' · not used yet')

function codeStatus(code) {
  if (!code) return { tone: 'slate', label: 'No code yet' }
  if (code.revoked_at) return { tone: 'slate', label: `Cancelled${uses(code)}` }
  if (!isActive(code)) return { tone: code.use_count ? 'green' : 'red', label: `Expired ${shortTime(code.expires_at)}${uses(code)}` }
  if (code.paused_at) return { tone: 'slate', label: `Turned off${uses(code)}` }
  if (code.no_limit) return { tone: 'green', label: `On · no time limit${uses(code)}` }
  return { tone: 'amber', label: `Works until ${shortTime(code.expires_at)}${uses(code)}` }
}

// The printable sheet: one card per account with its QR code.
function PrintSheet({ cards, onClose }) {
  const [images, setImages] = useState({})

  const [imageError, setImageError] = useState('')

  // qrcode is bundled with this page (not loaded later), so the codes always show even if a new
  // version of the site went live while the page was open. The codes cannot be shown again.
  useEffect(() => {
    let cancelled = false
    Promise.all(cards.map(async (card) => [
      card.code,
      await QRCode.toString(card.url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }),
    ]))
      .then((entries) => { if (!cancelled) setImages(Object.fromEntries(entries)) })
      .catch((err) => { if (!cancelled) setImageError(err?.message || 'Could not draw the QR codes.') })
    return () => { cancelled = true }
  }, [cards])

  const ready = Object.keys(images).length === cards.length
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pdfError, setPdfError] = useState('')

  const downloadPdf = async () => {
    setPdfBusy(true)
    setPdfError('')
    try {
      await downloadLoginQrPdf(cards, {
        appLabel: (card) => QR_APPS[card.role]?.label ?? 'App',
        expiryText: (card) => untilText(card.expiresAt),
      })
    } catch (err) {
      setPdfError(err?.message || 'Could not make the PDF.')
    } finally {
      setPdfBusy(false)
    }
  }

  return (
    <div className="qr-print-sheet fixed inset-0 z-[80] overflow-y-auto bg-slate-100">
      <div className="qr-print-toolbar sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-5 py-3 shadow-sm">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900">{cards.length} QR sign-in code{cards.length === 1 ? '' : 's'} ready to print</p>
          <p className="text-xs text-rose-600">Print or download them now: the codes cannot be shown again. Closing without saving means making new ones.</p>
          {pdfError && <p className="text-xs font-medium text-rose-700">{pdfError}</p>}
          {imageError && <p className="text-xs font-medium text-rose-700">{imageError}</p>}
        </div>
        <Button tone="subtle" icon={Download} onClick={downloadPdf} loading={pdfBusy} disabled={pdfBusy}>Download PDF</Button>
        <Button icon={Printer} onClick={() => window.print()} disabled={!ready}>{ready ? 'Print' : 'Preparing…'}</Button>
        <Button tone="subtle" icon={X} onClick={onClose}>Close</Button>
      </div>
      <div className="qr-print-grid mx-auto grid max-w-5xl grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <div key={card.code} className="qr-print-card flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Triton ACCE Food Inc. · {QR_APPS[card.role]?.label}</p>
            <p className="mt-2 text-base font-bold leading-tight text-slate-900">{card.name}</p>
            <p className="text-xs text-slate-500">{[card.employeeCode, card.branch].filter(Boolean).join(' · ')}</p>
            <div className="mt-3 size-44" aria-label={`QR code for ${card.name}`}
              // eslint-disable-next-line react/no-danger -- SVG made by the qrcode library from our own URL
              dangerouslySetInnerHTML={{ __html: images[card.code] ?? '' }} />
            <ol className="mt-3 space-y-0.5 text-left text-[11px] leading-snug text-slate-600">
              <li>1. Point the phone camera at this code and tap the link: you are signed in. (In the app, “Scan QR code” on the sign-in screen works too.)</li>
              <li>2. Install the app. <strong>Android (Chrome):</strong> tap the ⋮ menu at the top right → “Install app” or “Add to Home screen”.</li>
              <li className="pl-3"><strong>iPhone:</strong> tap Share → “Add to Home Screen”.</li>
              <li>3. {nextTimeText(card.role)}</li>
            </ol>
            <p className="mt-3 rounded-full bg-slate-100 px-3 py-1 text-[10px] font-medium text-slate-600">
              Scan as many times as needed until {untilText(card.expiresAt)} · keep it private
            </p>
            <p className="mt-2 break-all text-xs font-semibold text-slate-800">Email: {card.email || '—'}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function LoginQrCodes({ accounts, employees, branches }) {
  const [codes, setCodes] = useState({})
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [branchFilter, setBranchFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [preset, setPreset] = useState('120') // a VALIDITY minutes value, or 'custom'
  const [customAmount, setCustomAmount] = useState('3')
  const [customUnit, setCustomUnit] = useState('hours')
  const minutes = preset === 'custom'
    ? Math.round(Number(customAmount) * (customUnit === 'hours' ? 60 : 1))
    : Number(preset)
  const minutesOk = Number.isFinite(minutes) && (minutes === 0 || (minutes >= MIN_MINUTES && minutes <= MAX_MINUTES))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [sheet, setSheet] = useState(null)

  // Load the PDF library when the page opens, so "Download PDF" still works after a new version
  // of the site goes live while this page is open.
  useEffect(() => { import('jspdf').catch(() => {}) }, [])

  const loadCodes = useCallback(() => {
    controlApi.listLoginCodes()
      .then((rows) => setCodes(Object.fromEntries((rows ?? []).map((row) => [row.auth_user_id, row]))))
      .catch((err) => setLoadError(err.message))
  }, [])
  useEffect(loadCodes, [loadCodes])

  const employeeByUser = useMemo(() => Object.fromEntries(
    (employees ?? []).filter((e) => e.account_user_id).map((e) => [e.account_user_id, e])
  ), [employees])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (accounts ?? [])
      .filter((a) => QR_APPS[a.role] && (!roleFilter || a.role === roleFilter))
      .map((a) => {
        const employee = employeeByUser[a.auth_user_id]
        return { ...a, employeeCode: employee?.employee_code, branchId: employee?.branch_id ?? a.branch_id, branch: employee?.branch_name ?? a.branch_name, code: codes[a.auth_user_id] }
      })
      .filter((a) => !branchFilter || a.branchId === branchFilter)
      .filter((a) => !q || `${a.full_name} ${a.email} ${a.employeeCode ?? ''} ${a.branch ?? ''}`.toLowerCase().includes(q))
      .filter((a) => statusFilter === 'all'
        || (statusFilter === 'none' && !isActive(a.code))
        || (statusFilter === 'waiting' && isOn(a.code))
        || (statusFilter === 'off' && isActive(a.code) && !isOn(a.code))
        || (statusFilter === 'used' && a.code?.use_count > 0))
      .sort((a, b) => (a.branch ?? '').localeCompare(b.branch ?? '') || a.full_name.localeCompare(b.full_name))
  }, [accounts, employeeByUser, codes, query, branchFilter, statusFilter, roleFilter])

  const selectable = rows.filter((r) => r.is_active)
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.auth_user_id))
  const toggle = (id) => setSelected((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const toggleAll = () => setSelected((current) => {
    const next = new Set(current)
    selectable.forEach((r) => (allSelected ? next.delete(r.auth_user_id) : next.add(r.auth_user_id)))
    return next
  })

  const chosen = rows.filter((r) => selected.has(r.auth_user_id) && r.is_active)
  const replacing = chosen.filter((r) => isActive(r.code)).length
  const officeNoLimit = minutes === 0 && chosen.some((r) => OFFICE_ROLES.includes(r.role))

  const generate = async () => {
    setError('')
    setNotice('')
    if (chosen.length === 0) return setError('Tick at least one account.')
    if (!minutesOk) return setError('A code can be valid for 15 minutes to 24 hours, or have no time limit.')
    setBusy(true)
    try {
      const made = await controlApi.createLoginCodes(chosen.map((r) => r.auth_user_id), minutes)
      const byUser = Object.fromEntries(rows.map((r) => [r.auth_user_id, r]))
      setSheet((made ?? []).map((m) => ({
        code: m.code,
        expiresAt: m.expires_at,
        role: byUser[m.auth_user_id]?.role,
        url: `${window.location.origin}${QR_APPS[byUser[m.auth_user_id]?.role]?.path ?? '/employee'}?c=${encodeURIComponent(m.code)}`,
        name: byUser[m.auth_user_id]?.full_name ?? '',
        email: byUser[m.auth_user_id]?.email ?? '',
        employeeCode: byUser[m.auth_user_id]?.employeeCode,
        branch: byUser[m.auth_user_id]?.branch,
      })).sort((a, b) => (a.branch ?? '').localeCompare(b.branch ?? '') || a.name.localeCompare(b.name)))
      setSelected(new Set())
      loadCodes()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const setOn = async (row, on) => {
    setError('')
    setNotice('')
    try {
      await controlApi.setLoginCodeOn(row.auth_user_id, on)
      setNotice(on ? `${row.full_name}'s code works again.` : `${row.full_name}'s code is turned off. Turn it on again any time.`)
      loadCodes()
    } catch (err) {
      setError(err.message)
    }
  }

  const revoke = async (row) => {
    setError('')
    setNotice('')
    try {
      await controlApi.revokeLoginCodes(row.auth_user_id)
      setNotice(`${row.full_name}'s code no longer works.`)
      loadCodes()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 font-semibold text-slate-900"><QrCode className="size-5 text-amber-500" /> QR sign-in</p>
            <p className="mt-1 text-sm text-slate-500">
              Tick accounts, then print their codes. A code signs that person into their phone app (Employee, Branch Admin, Store Manager, TAFI Admin or Accountant), or a branch's attendance tablet into /attendance, and can be scanned any number of times until it expires.
              Choose <strong>No limit</strong> for a code that never expires, and use the switch to turn a code off or on.
              Making a new code cancels the old one.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Valid for
              <Select value={preset} onChange={(event) => setPreset(event.target.value)} className="w-28">
                {VALIDITY.map((v) => <option key={v.minutes} value={String(v.minutes)}>{v.label}</option>)}
                <option value="custom">Custom…</option>
              </Select>
            </label>
            {preset === 'custom' && (
              <div className="flex items-center gap-2">
                <Input type="number" inputMode="decimal" min={customUnit === 'hours' ? 0.25 : MIN_MINUTES}
                  max={customUnit === 'hours' ? 24 : MAX_MINUTES} step={customUnit === 'hours' ? 0.5 : 5}
                  value={customAmount} onChange={(event) => setCustomAmount(event.target.value)}
                  className={cx('w-20', !minutesOk && 'border-rose-400')} aria-label="Custom validity amount" />
                <Select value={customUnit} onChange={(event) => setCustomUnit(event.target.value)} className="w-28" aria-label="Custom validity unit">
                  <option value="minutes">minutes</option>
                  <option value="hours">hours</option>
                </Select>
              </div>
            )}
            <Button icon={Printer} onClick={generate} loading={busy} disabled={busy || chosen.length === 0 || !minutesOk}>
              Make & print {chosen.length || ''} code{chosen.length === 1 ? '' : 's'}
            </Button>
          </div>
        </div>
        {preset === 'custom' && !minutesOk && <p className="mt-3 text-xs text-rose-600">Choose 15 minutes to 24 hours.</p>}
        {officeNoLimit && (
          <div className="mt-3"><Alert tone="amber">
            Anyone holding a TAFI Admin or Accountant card with no time limit can open payroll, sales and expenses. Keep the card
            locked away, and turn the code off here at once if it is lost.
          </Alert></div>
        )}
        {replacing > 0 && <p className="mt-3 text-xs text-amber-700">{replacing} of the ticked accounts already have a code that still works. It will stop working.</p>}
        {error && <div className="mt-3"><Alert>{error}</Alert></div>}
        {loadError && <div className="mt-3"><Alert>{loadError}</Alert></div>}
        {notice && <div className="mt-3"><Alert tone="green">{notice}</Alert></div>}
      </Card>

      <Card>
        <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <Input className="pl-9" placeholder="Search name, email, code or branch" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search accounts" />
          </div>
          <Select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} aria-label="App" className="sm:w-44">
            <option value="">All apps</option>
            {Object.entries(ROLE_LABEL).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
          </Select>
          <Select value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)} aria-label="Branch" className="sm:w-52">
            <option value="">All branches</option>
            {(branches ?? []).map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
          </Select>
          <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Code status" className="sm:w-52">
            <option value="all">Any code status</option>
            <option value="none">Needs a code</option>
            <option value="waiting">Code still works</option>
            <option value="off">Code turned off</option>
            <option value="used">Signed in with a code</option>
          </Select>
          <Button tone="ghost" icon={RefreshCw} onClick={loadCodes} aria-label="Refresh code status" />
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={QrCode} title="No accounts here">Create the person's account first (People &amp; access).</EmptyState>
        ) : (
          <ul className="divide-y divide-slate-100">
            <li className="flex items-center gap-3 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-600">
              <input type="checkbox" className="size-4 accent-slate-900" checked={allSelected} onChange={toggleAll} aria-label="Tick everyone shown" />
              <span className="flex-1">Account ({rows.length})</span>
              <span className="hidden w-64 sm:block">Code</span>
              <span className="w-24" />
            </li>
            {rows.map((row) => {
              const status = codeStatus(row.code)
              const waiting = isActive(row.code)
              return (
                <li key={row.auth_user_id} className={cx('flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center', !row.is_active && 'opacity-60')}>
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                    <input type="checkbox" className="size-4 shrink-0 accent-slate-900" checked={selected.has(row.auth_user_id)}
                      onChange={() => toggle(row.auth_user_id)} disabled={!row.is_active} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-900">{row.full_name}{!row.is_active && ' (disabled)'}</span>
                      <span className="block truncate text-xs text-slate-500">{[ROLE_LABEL[row.role], row.employeeCode, row.branch, row.email].filter(Boolean).join(' · ')}</span>
                    </span>
                  </label>
                  <div className="sm:w-64"><Badge tone={status.tone}>{status.label}</Badge></div>
                  <div className="flex w-24 items-center gap-1">
                    {waiting && (isOn(row.code) ? (
                      <Button tone="ghost" className="px-2" icon={PowerOff} title="Turn the code off (turn it on again any time)"
                        aria-label={`Turn off ${row.full_name}'s code`} onClick={() => setOn(row, false)} />
                    ) : (
                      <Button tone="ghost" className="px-2 text-emerald-700" icon={Power} title="Turn the code on again"
                        aria-label={`Turn on ${row.full_name}'s code`} onClick={() => setOn(row, true)} />
                    ))}
                    {waiting && (
                      <Button tone="ghost" className="px-2" icon={Ban} title="Cancel the code for good (lost or given to the wrong person)"
                        aria-label={`Cancel ${row.full_name}'s code`} onClick={() => revoke(row)} />
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {sheet && <PrintSheet cards={sheet} onClose={() => setSheet(null)} />}
    </div>
  )
}
