import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ChevronDown, Download, FileDown, Store } from 'lucide-react'
import { getTafiAdminWeeklyPayrollData, listTafiAdminBranches, listTafiAdminBranchPayrollSettings } from '../../lib/supabase'
import { getPayrollDataForPeriod } from '../../lib/payrollData'
import { getPayrollPeriodsForFrequency, normalizePayrollFrequency } from '../../lib/payrollPeriods'
import { buildPayrollRows, summarizePayroll } from '../../lib/payrollRows'
import { PAPER_SIZES, downloadPayrollPdf, payrollPdfFileName, payrollSection, rememberPaperSize, savedPaperSize } from './payrollPdfExport'

const money = (amount) => amount.toLocaleString('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 })
const thisMonth = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}
const todayKey = () => {
  const now = new Date()
  return `${thisMonth()}-${String(now.getDate()).padStart(2, '0')}`
}
// The period that contains today in the current month, otherwise the first one.
const defaultPeriodIndex = (periods, monthKey) => {
  if (monthKey !== thisMonth()) return 0
  const today = todayKey()
  return Math.max(0, periods.findIndex((period) => period.startDate <= today && period.endDate >= today))
}
const periodOption = (period) => `${period.label} · ${period.startDay}–${period.endDay}`

function BranchPayrollCard({ section, open, onToggle, onDownload, busy }) {
  const totals = summarizePayroll(section.rows)
  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700"><Store className="size-5" /></span>
          <span className="min-w-0">
            <span className="block truncate font-semibold text-slate-900">{section.branchName}</span>
            <span className="block truncate text-xs text-slate-500">{section.frequencyLabel} · {section.periodText} · {totals.employees} employee{totals.employees === 1 ? '' : 's'}</span>
          </span>
          <ChevronDown className={`ml-auto size-4 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
        </button>
        <dl className="flex gap-5 text-right text-xs">
          <div><dt className="text-slate-500">Salary credit</dt><dd className="font-semibold tabular-nums text-slate-900">{money(totals.salaryCredit)}</dd></div>
          <div><dt className="text-slate-500">Deductions</dt><dd className="font-semibold tabular-nums text-slate-900">{money(totals.deductions)}</dd></div>
          <div><dt className="text-slate-500">Net pay</dt><dd className="font-semibold tabular-nums text-emerald-700">{money(totals.net)}</dd></div>
        </dl>
        <button type="button" onClick={onDownload} disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          <Download className="size-4" /> PDF
        </button>
      </div>
      {totals.missingContributionCount > 0 && (
        <p className="border-t border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          {totals.missingContributionCount} employee{totals.missingContributionCount === 1 ? ' needs' : 's need'} contribution entries, so their net pay is not counted yet.
        </p>
      )}
      {open && (
        <div className="weekly-payroll-table-wrap border-t border-slate-100" role="region" aria-label={`${section.branchName} payroll`} tabIndex="0">
          <table className="weekly-payroll-table">
            <thead>
              <tr>
                <th>No.</th>
                <th>Employee ID</th>
                <th className="payroll-sticky-name">Employee name</th>
                <th>Status</th>
                <th>Daily rate</th>
                <th>Total days</th>
                <th>Basic salary</th>
                <th>Additions</th>
                <th>Salary credit</th>
                <th>Total deduction</th>
                <th>Final net pay</th>
              </tr>
            </thead>
            <tbody>
              {section.rows.map((row, index) => (
                <tr key={row.id}>
                  <td>{index + 1}</td>
                  <td>{row.id}</td>
                  <td className="payroll-sticky-name"><strong>{row.name}</strong></td>
                  <td>{row.employmentClassification || '—'}</td>
                  <td>{row.dailyRate === null ? 'Not set' : money(row.dailyRate)}</td>
                  <td>{row.totalDays ?? '—'}</td>
                  <td>{row.basicSalary === null ? '—' : money(row.basicSalary)}</td>
                  <td>{money(row.totalAdditions)}</td>
                  <td className="weekly-payroll-amount">{row.salaryCredit === null ? '—' : money(row.salaryCredit)}</td>
                  <td>{row.hasContributions ? money(row.totalDeductions) : '—'}</td>
                  <td className="weekly-payroll-amount">{row.weeklyNet === null ? '—' : money(row.weeklyNet)}</td>
                </tr>
              ))}
              {section.rows.length === 0 && (
                <tr><td className="employee-empty-state" colSpan="11">No active employees in this branch.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </article>
  )
}

// Loads one period's payroll for each branch and turns it into PDF sections.
async function loadSections(sessionToken, branchList, period) {
  const loaded = await Promise.all(branchList.map(async (branch) => {
    const { data, error } = await getPayrollDataForPeriod({
      getPayrollData: getTafiAdminWeeklyPayrollData,
      sessionToken,
      branchId: branch.branch_id,
      periodStart: period.startDate,
      periodEnd: period.endDate,
    })
    if (error) throw new Error(`${branch.branch_name}: ${error.message}`)
    return { ...payrollSection({ branchName: branch.branch_name, period, rows: buildPayrollRows(data, period.startDate, period.endDate) }), branchId: branch.branch_id, period }
  }))
  return loaded
}

const shiftMonth = (monthKey, delta) => {
  const [year, month] = monthKey.split('-').map(Number)
  const date = new Date(year, month - 1 + delta, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}
const monthName = (monthKey) => new Date(`${monthKey}-01T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

// Downloaded payroll PDFs are remembered on this computer, so finished ones are easy to spot.
const DOWNLOADED_KEY = 'tafi-payroll-downloaded'
const readDownloaded = () => {
  try {
    return new Set(JSON.parse(window.localStorage.getItem(DOWNLOADED_KEY) || '[]'))
  } catch {
    return new Set()
  }
}
const saveDownloaded = (set) => {
  try {
    window.localStorage.setItem(DOWNLOADED_KEY, JSON.stringify([...set].slice(-400)))
  } catch {
    // Private mode: nothing is remembered.
  }
}

// Every pay period that has ended, newest first and grouped by month, each one click to download.
function FinishedPayrolls({ sessionToken, branches, frequencyOf, paper, onMessage }) {
  const [months, setMonths] = useState(3)
  const [busyKey, setBusyKey] = useState('')
  const [downloaded, setDownloaded] = useState(readDownloaded)
  const today = todayKey()

  const groups = useMemo(() => {
    const byFrequency = { weekly: [], semi_monthly: [] }
    branches.forEach((branch) => byFrequency[frequencyOf(branch.branch_id) === 'semi_monthly' ? 'semi_monthly' : 'weekly'].push(branch))
    return Array.from({ length: months }, (_, offset) => {
      const monthKey = shiftMonth(thisMonth(), -offset)
      const entries = ['weekly', 'semi_monthly']
        .filter((frequency) => byFrequency[frequency].length)
        .flatMap((frequency) => getPayrollPeriodsForFrequency(monthKey, frequency)
          .filter((period) => period.endDate < today)
          .map((period) => ({ key: `${frequency}:${period.startDate}:${period.endDate}`, monthKey, frequency, period, branches: byFrequency[frequency] })))
        .sort((a, b) => b.period.endDate.localeCompare(a.period.endDate) || a.frequency.localeCompare(b.frequency))
      return { monthKey, entries }
    }).filter((group) => group.entries.length)
    // frequencyOf only changes together with `branches`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branches, months, today])

  const download = async (entry, branch) => {
    const key = branch ? `${entry.key}:${branch.branch_id}` : entry.key
    setBusyKey(key)
    onMessage('')
    try {
      const list = branch ? [branch] : entry.branches
      const sections = await loadSections(sessionToken, list, entry.period)
      const frequencyLabel = entry.frequency === 'semi_monthly' ? 'SEMI-MONTHLY' : 'WEEKLY'
      const fileName = await downloadPayrollPdf({
        sections,
        paper,
        fileName: payrollPdfFileName({ branchName: list.length === 1 ? list[0].branch_name : undefined, monthKey: entry.monthKey, period: entry.period }),
        summary: list.length > 1 ? { title: `ALL BRANCH ${frequencyLabel} PAYROLL — ${monthName(entry.monthKey)}`, subtitle: sections[0]?.periodText ?? '' } : null,
      })
      setDownloaded((current) => {
        const next = new Set(current).add(key)
        saveDownloaded(next)
        return next
      })
      onMessage(`Downloaded ${fileName}.`)
    } catch (err) {
      onMessage(`Could not create the PDF: ${err instanceof Error ? err.message : 'Unknown error.'}`)
    } finally {
      setBusyKey('')
    }
  }

  return (
    <section data-part="payroll-all#finished" className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h4 className="text-base font-semibold text-slate-900">Finished payrolls</h4>
          <p className="text-xs text-slate-500">Every pay period that has ended, ready to download. No need to pick a month or period. A check mark shows the PDFs already downloaded on this computer.</p>
        </div>
      </div>
      {groups.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No pay period has ended yet.</p>
      ) : (
        <div className="mt-3 space-y-4">
          {groups.map((group) => (
            <div key={group.monthKey}>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{monthName(group.monthKey)}</p>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                {group.entries.map((entry) => {
                  const done = downloaded.has(entry.key)
                  return (
                    <li key={entry.key} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-slate-900">
                          {periodOption(entry.period)}
                          <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{entry.frequency === 'semi_monthly' ? 'Semi-monthly' : 'Weekly'}</span>
                        </span>
                        <span className="block truncate text-xs text-slate-500">{entry.branches.map((branch) => branch.branch_name).join(' · ')}</span>
                      </span>
                      {entry.branches.length > 1 && entry.branches.map((branch) => {
                        const key = `${entry.key}:${branch.branch_id}`
                        return (
                          <button key={branch.branch_id} type="button" onClick={() => download(entry, branch)} disabled={Boolean(busyKey)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                            {downloaded.has(key) ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : <Download className="size-3.5" />}
                            {busyKey === key ? 'Preparing…' : branch.branch_name}
                          </button>
                        )
                      })}
                      <button type="button" onClick={() => download(entry)} disabled={Boolean(busyKey)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${done ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-slate-900 text-white hover:bg-slate-800'}`}>
                        {done ? <CheckCircle2 className="size-4" /> : <FileDown className="size-4" />}
                        {busyKey === entry.key ? 'Preparing PDF…' : entry.branches.length > 1 ? 'All branches PDF' : 'Download PDF'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
      <button type="button" onClick={() => setMonths((n) => n + 3)} className="mt-3 text-xs font-semibold text-amber-700 hover:underline">Show older months</button>
    </section>
  )
}

// Every branch's payroll for one month, grouped by branch, with a single PDF for printing.
export default function TafiAllBranchPayroll({ sessionToken }) {
  const [branches, setBranches] = useState(null)
  const [frequencies, setFrequencies] = useState({})
  const [month, setMonth] = useState(thisMonth)
  const weeklyPeriods = useMemo(() => getPayrollPeriodsForFrequency(month, 'weekly'), [month])
  const semiPeriods = useMemo(() => getPayrollPeriodsForFrequency(month, 'semi_monthly'), [month])
  const [weeklyIndex, setWeeklyIndex] = useState(() => defaultPeriodIndex(getPayrollPeriodsForFrequency(thisMonth(), 'weekly'), thisMonth()))
  const [semiIndex, setSemiIndex] = useState(() => defaultPeriodIndex(getPayrollPeriodsForFrequency(thisMonth(), 'semi_monthly'), thisMonth()))
  const [result, setResult] = useState({ key: '', sections: [], errors: [] })
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [paper, setPaper] = useState(savedPaperSize)
  const [busy, setBusy] = useState(false)
  const [openIds, setOpenIds] = useState(() => new Set())

  const weeklyPeriod = weeklyPeriods[Math.min(weeklyIndex, weeklyPeriods.length - 1)]
  const semiPeriod = semiPeriods[Math.min(semiIndex, semiPeriods.length - 1)]
  const frequencyOf = (branchId) => normalizePayrollFrequency(frequencies[branchId])
  const hasWeekly = (branches ?? []).some((branch) => frequencyOf(branch.branch_id) !== 'semi_monthly')
  const hasSemi = (branches ?? []).some((branch) => frequencyOf(branch.branch_id) === 'semi_monthly')

  useEffect(() => {
    let current = true
    Promise.all([listTafiAdminBranches(sessionToken), listTafiAdminBranchPayrollSettings(sessionToken)]).then(([list, settings]) => {
      if (!current) return
      const loadError = list.error ?? settings.error
      if (loadError) {
        setError(loadError.message)
        setBranches([])
        return
      }
      setFrequencies(Object.fromEntries((settings.data ?? []).map((setting) => [setting.branch_id, setting.payroll_frequency])))
      setBranches(list.data ?? [])
    })
    return () => { current = false }
  }, [sessionToken])

  const loadKey = branches ? `${month}:${weeklyPeriod?.startDate}:${semiPeriod?.startDate}:${branches.length}` : ''
  useEffect(() => {
    if (!branches) return undefined
    let current = true
    Promise.all(branches.map(async (branch) => {
      const period = frequencyOf(branch.branch_id) === 'semi_monthly' ? semiPeriod : weeklyPeriod
      const { data, error: loadError } = await getPayrollDataForPeriod({
        getPayrollData: getTafiAdminWeeklyPayrollData,
        sessionToken,
        branchId: branch.branch_id,
        periodStart: period.startDate,
        periodEnd: period.endDate,
      })
      return {
        branchId: branch.branch_id,
        error: loadError ? `${branch.branch_name}: ${loadError.message}` : '',
        section: payrollSection({ branchName: branch.branch_name, period, rows: buildPayrollRows(data, period.startDate, period.endDate) }),
        period,
      }
    })).then((loaded) => {
      if (!current) return
      setResult({
        key: loadKey,
        sections: loaded.filter((item) => !item.error).map((item) => ({ ...item.section, branchId: item.branchId, period: item.period })),
        errors: loaded.map((item) => item.error).filter(Boolean),
      })
    })
    return () => { current = false }
    // frequencyOf reads `frequencies`, which only changes together with `branches`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadKey, sessionToken])

  const loading = !branches || result.key !== loadKey
  const sections = loading ? [] : result.sections
  const grand = sections.reduce((sum, section) => {
    const totals = summarizePayroll(section.rows)
    return {
      employees: sum.employees + totals.employees,
      salary: sum.salary + totals.salaryCredit,
      deductions: sum.deductions + totals.deductions,
      net: sum.net + totals.net,
    }
  }, { employees: 0, salary: 0, deductions: 0, net: 0 })
  const monthLabel = new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  const download = async (list, single) => {
    setBusy(true)
    setMessage('')
    try {
      const fileName = await downloadPayrollPdf({
        sections: list,
        paper,
        fileName: single
          ? payrollPdfFileName({ branchName: list[0].branchName, monthKey: month, period: list[0].period })
          : `payroll-all-branches-${month}${hasWeekly && weeklyPeriod ? `-${weeklyPeriod.weekNumber ? `week-${weeklyPeriod.weekNumber}` : `${weeklyPeriod.startDay}-${weeklyPeriod.endDay}`}` : ''}${hasSemi && semiPeriod ? `-${semiPeriod.index === 0 ? '1st' : '2nd'}-half` : ''}.pdf`,
        summary: single ? null : {
          title: `ALL BRANCH PAYROLL — ${monthLabel}`,
          subtitle: [hasWeekly && weeklyPeriod && `Weekly branches: ${periodOption(weeklyPeriod)}`, hasSemi && semiPeriod && `Semi-monthly branches: ${periodOption(semiPeriod)}`].filter(Boolean).join('    ·    '),
        },
      })
      setMessage(`Downloaded ${fileName}.`)
    } catch (err) {
      setMessage(`Could not create the PDF: ${err instanceof Error ? err.message : 'Unknown error.'}`)
    } finally {
      setBusy(false)
    }
  }

  const toggle = (id) => setOpenIds((ids) => {
    const next = new Set(ids)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  return (
    <section className="branch-payroll-shell">
      <header className="branch-payroll-header">
        <div>
          <p className="employee-info-eyebrow">TAFI Admin</p>
          <h3>All Branch Payroll</h3>
          <p className="employee-info-description">
            Every branch’s payroll for the selected month and period, organized by branch. Download one landscape PDF with a summary page and each branch on its own page, ready to print on bond paper.
          </p>
        </div>
        <div className="payroll-period-controls">
          <label className="payroll-period-control">
            <span>Payroll month</span>
            <input type="month" value={month} onChange={(event) => {
              if (!event.target.value) return
              setMonth(event.target.value)
              setWeeklyIndex(defaultPeriodIndex(getPayrollPeriodsForFrequency(event.target.value, 'weekly'), event.target.value))
              setSemiIndex(defaultPeriodIndex(getPayrollPeriodsForFrequency(event.target.value, 'semi_monthly'), event.target.value))
            }} />
          </label>
          {hasWeekly && (
            <label className="payroll-period-control">
              <span>Weekly branches</span>
              <select value={Math.min(weeklyIndex, weeklyPeriods.length - 1)} onChange={(event) => setWeeklyIndex(Number(event.target.value))}>
                {weeklyPeriods.map((period) => <option key={period.index} value={period.index}>{periodOption(period)}</option>)}
              </select>
            </label>
          )}
          {hasSemi && (
            <label className="payroll-period-control">
              <span>Semi-monthly branches</span>
              <select value={Math.min(semiIndex, semiPeriods.length - 1)} onChange={(event) => setSemiIndex(Number(event.target.value))}>
                {semiPeriods.map((period) => <option key={period.index} value={period.index}>{periodOption(period)}</option>)}
              </select>
            </label>
          )}
          <label className="payroll-period-control">
            <span>PDF paper</span>
            <select value={paper} onChange={(event) => { setPaper(event.target.value); rememberPaperSize(event.target.value) }}>
              {PAPER_SIZES.map((size) => <option key={size.value} value={size.value}>{size.label}</option>)}
            </select>
          </label>
          <button type="button" className="report-download-button" onClick={() => download(sections, false)} disabled={loading || busy || sections.length === 0}>
            <FileDown className="mr-1 inline size-4" aria-hidden="true" />
            {busy ? 'Preparing PDF…' : 'Download all as PDF'}
          </button>
        </div>
      </header>

      {error && <p className="payroll-contribution-message error" role="alert">Could not load branches: {error}</p>}
      {result.errors.length > 0 && !loading && (
        <p className="payroll-contribution-message error" role="alert">Could not load: {result.errors.join('; ')}</p>
      )}
      {message && (
        <p className={`payroll-contribution-message${message.startsWith('Could not') ? ' error' : ''}`} role={message.startsWith('Could not') ? 'alert' : 'status'}>{message}</p>
      )}

      {branches && branches.length > 0 && (
        <FinishedPayrolls sessionToken={sessionToken} branches={branches} frequencyOf={frequencyOf} paper={paper} onMessage={setMessage} />
      )}

      <h4 className="mt-6 text-base font-semibold text-slate-900">Look at one period</h4>
      <div className="payroll-summary-grid">
        <div className="payroll-summary-card"><span>Branches</span><strong>{loading ? '…' : sections.length}</strong><small>{loading ? '' : `${grand.employees} employees`}</small></div>
        <div className="payroll-summary-card"><span>Total salary credit</span><strong>{loading ? '…' : money(grand.salary)}</strong></div>
        <div className="payroll-summary-card"><span>Total deductions</span><strong>{loading ? '…' : money(grand.deductions)}</strong></div>
        <div className="payroll-summary-card"><span>Total net pay</span><strong>{loading ? '…' : money(grand.net)}</strong></div>
      </div>

      {loading ? (
        <p className="payroll-contribution-message" role="status">Loading every branch’s payroll…</p>
      ) : (
        <div className="mt-4 space-y-3">
          {sections.length > 1 && (
            <div className="flex justify-end">
              <button type="button" className="text-xs font-semibold text-amber-700 hover:underline"
                onClick={() => setOpenIds(openIds.size ? new Set() : new Set(sections.map((section) => section.branchId)))}>
                {openIds.size ? 'Collapse all' : 'Show every employee'}
              </button>
            </div>
          )}
          {sections.map((section) => (
            <BranchPayrollCard key={section.branchId} section={section} busy={busy}
              open={openIds.has(section.branchId)} onToggle={() => toggle(section.branchId)}
              onDownload={() => download([section], true)} />
          ))}
          {sections.length === 0 && <p className="payroll-contribution-message">No branches to show.</p>}
        </div>
      )}
    </section>
  )
}
