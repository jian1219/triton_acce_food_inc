import { useMemo, useState } from 'react'
import { ChevronDown, ReceiptText } from 'lucide-react'
import { cx } from '../../components/ui'
import { EXPENSE_CATEGORIES, expenseCategory, manilaToday } from '../../lib/branchFinance'
import { withoutHeadOffice } from '../../lib/branches'
import { dayLabel, monthKeyOf, monthTitle, peso } from '../../lib/financeMonth'
import { listAccountantBranchCDJEntries, listAccountantInventoryBranches, listAccountantTafiCDJEntries } from '../../lib/supabase'
import { Empty, Panel, Row, Summary, useLoad } from '../Employee_Account/employeeUi'
import { isOpenBill, rows } from './accountantAppData'
import { Chips, LoadError, Loading, MonthPicker, SearchBox } from './accountantAppParts'

const PAGE = 30
const money = (value) => peso(value, 2)
const matches = (query, ...values) => !query || values.some((value) => String(value ?? '').toLowerCase().includes(query))
const longDate = (dateKey) => (/^\d{4}-\d{2}-\d{2}/.test(dateKey ?? '') ? `${dayLabel(dateKey.slice(0, 10))}, ${dateKey.slice(0, 4)}` : dateKey || '')

// A list entry that opens to show its details; the first PAGE entries, then "Show more".
function EntryList({ entries, empty, header, details }) {
  const [openId, setOpenId] = useState('')
  const [limit, setLimit] = useState(PAGE)
  if (!entries.length) return <Panel><Empty icon={ReceiptText}>{empty}</Empty></Panel>
  return (
    <>
      <ul className="space-y-2">
        {entries.slice(0, limit).map((entry) => {
          const id = entry.id ?? entry.ledger_id
          const open = openId === id
          return (
            <li key={id} className="rounded-2xl bg-white ring-1 ring-slate-200/80">
              <button type="button" onClick={() => setOpenId(open ? '' : id)} aria-expanded={open} className="flex w-full items-start gap-3 p-4 text-left">
                <span className="min-w-0 flex-1">{header(entry)}</span>
                <ChevronDown className={cx('mt-0.5 size-4 shrink-0 text-slate-400 transition', open && 'rotate-180')} aria-hidden="true" />
              </button>
              {open && <dl className="divide-y divide-slate-100 border-t border-slate-100 px-4 py-1">{details(entry)}</dl>}
            </li>
          )
        })}
      </ul>
      {entries.length > limit && (
        <button type="button" onClick={() => setLimit(limit + PAGE)} className="w-full rounded-2xl bg-white py-3 text-sm font-semibold text-brand-700 ring-1 ring-slate-200">
          Show more ({entries.length - limit} left)
        </button>
      )}
    </>
  )
}

function EntryHeader({ title, amount, line, tag }) {
  return (
    <>
      <span className="flex items-baseline justify-between gap-3">
        <span className="line-clamp-2 min-w-0 break-words text-sm font-semibold text-slate-900">{title}</span>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{amount}</span>
      </span>
      <span className="mt-0.5 block truncate text-xs text-slate-500">{line}</span>
      {tag}
    </>
  )
}

