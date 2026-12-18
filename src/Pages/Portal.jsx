import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, BadgeCheck, Building2, Calculator, Check, Copy, Crown, ScanBarcode, ScanFace, ShieldCheck,
  Smartphone, Store, Tablet, UserRound, UserRoundPlus,
} from 'lucide-react'
import { BrandMark } from '../components/ui'
import { useAuth } from '../lib/auth'
import { homeForRole, ROLE_LABEL } from '../lib/session'

// The front page (/): sign-in, links to the phone apps and branch devices, and what each workspace
// is for. Colours follow the logo: Triton teal (brand-*) and antique gold (gold-*).

const phoneApps = [
  { to: '/tafi-app', icon: Building2, name: 'TAFI Admin', text: 'Certify leave, post memos and add royalty receipts on the go.' },
  { to: '/branch-app', icon: Store, name: 'Branch Admin', text: 'Branch requests, order slips and daily figures.' },
  { to: '/store-manager', icon: BadgeCheck, name: 'Store Manager', text: 'Approve your team’s leave and cash advances.' },
  { to: '/employee', icon: Smartphone, name: 'Employee', text: 'Payslips, attendance, leave and cash advance requests.' },
]

const devices = [
  { to: '/attendance', icon: ScanFace, name: 'Face attendance', device: 'Branch tablet', text: 'Automatic face recognition time-in and time-out.' },
  { to: '/enroll', icon: UserRoundPlus, name: 'Face enroll', device: 'Admin phone', text: 'Enroll employees’ faces for any branch; the tablet gets them at once.' },
  { to: '/scanner', icon: ScanBarcode, name: 'Stock scanner', device: 'Counter phone', text: 'Scan items in and out of branch inventory with the camera.' },
]

const workspaces = [
  { icon: Crown, name: 'Super Admin', text: 'Accounts, branches, devices and security.' },
  { icon: Building2, name: 'TAFI Admin', text: 'Head office operations, payroll, inventory and purchasing.' },
  { icon: Store, name: 'Branch Admin', text: 'Branch staff, sales, cash journals and stock.' },
  { icon: Calculator, name: 'Accountant', text: 'Ledgers, journals, valuation and reports.' },
  { icon: BadgeCheck, name: 'Store Manager', text: 'Employees, attendance, tuna use and approvals.' },
  { icon: UserRound, name: 'Owner', text: 'Sales, expenses, performance and final decisions.' },
]

