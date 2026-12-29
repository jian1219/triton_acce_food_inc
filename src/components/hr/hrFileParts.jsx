/* eslint-disable react-refresh/only-export-components */
import { FileImage, FileSpreadsheet, FileText } from 'lucide-react'
import { cx } from '../ui'

// Small pieces shared by the HR Files screens.

const KINDS = [
  { test: (type) => type.startsWith('image/'), label: 'Photo', icon: FileImage, tone: 'bg-gold-700' },
  { test: (type) => /sheet|excel/.test(type), label: 'Excel', icon: FileSpreadsheet, tone: 'bg-emerald-700' },
  { test: (type) => /word/.test(type), label: 'Word', icon: FileText, tone: 'bg-sky-700' },
]
const PDF = { label: 'PDF', icon: FileText, tone: 'bg-rose-700' }

// A small sheet of paper with a folded corner and the kind of file on it.
export function FileKind({ type = '' }) {
  const kind = KINDS.find((item) => item.test(type)) ?? PDF
  return (
    <span className="relative flex h-12 w-10 shrink-0 flex-col justify-end overflow-hidden rounded-md rounded-tr-xl bg-white shadow-sm ring-1 ring-slate-300">
      <span className="absolute right-0 top-0 size-3 rounded-bl bg-slate-200" aria-hidden="true" />
      <kind.icon className="mx-auto mb-1 size-4 text-slate-500" aria-hidden="true" />
      <span className={cx('py-0.5 text-center text-[10px] font-semibold leading-tight text-white', kind.tone)}>{kind.label}</span>
    </span>
  )
}

export function fileSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const dateFormat = new Intl.DateTimeFormat('en-PH', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Manila' })
export const shortDate = (value) => dateFormat.format(new Date(value.length === 10 ? `${value}T00:00:00+08:00` : value))
const monthFormat = new Intl.DateTimeFormat('en-PH', { year: 'numeric', month: 'long', timeZone: 'UTC' })
export const monthName = (month) => monthFormat.format(new Date(`${month}-01T00:00:00Z`))

// '2026-12' is "December 2026", '2026' is "All of 2026".
export const periodName = (period) => (period.length === 4 ? `All of ${period}` : monthName(period))

export const countFiles = (count) => `${count} ${count === 1 ? 'file' : 'files'}`
