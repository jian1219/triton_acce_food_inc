import { useEffect, useMemo, useState } from 'react'
import { Check, CheckCircle2, Copy, Search, Users, XCircle } from 'lucide-react'
import { Alert, Badge, Button, Field, Input, Modal, PasswordInput, Select, cx } from '../../components/ui'
import { controlApi, passwordProblem } from '../../lib/controlApi'

// Super Admin > Accounts > "Add many employees": tick the employees who need an employee app
// account, type the email domain (e.g. example.com) and one starting password, and the accounts are
// created one after another through the same sa_create_account check as "Add employee".
// Emails are made from each name (names are stored "SURNAME, GIVEN NAMES") and can be edited per row.

const FORMATS = [
  { id: 'first.last', label: 'firstname.lastname', make: (first, last) => `${first}.${last}` },
  { id: 'firstlast', label: 'firstnamelastname', make: (first, last) => `${first}${last}` },
  { id: 'last.first', label: 'lastname.firstname', make: (first, last) => `${last}.${first}` },
  { id: 'f.last', label: 'first initial + lastname', make: (first, last) => `${first.slice(0, 1)}${last}` },
]

const clean = (text) => (text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ñ/g, 'n').replace(/[^a-z0-9]/g, '')

// "SABATE, ANTHONY CAMPILAN" -> { first: 'anthony', last: 'sabate' }; "Juan Dela Cruz" -> juan / cruz.
function nameParts(name) {
  const text = (name ?? '').trim()
  if (text.includes(',')) {
    const [surname, given = ''] = text.split(',')
    return { first: clean(given.trim().split(/\s+/)[0]), last: clean(surname) }
  }
  const words = text.split(/\s+/).filter(Boolean)
  return { first: clean(words[0]), last: clean(words.length > 1 ? words[words.length - 1] : '') }
}

const cleanDomain = (value) => value.trim().replace(/^@+/, '').toLowerCase()

