import { useState } from 'react'
import {
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Megaphone,
  Receipt,
  Wallet
} from 'lucide-react'
import { cx } from '../../components/ui'
import BranchOverviewAnnouncement from './Branch_Overview_Announcement'
import BranchOverviewAnalytics from './Branch_Overview_Analytics'
import BranchMissingDailyInputs from './Branch_Missing_Daily_Inputs'

const overviewSections = [
  { id: 'workspace-info', label: 'Daily checklist', icon: ClipboardCheck },
  { id: 'announcements', label: 'Announcements', icon: Megaphone },
  { id: 'branch-analytics', label: 'Branch analytics', icon: BarChart3 }
]

// Pages a branch opens every day. `name` matches the tab names in Branch_admin_dashboard.
const shortcuts = [
  { name: 'Cash Receipts Journal', label: 'Record sales', text: 'Cash receipts journal', icon: Receipt },
  { name: 'Deposit', label: 'Deposits', text: 'Log bank deposits', icon: Wallet },
  { name: 'Attendance monitoring', label: 'Attendance', text: 'Employee time records', icon: CalendarDays },
  { name: 'Request Stock', label: 'Request stock', text: 'Order from head office', icon: ClipboardList }
]

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-PH', { hour: 'numeric', hour12: false, timeZone: 'Asia/Manila' }).format(new Date()))
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export default function BranchOverview({ branchAdmin, onNavigate }) {
  const [activeSection, setActiveSection] = useState('workspace-info')
  const firstName = (branchAdmin?.admin_name || '').trim().split(/\s+/)[0]

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-slate-950 px-6 py-7 text-white sm:px-8">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-amber-400/20 blur-3xl" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.07)_1px,transparent_0)] bg-[size:22px_22px]" />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">
            {branchAdmin?.branch_name || 'Your branch'}
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight !text-white sm:text-3xl">
            {greeting()}{firstName ? `, ${firstName}` : ''}.
          </h2>
          <p className="mt-1 max-w-xl text-sm text-slate-400">
            Check today&apos;s checklist, then jump straight into the work below.
          </p>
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

      <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Overview sections">
        {overviewSections.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeSection === id}
            onClick={() => setActiveSection(id)}
            className={cx(
              'inline-flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition',
              activeSection === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
            )}
          >
            <Icon className={cx('size-4', activeSection === id && 'text-amber-600')} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {activeSection === 'workspace-info' && (
          <BranchMissingDailyInputs sessionToken={branchAdmin?.session_token} />
        )}
        {activeSection === 'announcements' && <BranchOverviewAnnouncement />}
        {activeSection === 'branch-analytics' && (
          <BranchOverviewAnalytics sessionToken={branchAdmin?.session_token} />
        )}
      </div>
    </div>
  )
}
