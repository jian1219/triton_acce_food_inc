import { useState } from 'react'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { dayLabel, monthKeyOf, monthTitle, pct, peso, summarize } from '../../lib/financeMonth'
import { manilaToday } from '../../lib/branchFinance'
import { Panel } from '../Employee_Account/employeeUi'
import { useFinanceMonth } from './accountantAppData'
import { DailyChart, LoadError, Loading, MonthCard, MonthPicker, TargetBar } from './accountantAppParts'

function BranchCard({ branch, onOpen }) {
  return (
    <button type="button" onClick={onOpen} className="block w-full rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200/80 active:scale-[0.99]">
      <span className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-base font-semibold text-slate-900">{branch.name}</span>
        <ChevronRight className="size-5 shrink-0 text-slate-300" aria-hidden="true" />
      </span>
      <span className="mt-2 flex justify-between gap-3 text-sm"><span className="text-slate-500">Net sales</span><span className="font-semibold tabular-nums text-slate-900">{peso(branch.net)}</span></span>
      <span className="mb-3 mt-1 flex justify-between gap-3 text-sm"><span className="text-slate-500">Expenses</span><span className="font-semibold tabular-nums text-slate-900">{peso(branch.expense)}</span></span>
      <TargetBar total={branch} />
    </button>
  )
}

// Every day of one branch, newest first.
function DayList({ days, today }) {
  const shown = days.filter((day) => day.gross > 0 || day.expense > 0 || day.target > 0).reverse()
  if (!shown.length) return <p className="text-sm text-slate-500">Nothing recorded for this month yet.</p>
  return (
    <ul className="divide-y divide-slate-100">
      {shown.map((day) => (
        <li key={day.day} className="py-3">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm font-semibold text-slate-900">{dayLabel(day.day)}</p>
            <p className="text-sm font-semibold tabular-nums text-slate-900">{day.gross > 0 ? peso(day.net) : day.day === today ? <span className="font-medium text-slate-500">Not recorded yet</span> : <span className="font-medium text-amber-700">No sales recorded</span>}</p>
          </div>
          <p className="mt-0.5 flex justify-between gap-3 text-xs tabular-nums text-slate-500">
            <span>{day.rate === null ? 'No target' : `${pct(day.rate, 0)} of target`}</span>
            <span>Gross {peso(day.gross)} · Expenses {peso(day.expense)}</span>
          </p>
        </li>
      ))}
    </ul>
  )
}

export default function AccountantAppSales({ token }) {
  const [month, setMonth] = useState(() => monthKeyOf(manilaToday()))
  const [branchId, setBranchId] = useState('')
  const finance = useFinanceMonth(token, month)
  const branch = finance.now.branches.find((item) => item.id === branchId)
  const view = branch ? summarize(finance.rows.filter((row) => row.branch_id === branch.id)) : finance.now
  const days = view.days.filter((day) => day.day <= finance.today)
  const open = (id) => {
    setBranchId(id)
    window.scrollTo({ top: 0 })
  }

  return (
    <div className="space-y-4">
      <MonthPicker month={month} onChange={setMonth} />
      {finance.error ? <LoadError message={finance.error} onRetry={finance.reload} /> : !finance.ready ? <Loading>Loading {monthTitle(month)}…</Loading> : (
        <>
          {branch && (
            <button type="button" onClick={() => open('')} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-brand-700"><ArrowLeft className="size-4" aria-hidden="true" /> All branches</button>
          )}
          <MonthCard title={branch ? branch.name : 'All branches'} total={view.total} vsLabel={finance.vsLabel}
            previous={branch ? finance.before.branches.find((item) => item.id === branch.id) : finance.before.total} />
          <Panel title="Gross sales per day"><DailyChart key={`${month}-${branchId}`} days={days} /></Panel>
          {branch ? <Panel title="Net sales by day"><DayList days={days} today={finance.today} /></Panel> : (
            <section className="space-y-3">
              <h2 className="px-1 text-base font-semibold text-slate-900">Branches</h2>
              {finance.now.branches.map((item) => <BranchCard key={item.id} branch={item} onOpen={() => open(item.id)} />)}
            </section>
          )}
        </>
      )}
    </div>
  )
}
