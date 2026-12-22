import { useCallback, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Receipt,
  Wallet
} from 'lucide-react'
import BranchOverviewAnalytics from './Branch_Overview_Analytics'
import BranchMissingDailyInputs from './Branch_Missing_Daily_Inputs'

// Pages a branch opens every day. `name` matches the tab names in Branch_admin_dashboard.
const shortcuts = [
  { name: 'Cash Receipts Journal', label: 'Record sales', text: 'Cash receipts journal', icon: Receipt },
  { name: 'Deposit', label: 'Deposits', text: 'Log bank deposits', icon: Wallet },
  { name: 'Attendance monitoring', label: 'Attendance', text: 'Employee time records', icon: CalendarDays },
  { name: 'Request Stock', label: 'Request stock', text: 'Order from head office', icon: ClipboardList }
]

function todayLabel() {
  return new Intl.DateTimeFormat(undefined, { timeZone: 'Asia/Manila', dateStyle: 'full' }).format(new Date())
}

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-PH', { hour: 'numeric', hour12: false, timeZone: 'Asia/Manila' }).format(new Date()))
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export default function BranchOverview({ branchAdmin, onNavigate }) {
  const [missingDays, setMissingDays] = useState(null)
  const handleCountChange = useCallback((count) => setMissingDays(count), [])
  const scrollToDailyCheck = () => {
    document.getElementById('branch-daily-check')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const firstName = (branchAdmin?.admin_name || '').trim().split(/\s+/)[0]

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-slate-950 px-6 py-7 text-white sm:px-8">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-amber-400/20 blur-3xl" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.07)_1px,transparent_0)] bg-[size:22px_22px]" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">
              {branchAdmin?.branch_name || 'Your branch'} · {todayLabel()}
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight !text-white sm:text-3xl">
              {greeting()}{firstName ? `, ${firstName}` : ''}.
            </h2>
            <p className="mt-1 max-w-xl text-sm text-slate-400">
              Start with the daily check below, then use the shortcuts for today&apos;s work.
            </p>
          </div>

          {missingDays !== null && (
            <button
              type="button"
              onClick={scrollToDailyCheck}
              className={
                missingDays > 0
                  ? 'inline-flex items-center gap-3 self-start rounded-xl bg-amber-400 px-4 py-3 text-left text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300 lg:self-auto'
                  : 'inline-flex items-center gap-3 self-start rounded-xl bg-emerald-500/15 px-4 py-3 text-left text-emerald-200 ring-1 ring-emerald-400/30 lg:self-auto'
              }
            >
              {missingDays > 0
                ? <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
                : <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />}
              <span>
                <span className="block text-sm font-semibold">
                  {missingDays > 0
                    ? `${missingDays} ${missingDays === 1 ? 'day needs' : 'days need'} your records`
                    : 'Daily records complete'}
                </span>
                <span className={missingDays > 0 ? 'block text-xs text-slate-800' : 'block text-xs text-emerald-300/80'}>
                  {missingDays > 0 ? 'Read the daily check' : 'Last 30 days are all filled in'}
                </span>
              </span>
              {missingDays > 0 && <ArrowDown className="size-4 shrink-0" aria-hidden="true" />}
            </button>
          )}
        </div>

        {onNavigate && (
          <div className="relative mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {shortcuts.map(({ name, label, text, icon: Icon }) => (
              <button
                key={name}
                type="button"
                onClick={() => onNavigate(name)}
                className="group flex items-center gap-3 rounded-xl bg-white/[0.06] p-3 text-left ring-1 ring-white/10 transition hover:bg-white/10 hover:ring-amber-400/40"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-amber-400 text-slate-950">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{label}</span>
                  <span className="block truncate text-xs text-slate-400">{text}</span>
                </span>
                <ArrowUpRight className="size-4 text-slate-500 transition group-hover:text-amber-300" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </section>

      <BranchMissingDailyInputs
        sessionToken={branchAdmin?.session_token}
        onNavigate={onNavigate}
        onCountChange={handleCountChange}
      />

      <BranchOverviewAnalytics sessionToken={branchAdmin?.session_token} />
    </div>
  )
}
