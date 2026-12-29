import { useState } from 'react'
import { Calculator, ChevronRight, CircleCheck, Home, IdCard, Images, LogOut, Monitor, ReceiptText, Settings, TrendingUp } from 'lucide-react'
import DeviceGate from '../../components/DeviceGate'
import { InstallAppPanel, InstallAppSheet } from '../../components/InstallApp'
import PhoneFaceAttendance from '../../components/PhoneFaceAttendance'
import PhoneMenu from '../../components/PhoneMenu'
import PhoneNotifications from '../../components/PhoneNotifications'
import { QrGate, ScanQrButton } from '../../components/QrSignIn'
import { MySignature } from '../../components/SignaturePad'
import { BrandMark, Button, cx } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { manilaToday } from '../../lib/branchFinance'
import { monthKeyOf, monthTitle, peso } from '../../lib/financeMonth'
import { LIVE } from '../../lib/liveUpdates'
import { isInstalledApp } from '../../lib/nativeApp'
import { getWorkspaceProfile } from '../../lib/session'
import { listAccountantAPSubsidiaryLedger } from '../../lib/supabase'
import useHiddenPages from '../../lib/useHiddenPages'
import useSessionStorageState from '../../lib/useSessionStorageState'
import { employeeApi } from '../../lib/workflowApi'
import BranchAppMe from '../Branch_Admin_App/Branch_App_Me'
import { ChangePassword } from '../Branch_Admin_App/Branch_Admin_App'
import { Panel, Row, useLoad } from '../Employee_Account/employeeUi'
import AccountantAppExpenses from './Accountant_App_Expenses'
import AccountantAppSales from './Accountant_App_Sales'
import AccountantAppSlips from './Accountant_App_Slips'
import { isOpenBill, rows, useFinanceMonth } from './accountantAppData'
import { LoadError, Loading, MonthCard } from './accountantAppParts'
import { slipsToCheck } from './accountantSlips'

// The Accountant's phone app (/accountant-app): the month's numbers, expenses, supplier bills and
// order slips to look at, and their own employee record. Entries are added and changed on the
// Accountant dashboard. Like the Super Admin app it keeps the 12-hour sign-in limit.

const TABS = [
  { id: 'home', label: 'Home', icon: Home, title: 'Home' },
  { id: 'sales', label: 'Sales', icon: TrendingUp, title: 'Sales' },
  { id: 'expenses', label: 'Expenses', icon: ReceiptText, title: 'Expenses & bills' },
  { id: 'slips', label: 'Slips', icon: Images, title: 'Order slips', page: 'order-slips' },
  { id: 'me', label: 'Me', icon: IdCard, title: 'My Info' },
  { id: 'account', label: 'Account', icon: Settings, title: 'Account' },
]

function TaskRow({ icon: Icon, title, text, count, onClick }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full items-center gap-3 py-3 text-left">
        <span className={cx('grid size-10 shrink-0 place-items-center rounded-2xl', count ? 'bg-gold-100 text-gold-700' : 'bg-emerald-50 text-emerald-600')}>{count ? <Icon className="size-5" aria-hidden="true" /> : <CircleCheck className="size-5" aria-hidden="true" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">{title}</span>
          <span className="block text-xs text-slate-500">{text}</span>
        </span>
        {count > 0 && <span className="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">{count}</span>}
        <ChevronRight className="size-4 shrink-0 text-slate-300" aria-hidden="true" />
      </button>
    </li>
  )
}

function AccountantHome({ finance, month, bills, slips, employee, hidden, onNavigate, onOpenBills, onOpenSlips }) {
  const open = (bills.data ?? []).filter(isOpenBill)
  const due = open.reduce((sum, bill) => sum + Number(bill.balance_due || 0), 0)
  const slipCount = slips.data?.count ?? 0
  const showBills = !hidden.includes('ap-subsidiary-ledger')
  const showSlips = !hidden.includes('order-slips')
  return (
    <div className="space-y-4">
      {employee.data && <PhoneFaceAttendance />}
      {finance.error ? <LoadError message={finance.error} onRetry={finance.reload} />
        : !finance.ready ? <Panel><Loading>Loading this month…</Loading></Panel>
          : <MonthCard title={`${monthTitle(month)} · all branches`} total={finance.now.total} previous={finance.before.total} vsLabel={finance.vsLabel} onClick={() => onNavigate('sales')} />}
      {(showBills || showSlips) && (
        <Panel title="To check">
          <ul className="divide-y divide-slate-100">
            {showBills && (
              <TaskRow icon={ReceiptText} title="Supplier bills" count={open.length} onClick={onOpenBills}
                text={bills.error || (!bills.data ? 'Loading…' : open.length ? `${peso(due, 2)} still due` : 'No open bills')} />
            )}
            {showSlips && (
              <TaskRow icon={Images} title="Order slips" count={slipCount} onClick={onOpenSlips}
                text={slips.error || (!slips.data ? 'Loading…' : slipCount ? 'Problems found today or yesterday' : 'No problems today or yesterday')} />
            )}
          </ul>
        </Panel>
      )}
      <button type="button" onClick={() => onNavigate('me')} className="flex w-full items-center gap-4 rounded-2xl bg-white p-4 text-left ring-1 ring-slate-200/80 active:scale-[0.99]">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-700"><IdCard className="size-5" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">My Info</span>
          <span className="block text-xs text-slate-500">Your payslip, attendance, cash advance and leave</span>
        </span>
        <ChevronRight className="size-4 text-slate-300" aria-hidden="true" />
      </button>
    </div>
  )
}