function CopyLink({ path }) {
  const [copied, setCopied] = useState(false)
  const url = `${window.location.host}${path}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard blocked: the link text is still visible to copy by hand.
    }
  }
  return (
    <button type="button" onClick={copy} title="Copy link"
      className="relative z-10 mt-3 inline-flex max-w-full items-center gap-1.5 rounded-lg bg-brand-50 px-2 py-1 font-mono text-[11px] text-brand-700 ring-1 ring-brand-100 transition hover:bg-brand-100">
      <span className="truncate">{url}</span>
      {copied ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : <Copy className="size-3.5 shrink-0" aria-hidden="true" />}
      <span className="sr-only">{copied ? 'Copied' : 'Copy link'}</span>
    </button>
  )
}

function SectionTitle({ id, eyebrow, title, text }) {
  return (
    <div className="max-w-2xl">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gold-600">{eyebrow}</p>
      <h2 id={id} className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">{title}</h2>
      {text && <p className="mt-1.5 text-sm text-slate-500">{text}</p>}
    </div>
  )
}

export default function Portal() {
  const { status, workspace } = useAuth()
  const signedIn = status === 'ready' && workspace
  const home = signedIn ? homeForRole(workspace.role) : '/login'

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Brand header */}
      <div className="relative overflow-hidden bg-[linear-gradient(160deg,#0a4a4b_0%,#0b5556_45%,#073a3b_100%)] text-white">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute -right-32 -top-40 size-[520px] rounded-full bg-gold-400/15 blur-3xl" />
          <div className="absolute -bottom-48 -left-24 size-[420px] rounded-full bg-brand-400/20 blur-3xl" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.07)_1px,transparent_0)] bg-[size:26px_26px]" />
        </div>

        <header className="relative mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4 sm:px-6">
          <BrandMark />
          <Link to={home}
            className="inline-flex shrink-0 items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-medium ring-1 ring-white/20 backdrop-blur transition hover:bg-white/15">
            {signedIn ? `Open ${ROLE_LABEL[workspace.role]}` : 'Sign in'}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </header>

        <section className="relative mx-auto grid max-w-6xl items-center gap-10 px-5 pb-28 pt-10 sm:px-6 sm:pt-16 lg:grid-cols-[1.25fr_1fr] lg:pb-32">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-gold-200 ring-1 ring-gold-300/30">
              <ShieldCheck className="size-3.5" aria-hidden="true" /> Protected by verified sign-in
            </span>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
              One platform for every <span className="text-gold-300">branch</span> and team.
            </h1>
            <p className="mt-5 max-w-xl text-base text-brand-100/80 sm:text-lg">
              Operations, attendance, payroll, inventory and accounting for Triton ACCE Food Inc., all in one place.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to={home}
                className="inline-flex items-center gap-2 rounded-full bg-gold-400 px-6 py-3 text-sm font-semibold text-brand-950 shadow-lg shadow-black/20 transition hover:bg-gold-300">
                {signedIn ? 'Continue to my workspace' : 'Sign in to your workspace'}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <a href="#phone-apps" className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-medium text-brand-50 ring-1 ring-white/25 transition hover:bg-white/10">
                <Smartphone className="size-4" aria-hidden="true" /> Get the phone apps
              </a>
            </div>
          </div>

          {/* Quick links card */}
          <div className="hidden rounded-3xl bg-white/[0.07] p-5 ring-1 ring-white/15 backdrop-blur lg:block">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gold-200">Quick links</p>
            <ul className="mt-3 space-y-1.5">
              {[...phoneApps, ...devices].map(({ to, icon: Icon, name }) => (
                <li key={to}>
                  <Link to={to} className="group flex items-center gap-3 rounded-2xl px-3 py-2.5 transition hover:bg-white/10">
                    <span className="grid size-9 place-items-center rounded-xl bg-gold-400/15 text-gold-300 ring-1 ring-gold-300/25"><Icon className="size-4" aria-hidden="true" /></span>
                    <span className="flex-1 text-sm font-medium">{name}</span>
                    <span className="font-mono text-[11px] text-brand-100/60">{to}</span>
                    <ArrowRight className="size-4 text-brand-100/40 transition group-hover:translate-x-0.5 group-hover:text-gold-300" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      <main className="relative mx-auto -mt-16 max-w-6xl space-y-14 px-5 pb-16 sm:px-6">
        {/* Phone apps */}
        <section id="phone-apps" aria-labelledby="phone-apps-title" className="scroll-mt-6 rounded-3xl bg-white p-5 shadow-xl shadow-brand-950/10 ring-1 ring-slate-200/70 sm:p-7">
          <SectionTitle id="phone-apps-title" eyebrow="Phone apps" title="Install on your phone"
            text="Open the link on your phone, sign in, then add it to your Home Screen. Turn on notifications to get requests and memos right away." />
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {phoneApps.map(({ to, icon: Icon, name, text }) => (
              <div key={to}
                className="group relative flex flex-col rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200/70 transition hover:-translate-y-0.5 hover:bg-white hover:shadow-lg hover:shadow-brand-900/10 hover:ring-gold-300 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-gold-400">
                <div className="flex items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-2xl bg-[linear-gradient(160deg,#0b5556,#073a3b)] text-gold-300 shadow-sm">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <ArrowRight className="size-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-gold-600" aria-hidden="true" />
                </div>
                <h3 className="mt-3 font-semibold text-slate-900">
                  <Link to={to} className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none">{name} app</Link>
                </h3>
                <p className="mt-1 flex-1 text-sm leading-relaxed text-slate-500">{text}</p>
                <CopyLink path={to} />
              </div>
            ))}
          </div>
        </section>

        {/* Branch devices */}
        <section aria-labelledby="devices-title">
          <SectionTitle id="devices-title" eyebrow="Branch devices" title="Tablets and counter phones"
            text="Set these up once on the branch’s own device." />
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {devices.map(({ to, icon: Icon, name, device, text }) => (
              <div key={to}
                className="group relative flex items-start gap-4 rounded-2xl bg-white p-5 ring-1 ring-slate-200/70 transition hover:shadow-lg hover:shadow-brand-900/10 hover:ring-gold-300 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-gold-400">
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gold-100 text-gold-700">
                  <Icon className="size-6" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-900">
                      <Link to={to} className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none">{name}</Link>
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">
                      <Tablet className="size-3" aria-hidden="true" /> {device}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">{text}</p>
                  <CopyLink path={to} />
                </div>
                <ArrowRight className="mt-1 size-5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-gold-600" aria-hidden="true" />
              </div>
            ))}
          </div>
        </section>

        {/* Workspaces */}
        <section aria-labelledby="workspaces-title">
          <SectionTitle id="workspaces-title" eyebrow="Workspaces" title="One sign-in for every role"
            text="Sign in once and you are taken to your own workspace automatically." />
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {workspaces.map(({ icon: Icon, name, text }) => (
              <div key={name} className="flex items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">{name}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center text-xs text-slate-500">
        © {new Date().getFullYear()} Triton ACCE Food Inc. · Authorized personnel only
      </footer>
    </div>
  )
}