export default function BulkEmployeeAccounts({ open, onClose, onDone, branches, existingEmails }) {
  const [employees, setEmployees] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [domain, setDomain] = useState('')
  const [format, setFormat] = useState('first.last')
  const [password, setPassword] = useState('')
  const [branchFilter, setBranchFilter] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [edited, setEdited] = useState({})
  const [results, setResults] = useState({})
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return
    setEmployees(null)
    setLoadError('')
    setSelected(new Set())
    setEdited({})
    setResults({})
    setProgress(null)
    setError('')
    controlApi.listEmployees()
      .then((rows) => setEmployees(rows.filter((e) => !e.account_user_id && e.employment_status === 'active')))
      .catch((err) => setLoadError(err.message))
  }, [open])

  const domainValue = cleanDomain(domain)

  // Suggested email for everyone without an account, unique against existing accounts and each other.
  const suggested = useMemo(() => {
    const taken = new Set((existingEmails ?? []).map((email) => email.toLowerCase()))
    const make = FORMATS.find((f) => f.id === format)?.make ?? FORMATS[0].make
    const out = {}
    for (const employee of employees ?? []) {
      const { first, last } = nameParts(employee.employee_name)
      const base = (first && last ? make(first, last) : first || last || clean(employee.employee_code)) || 'employee'
      let local = base
      for (let n = 2; domainValue && taken.has(`${local}@${domainValue}`); n += 1) local = `${base}${n}`
      out[employee.employee_id] = domainValue ? `${local}@${domainValue}` : `${local}@…`
      if (domainValue) taken.add(out[employee.employee_id])
    }
    return out
  }, [employees, format, domainValue, existingEmails])

  const emailFor = (id) => edited[id] ?? suggested[id] ?? ''

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (employees ?? [])
      .filter((e) => !branchFilter || e.branch_id === branchFilter)
      .filter((e) => !q || `${e.employee_name} ${e.employee_code ?? ''} ${e.branch_name ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => (a.branch_name ?? '').localeCompare(b.branch_name ?? '') || a.employee_name.localeCompare(b.employee_name))
  }, [employees, branchFilter, query])

  const pending = shown.filter((e) => results[e.employee_id]?.status !== 'ok')
  const allShownSelected = pending.length > 0 && pending.every((e) => selected.has(e.employee_id))
  const toggle = (id) => setSelected((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const toggleAll = () => setSelected((current) => {
    const next = new Set(current)
    pending.forEach((e) => (allShownSelected ? next.delete(e.employee_id) : next.add(e.employee_id)))
    return next
  })

  const chosen = (employees ?? []).filter((e) => selected.has(e.employee_id) && results[e.employee_id]?.status !== 'ok')
  const created = (employees ?? []).filter((e) => results[e.employee_id]?.status === 'ok')

  const run = async () => {
    setError('')
    if (!domainValue || !/^[^@\s]+\.[^@\s]+$/.test(domainValue)) return setError('Type the email domain, for example example.com.')
    const problem = passwordProblem(password)
    if (problem) return setError(`Starting password: ${problem}`)
    if (chosen.length === 0) return setError('Tick at least one employee.')
    const emails = chosen.map((e) => emailFor(e.employee_id).trim().toLowerCase())
    if (new Set(emails).size !== emails.length) return setError('Two ticked employees have the same email. Edit one of them.')

    setRunning(true)
    setProgress({ done: 0, total: chosen.length })
    for (const [index, employee] of chosen.entries()) {
      try {
        await controlApi.createAccount({
          role: 'employee',
          fullName: employee.employee_name,
          email: emails[index],
          password,
          employeeId: employee.employee_id,
        })
        setResults((current) => ({ ...current, [employee.employee_id]: { status: 'ok', email: emails[index] } }))
        setSelected((current) => {
          const next = new Set(current)
          next.delete(employee.employee_id)
          return next
        })
      } catch (err) {
        setResults((current) => ({ ...current, [employee.employee_id]: { status: 'error', message: err.message } }))
      }
      setProgress({ done: index + 1, total: chosen.length })
    }
    setRunning(false)
  }

  const copyList = async () => {
    const lines = created.map((e) => `${e.employee_name}\t${results[e.employee_id].email}`)
    const text = [`Employee app: ${window.location.origin}/employee`, `Starting password: ${password}`, '', ...lines].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setError('Copying was blocked by the browser. Select the list and copy it by hand.')
    }
  }

  const close = () => {
    if (running) return
    if (created.length) onDone?.(`${created.length} employee account${created.length === 1 ? '' : 's'} created.`)
    onClose()
  }

  const failed = Object.values(results).filter((r) => r.status === 'error').length

  return (
    <Modal
      open={open}
      onClose={close}
      width="max-w-4xl"
      title="Add many employee accounts"
      description="Tick who gets an employee app account. Emails are made from their names, and everyone starts with the same password."
      footer={(
        <>
          {created.length > 0 && (
            <Button tone="subtle" icon={copied ? Check : Copy} onClick={copyList} disabled={running}>
              {copied ? 'Copied' : `Copy sign-in list (${created.length})`}
            </Button>
          )}
          <Button tone="ghost" onClick={close} disabled={running}>{created.length ? 'Done' : 'Cancel'}</Button>
          <Button icon={Users} onClick={run} loading={running} disabled={running || chosen.length === 0}>
            {running && progress ? `Creating ${progress.done} of ${progress.total}…` : `Create ${chosen.length} account${chosen.length === 1 ? '' : 's'}`}
          </Button>
        </>
      )}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Email domain" htmlFor="bulk-domain" hint="Added after each name.">
          <div className="flex items-center rounded-xl bg-white shadow-sm ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-gold-400">
            <span className="pl-3 text-sm text-slate-400">@</span>
            <input id="bulk-domain" value={domain} onChange={(event) => setDomain(event.target.value.replace(/^\s*@+/, ''))} placeholder="example.com"
              className="w-full rounded-xl bg-transparent py-2.5 pl-1 pr-3.5 text-sm text-slate-900 outline-none placeholder:text-slate-400" autoComplete="off" disabled={running} />
          </div>
        </Field>
        <Field label="Email made from the name" htmlFor="bulk-format" hint={`e.g. SABATE, ANTHONY → ${FORMATS.find((f) => f.id === format).make('anthony', 'sabate')}`}>
          <Select id="bulk-format" value={format} onChange={(event) => { setFormat(event.target.value); setEdited({}) }} disabled={running}>
            {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </Select>
        </Field>
        <Field label="Starting password for everyone" htmlFor="bulk-password" hint="10+ characters with letters and numbers." error={password && passwordProblem(password)}>
          <PasswordInput id="bulk-password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" disabled={running} />
        </Field>
      </div>

      <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
        Everyone gets the same starting password, so ask each employee to change it in the app&apos;s Profile tab after they first sign in.
      </p>

      {error && <div className="mt-3"><Alert tone="red">{error}</Alert></div>}
      {loadError && <div className="mt-3"><Alert tone="red">{loadError}</Alert></div>}
      {progress && !running && (
        <div className="mt-3">
          <Alert tone={failed ? 'red' : 'green'}>
            {created.length} created{failed ? `, ${failed} not created (see the red rows)` : ''}. Use “Copy sign-in list” to share the emails.
          </Alert>
        </div>
      )}

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input className="pl-9" placeholder="Search name, code or branch" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search employees" />
        </div>
        <Select value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)} aria-label="Branch" className="sm:w-56">
          <option value="">All branches</option>
          {(branches ?? []).map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name}</option>)}
        </Select>
      </div>

      <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-slate-200">
        <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
          <input type="checkbox" className="size-4 accent-slate-900" checked={allShownSelected} onChange={toggleAll}
            disabled={running || pending.length === 0} aria-label="Tick everyone shown" />
          <span className="flex-1">Employee ({shown.length} without an account)</span>
          <span className="hidden w-[45%] sm:block">Sign-in email</span>
        </div>
        {employees === null && !loadError ? (
          <p className="px-3 py-8 text-center text-sm text-slate-500">Loading employees…</p>
        ) : shown.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-slate-500">Every active employee here already has an account.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map((employee) => {
              const id = employee.employee_id
              const result = results[id]
              const done = result?.status === 'ok'
              return (
                <li key={id} className={cx('flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center',
                  done && 'bg-emerald-50/60', result?.status === 'error' && 'bg-rose-50/60')}>
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                    <input type="checkbox" className="size-4 shrink-0 accent-slate-900" checked={done || selected.has(id)}
                      onChange={() => toggle(id)} disabled={running || done} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-900">{employee.employee_name}</span>
                      <span className="block truncate text-xs text-slate-500">{employee.employee_code || 'No code'} · {employee.branch_name || 'No branch'}{employee.employee_position ? ` · ${employee.employee_position}` : ''}</span>
                    </span>
                  </label>
                  <div className="sm:w-[45%]">
                    {done ? (
                      <p className="flex items-center gap-1.5 text-sm text-emerald-700"><CheckCircle2 className="size-4" aria-hidden="true" /> {result.email}</p>
                    ) : (
                      <>
                        <Input value={emailFor(id)} aria-label={`Email for ${employee.employee_name}`} disabled={running}
                          onChange={(event) => setEdited((current) => ({ ...current, [id]: event.target.value }))}
                          className={cx('text-sm', !domainValue && 'text-slate-400')} />
                        {result?.status === 'error' && (
                          <p className="mt-1 flex items-center gap-1 text-xs text-rose-700"><XCircle className="size-3.5" aria-hidden="true" /> {result.message}</p>
                        )}
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {selected.size > 0 && !running && <p className="mt-2 text-xs text-slate-500"><Badge tone="slate">{chosen.length} ticked</Badge></p>}
    </Modal>
  )
}