// Cash Disbursement Journal of TAFI or one branch, one month at a time.
function Journal({ load, loadKey, name }) {
  const [month, setMonth] = useState(() => monthKeyOf(manilaToday()))
  const [query, setQuery] = useState('')
  const state = useLoad(async () => ({ key: loadKey, entries: await load() }), [loadKey])
  const ready = state.data?.key === loadKey
  const entries = useMemo(() => (ready ? state.data.entries : [])
    .filter((entry) => String(entry.date).slice(0, 7) === month)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.created_at).localeCompare(String(a.created_at))), [ready, state.data, month])
  const total = entries.reduce((sum, entry) => sum + Number(entry.total || 0), 0)
  const categories = useMemo(() => {
    const sums = {}
    entries.forEach((entry) => { const key = expenseCategory(entry.account_titles); sums[key] = (sums[key] ?? 0) + Number(entry.total || 0) })
    return EXPENSE_CATEGORIES.map((item) => ({ ...item, amount: sums[item.key] ?? 0 })).filter((item) => item.amount > 0).sort((a, b) => b.amount - a.amount)
  }, [entries])
  const q = query.trim().toLowerCase()
  const shown = entries.filter((entry) => matches(q, entry.payee_supplier, entry.description, entry.account_titles, entry.ref_no, entry.disbursement_voucher_no))

  return (
    <>
      <MonthPicker month={month} onChange={setMonth} />
      {state.error ? <LoadError message={state.error} onRetry={state.reload} /> : !ready ? <Loading>Loading expenses…</Loading> : (
        <>
          <Summary label={`${name} expenses`} value={money(total)} hint={`${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} in ${monthTitle(month)}`} />
          {categories.length > 0 && (
            <Panel title="Where it went">
              <ul className="space-y-3">
                {categories.map((item) => (
                  <li key={item.key}>
                    <p className="flex justify-between gap-3 text-sm"><span className="text-slate-600">{item.label}</span><span className="font-semibold tabular-nums text-slate-900">{peso(item.amount)}</span></p>
                    <div className="mt-1 h-2 rounded-full bg-slate-100" aria-hidden="true"><div className="h-full rounded-full bg-brand-700" style={{ width: `${Math.max(1, (item.amount / categories[0].amount) * 100)}%` }} /></div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {entries.length > 0 && <SearchBox value={query} onChange={setQuery} placeholder="Search payee, description or voucher" />}
          <EntryList key={`${loadKey}-${month}`} entries={shown} empty={q ? 'No entry matches your search.' : 'No expenses recorded for this month.'}
            header={(entry) => <EntryHeader title={entry.payee_supplier || entry.description || 'No payee'} amount={money(entry.total)} line={`${dayLabel(String(entry.date).slice(0, 10))} · ${entry.account_titles || 'No account title'}`} />}
            details={(entry) => (
              <>
                <Row label="Description" value={entry.description} />
                <Row label="Voucher no." value={entry.disbursement_voucher_no} />
                <Row label="Reference no." value={entry.ref_no} />
                <Row label="TIN" value={entry.tin} />
                {[['Cash', entry.cash], ['Bank transfer', entry.bank_transfer], ['GCash', entry.gcash], ['CWT', entry.cwt]].filter(([, amount]) => Number(amount)).map(([label, amount]) => <Row key={label} label={label} value={money(amount)} />)}
              </>
            )} />
        </>
      )}
    </>
  )
}

const BILL_STATUS = {
  preparing_check: { label: 'Preparing check', style: 'bg-amber-50 text-amber-800 ring-amber-200' },
  check_for_pick_up: { label: 'Check for pick up', style: 'bg-sky-50 text-sky-800 ring-sky-200' },
  paid: { label: 'Paid', style: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
}
const BILL_FILTERS = [{ id: 'open', label: 'Open' }, { id: 'preparing_check', label: 'Preparing check' }, { id: 'check_for_pick_up', label: 'For pick up' }, { id: 'paid', label: 'Paid' }, { id: 'all', label: 'All' }]

function Bills({ bills }) {
  const [filter, setFilter] = useState('open')
  const [query, setQuery] = useState('')
  if (bills.error) return <LoadError message={bills.error} onRetry={bills.reload} />
  if (!bills.data) return <Loading>Loading supplier bills…</Loading>
  const open = bills.data.filter(isOpenBill)
  const q = query.trim().toLowerCase()
  const shown = bills.data
    .filter((bill) => filter === 'all' || (filter === 'open' ? isOpenBill(bill) : bill.status === filter))
    .filter((bill) => matches(q, bill.payee_supplier_name, bill.description, bill.po_no, bill.dv_no, bill.check_no, bill.billing_invoice, bill.invoice_no_ref_no))
    .sort((a, b) => String(b.delivery_date ?? '').localeCompare(String(a.delivery_date ?? '')))
  return (
    <>
      <Summary label="Balance due to suppliers" value={money(bills.data.reduce((sum, bill) => sum + Number(bill.balance_due || 0), 0))} hint={open.length ? `${open.length} open ${open.length === 1 ? 'bill' : 'bills'}` : 'No open bills'} />
      <Chips items={BILL_FILTERS} value={filter} onChange={setFilter} label="Filter bills" />
      <SearchBox value={query} onChange={setQuery} placeholder="Search supplier, PO, invoice or check" />
      <EntryList key={filter} entries={shown} empty={q ? 'No bill matches your search.' : filter === 'open' ? 'All supplier bills are done.' : 'No bills here.'}
        header={(bill) => {
          const status = BILL_STATUS[bill.status] ?? BILL_STATUS.preparing_check
          return (
            <EntryHeader title={bill.payee_supplier_name || 'No supplier name'} amount={money(bill.net_amount ?? bill.amount)} line={[longDate(bill.delivery_date), bill.description].filter(Boolean).join(' · ') || 'No date'}
              tag={(
                <span className="mt-2 flex flex-wrap items-center gap-2">
                  <span className={cx('rounded-full px-2 py-0.5 text-xs font-semibold ring-1', status.style)}>{status.label}</span>
                  {Number(bill.balance_due) > 0 && <span className="text-xs font-medium tabular-nums text-rose-700">{money(bill.balance_due)} due</span>}
                </span>
              )} />
          )
        }}
        details={(bill) => (
          <>
            <Row label="PO no." value={bill.po_no} />
            <Row label="DV no." value={bill.dv_no} />
            <Row label="Billing / invoice" value={bill.billing_invoice} />
            <Row label="Invoice / ref no." value={bill.invoice_no_ref_no} />
            <Row label="Terms" value={bill.terms} />
            <Row label="Amount" value={money(bill.amount)} />
            {Number(bill.discount) > 0 && <Row label="Discount" value={money(bill.discount)} />}
            {Number(bill.wth) > 0 && <Row label="Withholding tax" value={money(bill.wth)} />}
            <Row label="Payment made" value={money(bill.payment_made)} />
            <Row label="Check no." value={bill.check_no} />
            <Row label="Check date" value={longDate(bill.check_date)} />
            {bill.remarks && <Row label="Remarks" value={bill.remarks} />}
          </>
        )} />
    </>
  )
}

// hidden: Accountant pages the Super Admin has hidden (Workspace pages).
export default function AccountantAppExpenses({ token, bills, hidden, view, onView }) {
  const views = [
    { id: 'branches', label: 'Branches', page: 'branch-cdj' },
    { id: 'tafi', label: 'TAFI', page: 'tafi-cdj' },
    { id: 'bills', label: 'Supplier bills', page: 'ap-subsidiary-ledger' },
  ].filter((item) => !hidden.includes(item.page))
  const current = views.find((item) => item.id === view)?.id ?? views[0]?.id
  const branches = useLoad(async () => withoutHeadOffice(await rows(listAccountantInventoryBranches(token))), [token])
  const [branchId, setBranchId] = useState('')
  const branch = (branches.data ?? []).find((item) => item.branch_id === branchId) ?? branches.data?.[0]

  if (!current) return <Panel><Empty icon={ReceiptText}>The Super Admin has hidden the expense pages.</Empty></Panel>
  return (
    <div className="space-y-4">
      {views.length > 1 && (
        <div className="grid gap-1 rounded-2xl bg-white p-1 ring-1 ring-slate-200/80" style={{ gridTemplateColumns: `repeat(${views.length}, minmax(0, 1fr))` }} role="tablist" aria-label="Expenses">
          {views.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={current === item.id} onClick={() => onView(item.id)}
              className={cx('min-h-10 rounded-xl px-1 text-sm font-semibold', current === item.id ? 'bg-brand-700 text-white' : 'text-slate-600')}>{item.label}</button>
          ))}
        </div>
      )}
      {current === 'bills' && <Bills bills={bills} />}
      {current === 'tafi' && <Journal key="tafi" loadKey="tafi" name="TAFI" load={() => rows(listAccountantTafiCDJEntries(token))} />}
      {current === 'branches' && (branches.error ? <LoadError message={branches.error} onRetry={branches.reload} /> : !branch ? <Loading>{branches.loading ? 'Loading branches…' : 'No branches are available.'}</Loading> : (
        <>
          <Chips items={branches.data.map((item) => ({ id: item.branch_id, label: item.branch_name }))} value={branch.branch_id} onChange={setBranchId} label="Branch" />
          <Journal key="branch" loadKey={branch.branch_id} name={branch.branch_name} load={() => rows(listAccountantBranchCDJEntries(token, branch.branch_id))} />
        </>
      ))}
      <p className="px-1 text-xs text-slate-500">To add or change entries, use the Accountant dashboard on a computer.</p>
    </div>
  )
}
