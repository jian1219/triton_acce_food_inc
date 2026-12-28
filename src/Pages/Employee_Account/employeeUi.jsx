/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from 'react'
import { cx } from '../../components/ui'
import { useLiveRefresh } from '../../lib/liveUpdates'

export function Panel({ title, action, children, className }) {
  return (
    <section className={cx('rounded-2xl bg-white p-4 ring-1 ring-slate-200/80', className)}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="text-base font-semibold text-slate-900">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Stat({ label, value, hint, tone = 'slate', onClick }) {
  const tones = {
    amber: 'bg-gold-400 text-brand-950',
    dark: 'bg-brand-800 text-white',
    green: 'bg-emerald-700 text-white',
    violet: 'bg-violet-600 text-white',
    slate: 'bg-white text-slate-900 ring-1 ring-slate-200',
  }
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cx('flex flex-col justify-start rounded-2xl p-4 text-left', tones[tone], onClick && 'transition active:scale-[0.98]')}
    >
      <p className="text-sm font-medium">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-sm">{hint}</p>}
    </Tag>
  )
}

// A list with nothing in it yet.
export function Empty({ icon: Icon, children }) {
  return (
    <div className="flex flex-col items-center gap-2 py-6 text-center">
      <Icon className="size-7 text-slate-300" strokeWidth={1.5} aria-hidden="true" />
      <p className="text-sm text-slate-500">{children}</p>
    </div>
  )
}

// The one number a page is about (cash advance balance, leave credits).
export function Summary({ label, value, hint, children }) {
  return (
    <section className="rounded-2xl bg-brand-800 p-5 text-white">
      <p className="text-sm text-brand-100">{label}</p>
      <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-sm text-brand-100">{hint}</p>}
      {children}
    </section>
  )
}

export function Row({ label, value }) {
  const empty = value === null || value === undefined || value === ''
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className={cx('text-right text-sm font-medium', empty ? 'text-slate-400' : 'text-slate-900')}>{empty ? 'Not provided' : value}</dd>
    </div>
  )
}

// Loads once (and again when `deps` change). Returns { data, error, loading, reload }.
// live: tables (see LIVE in lib/liveUpdates) whose changes reload the data quietly, without "Loading…".
export function useLoad(loader, deps = [], { live } = {}) {
  const [state, setState] = useState({ data: null, error: '', loading: true, version: 0 })
  useLiveRefresh(live, () => setState((s) => ({ ...s, version: s.version + 1 })))
  useEffect(() => {
    let active = true
    loader()
      .then((data) => active && setState((s) => ({ ...s, data, error: '', loading: false })))
      .catch((error) => active && setState((s) => ({ ...s, error: error.message, loading: false })))
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, state.version])
  return { ...state, reload: () => setState((s) => ({ ...s, loading: true, version: s.version + 1 })) }
}
