/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from 'react'
import { cx } from '../../components/ui'
import { useLiveRefresh } from '../../lib/liveUpdates'

export function Panel({ title, action, children, className }) {
  return (
    <section className={cx('rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70', className)}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <p className="text-sm font-semibold text-slate-900">{title}</p>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Stat({ label, value, hint, tone = 'slate', onClick }) {
  const tones = {
    amber: 'from-gold-400 to-gold-500 text-brand-950',
    dark: 'from-brand-700 to-brand-900 text-white',
    green: 'from-emerald-500 to-emerald-600 text-white',
    violet: 'from-violet-500 to-violet-600 text-white',
    slate: 'from-white to-white text-slate-900 ring-1 ring-slate-200',
  }
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cx('rounded-3xl bg-gradient-to-br p-4 text-left shadow-sm', tones[tone], onClick && 'transition active:scale-[0.98]')}
    >
      <p className="text-xs font-medium opacity-80">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 text-xs opacity-75">{hint}</p>}
    </Tag>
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
