import { Link } from 'react-router-dom'
import { ArrowRight, BadgeCheck, Building2, Calculator, Crown, ScanBarcode, ScanFace, ShieldCheck, Smartphone, Store, UserRound } from 'lucide-react'
import { BrandMark } from '../components/ui'
import { useAuth } from '../lib/auth'
import { homeForRole, ROLE_LABEL } from '../lib/session'

const workspaces = [
  { icon: Crown, name: 'Super Admin', text: 'Accounts, branches, devices and security for the whole company.' },
  { icon: Building2, name: 'TAFI Admin', text: 'Head office operations, payroll, inventory and purchasing.' },
  { icon: Store, name: 'Branch Admin', text: 'Branch staff, sales, cash journals and stock.' },
  { icon: Calculator, name: 'Accountant', text: 'Ledgers, journals, inventory valuation and reports.' },
  { icon: BadgeCheck, name: 'Store Manager', text: 'Branch employees, attendance, tuna use and approvals.' },
  { icon: UserRound, name: 'Owner', text: 'Sales, expenses, performance and final leave decisions.' },
]

const devices = [
  {
    to: '/attendance',
    icon: ScanFace,
    name: 'Face attendance',
    device: 'Branch tablet',
    text: 'Automatic face recognition time-in and time-out for branch employees.',
  },
  {
    to: '/scanner',
    icon: ScanBarcode,
    name: 'Stock scanner',
    device: 'Cellphone',
    text: 'Scan items in and out of branch inventory with the phone camera.',
  },
  {
    to: '/employee',
    icon: Smartphone,
    name: 'Employee app',
    device: 'Employee phone',
    text: 'Profile, payslip, cash advance and leave requests. Install it on the phone like an app.',
  },
]

export default function Portal() {
  const { status, workspace } = useAuth()
  const signedIn = status === 'ready' && workspace

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-950 text-white">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/2 size-[720px] -translate-x-1/2 rounded-full bg-amber-500/15 blur-3xl" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.06)_1px,transparent_0)] bg-[size:28px_28px]" />
      </div>

      <header className="relative mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <BrandMark />
        <Link
          to={signedIn ? homeForRole(workspace.role) : '/login'}
          className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-sm font-medium ring-1 ring-white/15 backdrop-blur transition hover:bg-white/15"
        >
          {signedIn ? `Open ${ROLE_LABEL[workspace.role]}` : 'Sign in'}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </header>

      <main className="relative mx-auto max-w-6xl px-6 pb-20">
        <section className="pt-14 pb-16 text-center sm:pt-20">
          <span className="inline-flex items-center gap-2 rounded-full bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-300 ring-1 ring-emerald-400/20">
            <ShieldCheck className="size-3.5" aria-hidden="true" /> Protected by verified sign-in
          </span>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">
            One platform for every<br className="hidden sm:block" /> branch and team.
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base text-slate-400 sm:text-lg">
            Operations, attendance, payroll, inventory and accounting for Triton ACCE Food Inc., all in one place.
          </p>
          <Link
            to={signedIn ? homeForRole(workspace.role) : '/login'}
            className="mt-9 inline-flex items-center gap-2 rounded-xl bg-amber-400 px-6 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-500/25 transition hover:bg-amber-300"
          >
            {signedIn ? 'Continue to my workspace' : 'Sign in to your workspace'}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </section>

        <section aria-labelledby="devices-title">
          <h2 id="devices-title" className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Device links</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {devices.map(({ to, icon: Icon, name, device, text }) => (
              <Link
                key={to}
                to={to}
                className="group relative overflow-hidden rounded-2xl bg-white/[0.04] p-6 ring-1 ring-white/10 transition hover:bg-white/[0.07] hover:ring-amber-400/40"
              >
                <div className="flex items-start gap-4">
                  <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-amber-400/10 text-amber-400 ring-1 ring-amber-400/20">
                    <Icon className="size-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold">{name}</h3>
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-slate-300">{device}</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-400">{text}</p>
                    <p className="mt-3 font-mono text-xs text-amber-300/80">{window.location.host}{to}</p>
                  </div>
                  <ArrowRight className="size-5 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-amber-400" aria-hidden="true" />
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section aria-labelledby="workspaces-title" className="mt-14">
          <h2 id="workspaces-title" className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Workspaces</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {workspaces.map(({ icon: Icon, name, text }) => (
              <div key={name} className="rounded-2xl bg-white/[0.03] p-5 ring-1 ring-white/10">
                <Icon className="size-5 text-amber-400" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold">{name}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">{text}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 text-center text-xs text-slate-500">
            All workspaces use the same sign-in. You are taken to yours automatically.
          </p>
        </section>
      </main>

      <footer className="relative border-t border-white/5 py-6 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} Triton ACCE Food Inc. · Authorized personnel only
      </footer>
    </div>
  )
}
