import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { cx } from '../ui'
import { periodName } from './hrFileParts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const FIRST_YEAR = 2015
const WIDTH = 304
const thisMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()).slice(0, 7)
const footerButton = 'min-h-10 flex-1 rounded-xl px-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-brand-600'

function Panel({ button, value, onPick, onClose }) {
  const current = thisMonth()
  const lastYear = Number(current.slice(0, 4)) + 1
  const [year, setYear] = useState(Number((value || current).slice(0, 4)))
  const [spot, setSpot] = useState(null)
  const panel = useRef(null)

  // Under the button, or above it when there is no room. Drawn on the page itself, so a short list
  // does not cut it off.
  useLayoutEffect(() => {
    const place = () => {
      const box = button.current.getBoundingClientRect()
      const height = panel.current.offsetHeight
      const width = document.documentElement.clientWidth
      const below = box.bottom + 8
      setSpot({
        left: Math.max(12, Math.min(box.right - WIDTH, width - WIDTH - 12)),
        top: below + height > window.innerHeight - 12 && box.top - 8 - height > 12
          ? box.top - 8 - height
          : Math.max(12, Math.min(below, window.innerHeight - height - 12)),
      })
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [button])

  // Once it is visible: start on the chosen month, else this month, else January.
  const visible = spot !== null
  useEffect(() => {
    if (!visible) return
    const find = (selector) => panel.current.querySelector(selector)
    ;(find('[data-month][aria-pressed="true"]') ?? find('[aria-current="date"]') ?? find('[data-month]'))?.focus({ preventScroll: true })
  }, [visible])

  useEffect(() => {
    const onDown = (event) => {
      if (!panel.current?.contains(event.target) && !button.current?.contains(event.target)) onClose()
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [button, onClose])

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      button.current?.focus()
      return
    }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[event.key]
    const month = document.activeElement?.dataset?.month
    if (!step || month === undefined) return
    event.preventDefault()
    panel.current.querySelector(`[data-month="${Number(month) + step}"]`)?.focus()
  }

  return createPortal(
    <div ref={panel} role="dialog" aria-label="Choose a month" onKeyDown={onKeyDown}
      style={{ width: WIDTH, left: spot?.left ?? 0, top: spot?.top ?? 0, visibility: spot ? 'visible' : 'hidden' }}
      className="fixed z-50 overflow-hidden rounded-2xl bg-white shadow-2xl shadow-brand-950/25 ring-1 ring-slate-200">
      <div className="flex items-center justify-between bg-brand-800 px-3 py-2.5 text-white">
        <button type="button" onClick={() => setYear(year - 1)} disabled={year <= FIRST_YEAR} aria-label="Previous year"
          className="grid size-10 place-items-center rounded-full transition hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-gold-300 disabled:opacity-40">
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <p className="text-xl font-semibold tabular-nums text-gold-200" aria-live="polite">{year}</p>
        <button type="button" onClick={() => setYear(year + 1)} disabled={year >= lastYear} aria-label="Next year"
          className="grid size-10 place-items-center rounded-full transition hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-gold-300 disabled:opacity-40">
          <ChevronRight className="size-5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2 p-3">
        {MONTHS.map((name, index) => {
          const month = `${year}-${String(index + 1).padStart(2, '0')}`
          const chosen = value === month
          const inYear = value === String(year)
          return (
            <button key={name} type="button" data-month={index} aria-pressed={chosen} aria-label={periodName(month)} aria-current={month === current ? 'date' : undefined}
              onClick={() => onPick(month)}
              className={cx('h-12 rounded-xl text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-600',
                chosen ? 'bg-brand-700 text-white shadow-sm' : inYear ? 'bg-brand-100 text-brand-900 hover:bg-brand-200' : 'text-slate-800 hover:bg-gold-100',
                month === current && !chosen && 'ring-2 ring-inset ring-gold-400')}>
              {name}
            </button>
          )
        })}
      </div>
      <div className="flex gap-2 border-t border-slate-100 p-3">
        <button type="button" onClick={() => onPick('')} className={cx(footerButton, 'text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50')}>Any month</button>
        <button type="button" onClick={() => onPick(String(year))} aria-pressed={value === String(year)}
          className={cx(footerButton, value === String(year) ? 'bg-brand-700 text-white' : 'bg-gold-100 text-gold-900 hover:bg-gold-200')}>All of {year}</button>
      </div>
    </div>,
    document.body,
  )
}

// Filter by the date of the document. value: '' (any), '2026' (the whole year) or '2026-12'.
export default function PeriodPicker({ value, onChange }) {
  const [open, setOpen] = useState(false)
  const button = useRef(null)
  const [close] = useState(() => () => setOpen(false))
  const pick = (next) => {
    onChange(next)
    setOpen(false)
    button.current?.focus()
  }

  return (
    <span className={cx('inline-flex h-11 items-center rounded-xl bg-white text-sm ring-1 transition', value ? 'ring-2 ring-brand-600' : 'ring-slate-300 hover:ring-brand-400')}>
      <button ref={button} type="button" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} aria-label={`Month: ${value ? periodName(value) : 'any month'}`}
        className={cx('flex h-full items-center gap-2 rounded-xl pl-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600', value ? 'pr-1 font-semibold text-brand-800' : 'pr-3 text-slate-900')}>
        <CalendarDays className="size-[18px] text-brand-600" aria-hidden="true" />
        {value ? periodName(value) : 'Any month'}
        {!value && <ChevronDown className={cx('size-4 text-slate-500 transition', open && 'rotate-180')} aria-hidden="true" />}
      </button>
      {value && (
        <button type="button" onClick={() => pick('')} aria-label="Show any month" title="Show any month"
          className="mr-1 grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900">
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
      {open && <Panel button={button} value={value} onPick={pick} onClose={close} />}
    </span>
  )
}