function AccountPage({ profile, onSignOut }) {
  return (
    <div className="space-y-4">
      <Panel title="Account">
        <dl className="divide-y divide-slate-100">
          <Row label="Name" value={profile?.accountant_name} />
          <Row label="Email" value={profile?.accountant_email} />
          <Row label="Role" value="Accountant" />
        </dl>
      </Panel>
      {!isInstalledApp() && <Panel title="Install the app"><InstallAppPanel /></Panel>}
      <Panel title="On a computer">
        <p className="flex gap-3 text-sm text-slate-600">
          <Monitor className="mt-0.5 size-5 shrink-0 text-gold-600" aria-hidden="true" />
          <span>Journals, inventory, billing and Excel files are on the full Accountant dashboard. Open <strong className="break-all">{window.location.origin}/login</strong> on a laptop.</span>
        </p>
      </Panel>
      <Panel title="Phone notifications"><PhoneNotifications /></Panel>
      <Panel title="My signature"><MySignature /></Panel>
      <Panel title="Password"><ChangePassword /></Panel>
      <Button tone="subtle" icon={LogOut} className="w-full py-3" onClick={onSignOut}>Sign out</Button>
    </div>
  )
}

function AccountantAppShell() {
  const { signOut } = useAuth()
  const [profile] = useState(() => getWorkspaceProfile())
  const token = profile?.session_token
  const hidden = useHiddenPages()
  const tabs = TABS.filter((item) => !hidden.includes(item.page))
  const [tab, setTab] = useSessionStorageState('tafi-accountant-app-tab', 'home', TABS.map((item) => item.id))
  const [expenseView, setExpenseView] = useState('branches')
  const [slipDate, setSlipDate] = useState(manilaToday)
  const current = tabs.find((item) => item.id === tab) ?? tabs[0]
  const month = monthKeyOf(manilaToday())
  const finance = useFinanceMonth(token, month)
  const bills = useLoad(() => rows(listAccountantAPSubsidiaryLedger(token)), [token])
  const slips = useLoad(() => slipsToCheck(token), [token], { live: [LIVE.orderSlips, LIVE.orderSlipReadings] })
  // The accountant's own employee record ("Me" tab); an error means the account is not linked yet.
  const employee = useLoad(() => employeeApi.profile(), [])
  const photo = useLoad(async () => (employee.data ? employeeApi.photo() : null), [employee.data])

  const navigate = (id) => {
    setTab(id)
    window.scrollTo({ top: 0 })
  }
  const name = profile?.accountant_name || 'Accountant'
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()

  const page = {
    home: () => (
      <AccountantHome finance={finance} month={month} bills={bills} slips={slips} employee={employee} hidden={hidden} onNavigate={navigate}
        onOpenBills={() => { setExpenseView('bills'); navigate('expenses') }}
        onOpenSlips={() => { if (slips.data) setSlipDate(slips.data.date); navigate('slips') }} />
    ),
    sales: () => <AccountantAppSales token={token} />,
    expenses: () => <AccountantAppExpenses token={token} bills={bills} hidden={hidden} view={expenseView} onView={setExpenseView} />,
    slips: () => <AccountantAppSlips token={token} date={slipDate} onDate={setSlipDate} />,
    me: () => <BranchAppMe employee={employee} requesterRole="employee" />,
    account: () => <AccountPage profile={profile} onSignOut={signOut} />,
  }[current.id]

  return (
    <div className="min-h-screen bg-slate-100 pb-[calc(6.5rem+env(safe-area-inset-bottom))]">
      <header className="bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] px-5 pb-8 pt-[max(1.25rem,env(safe-area-inset-top))] text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
          <BrandMark size="sm" />
          <PhoneMenu />
        </div>
        <div className="mx-auto mt-6 flex max-w-xl items-center gap-4">
          <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-gold-400 text-lg font-bold text-brand-950">
            {photo.data ? <img src={photo.data} alt="" className="size-full object-cover" /> : initials}
          </span>
          <div className="min-w-0">
            {current.id === 'home' ? (
              <>
                <h1 className="truncate text-xl font-semibold">{name}</h1>
                <p className="truncate text-xs text-brand-100/75">Accountant · Triton ACCE Food Inc.</p>
              </>
            ) : (
              <>
                <h1 className="truncate text-xl font-semibold">{current.title}</h1>
                <p className="truncate text-xs text-brand-100/75">{name}</p>
              </>
            )}
          </div>
        </div>
      </header>

      {/* The Home card is as green as the header, so there it does not lie over it. */}
      <main className={cx('mx-auto max-w-xl px-4', current.id === 'home' ? 'pt-4' : '-mt-4')}>{page()}</main>

      <nav className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" aria-label="Accountant app">
        <div className="mx-auto grid max-w-xl gap-0.5 rounded-3xl bg-white p-1.5 shadow-[0_-4px_24px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/70" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => navigate(id)} aria-current={current.id === id ? 'page' : undefined}
              className={cx('flex min-w-0 flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-medium', current.id === id ? 'bg-gold-100 text-gold-700' : 'text-slate-500')}>
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </nav>
      <InstallAppSheet name="Triton Accountant" laterKey="triton-accountant-install-later" />
    </div>
  )
}

export default function AccountantApp() {
  return (
    <QrGate role="accountant">{(scan) => (
    <DeviceGate
      roles={['accountant']}
      icon={Calculator}
      title="Accountant"
      description="Sales, expenses, supplier bills and order slips of every branch, from your phone."
      manifest="/accountant-app.webmanifest"
      appTitle="Triton Accountant"
      submitLabel="Sign in"
      footnote="Use your Accountant email and password. Forgot it? Ask the Super Admin to reset it."
      wrongAccountLabel="Sign out and use an Accountant account"
      belowSignIn={<ScanQrButton onCode={scan} />}
    >
      {() => <AccountantAppShell />}
    </DeviceGate>
    )}</QrGate>
  )
}
