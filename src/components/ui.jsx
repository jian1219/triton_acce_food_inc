/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from 'react'
import { Eye, EyeOff, Loader2, X } from 'lucide-react'
import logoImage from '../images/Tafi logo transparent.png'

export const cx = (...classes) => classes.filter(Boolean).join(' ')

export function BrandMark({ size = 'md', tone = 'light' }) {
  const box = size === 'lg' ? 'size-14' : size === 'sm' ? 'size-8' : 'size-11'
  return (
    <div className="flex items-center gap-3">
      <span className={cx('grid shrink-0 place-items-center rounded-2xl bg-white/95 p-1.5 shadow-lg shadow-black/20 ring-1 ring-white/20', box)}>
        <img src={logoImage} alt="" className="size-full object-contain" />
      </span>
      <span className="leading-tight">
        <span className={cx('block font-semibold tracking-tight', tone === 'light' ? 'text-white' : 'text-slate-900', size === 'lg' ? 'text-lg' : 'text-sm')}>
          Triton ACCE Food Inc.
        </span>
        <span className={cx('block text-xs', tone === 'light' ? 'text-slate-400' : 'text-slate-500')}>Operations Platform</span>
      </span>
    </div>
  )
}

const buttonTones = {
  primary: 'bg-gold-400 text-brand-950 hover:bg-gold-300 focus-visible:outline-gold-400 shadow-sm shadow-gold-600/20',
  dark: 'bg-slate-900 text-white hover:bg-slate-800 focus-visible:outline-slate-900',
  brand: 'bg-brand-700 text-white hover:bg-brand-600 focus-visible:outline-brand-700 shadow-sm shadow-brand-900/25',
  subtle: 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 focus-visible:outline-slate-400',
  danger: 'bg-rose-600 text-white hover:bg-rose-500 focus-visible:outline-rose-600',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-slate-400',
}

export function Button({ tone = 'primary', loading = false, icon: Icon, className, children, ...props }) {
  return (
    <button
      type="button"
      {...props}
      disabled={loading || props.disabled}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition',
        'focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
        buttonTones[tone],
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : Icon && <Icon className="size-4" aria-hidden="true" />}
      {children}
    </button>
  )
}

export function Field({ label, hint, error, children, htmlFor }) {
  return (
    <div className="space-y-1.5">
      {label && <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-700">{label}</label>}
      {children}
      {error ? <p className="text-xs text-rose-600">{error}</p> : hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

export const inputClass =
  'block w-full rounded-xl border-0 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm ring-1 ring-slate-200 ' +
  'placeholder:text-slate-400 focus:ring-2 focus:ring-gold-400 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500'

export function Input({ className, ...props }) {
  return <input {...props} className={cx(inputClass, className)} />
}

export function Select({ className, children, ...props }) {
  return <select {...props} className={cx(inputClass, 'pr-9', className)}>{children}</select>
}

export function PasswordInput({ className, ...props }) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="relative">
      <input {...props} type={visible ? 'text' : 'password'} className={cx(inputClass, 'pr-11', className)} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center text-slate-400 hover:text-slate-600"
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
}

const badgeTones = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  red: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  blue: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  slate: 'bg-slate-100 text-slate-700 ring-slate-500/20',
}

export function Badge({ tone = 'slate', children, className }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', badgeTones[tone], className)}>
      {children}
    </span>
  )
}

export function Alert({ tone = 'red', children }) {
  if (!children) return null
  const tones = {
    red: 'bg-rose-50 text-rose-800 ring-rose-200',
    green: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    amber: 'bg-amber-50 text-amber-900 ring-amber-200',
  }
  return <div role="alert" className={cx('rounded-xl px-4 py-3 text-sm ring-1', tones[tone])}>{children}</div>
}

export function Card({ className, children }) {
  return <div className={cx('rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80', className)}>{children}</div>
}

export function Modal({ open, title, description, onClose, children, footer, width = 'max-w-lg' }) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => event.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 pb-[var(--bottom-clear)] sm:items-center sm:pb-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={onClose} />
      <div className={cx('relative w-full overflow-hidden rounded-2xl bg-white shadow-2xl', width)}>
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function EmptyState({ icon: Icon, title, children }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {Icon && <span className="mb-3 grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-400"><Icon className="size-6" /></span>}
      <p className="font-medium text-slate-900">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-slate-500">{children}</p>}
    </div>
  )
}

export function formatDateTime(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
  }).format(new Date(value))
}

export function timeAgo(value) {
  if (!value) return 'Never'
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000)
  if (seconds < 60) return 'Just now'
  const units = [['day', 86400], ['hour', 3600], ['minute', 60]]
  for (const [unit, size] of units) {
    if (seconds >= size) {
      const n = Math.floor(seconds / size)
      return `${n} ${unit}${n > 1 ? 's' : ''} ago`
    }
  }
  return 'Just now'
}
