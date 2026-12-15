/* eslint-disable react-refresh/only-export-components */
import { Fragment, useMemo, useState } from 'react'
import { CalendarRange, Download } from 'lucide-react'
import { expenseCategory, EXPENSE_CATEGORIES, formatCompactPesoCents, formatPesoCents, monthKeyOf, monthLabel, percentChange, toCents } from '../lib/branchFinance'
import { ChangeBadge } from './financeCharts'

export const SALES_MONTHLY_COLUMNS = [
  { key: 'total_sales', label: 'Total sales' },
  { key: 'consigment_sales', label: 'Consignment' },
  { key: 'gross_sales', label: 'Gross sales' },
  { key: 'discount', label: 'Discount' },
  { key: 'returns', label: 'Returns' },
  { key: 'net_sales', label: 'Net sales', strong: true },
  { key: 'gcash', label: 'GCash' },
  { key: 'food_panda', label: 'Foodpanda' },
  { key: 'creditable_withholding_tax', label: 'CWT' },
  { key: 'net_cash_sales', label: 'Net cash sales' },
  { key: 'expense', label: 'CRJ expense' },
  { key: 'difference', label: 'Cash over / short', signed: true }
]

export const EXPENSE_MONTHLY_COLUMNS = [
  { key: 'cash', label: 'Cash' },
  { key: 'bank_transfer', label: 'Bank transfer' },
  { key: 'gcash', label: 'GCash' },
  { key: 'cwt', label: 'CWT' },
  { key: 'total', label: 'Total', strong: true }
]

/** One row per month: sums of each column (in centavos), entry count and distinct days. */
export function buildMonthlyRows(entries, columns) {
  const map = new Map()
  entries.forEach((entry) => {
    const key = monthKeyOf(entry.date)
    if (!key) return
    const row = map.get(key) ?? { key, count: 0, days: new Set(), totals: Object.fromEntries(columns.map((c) => [c.key, 0])) }
    row.count += 1
    row.days.add(entry.date)
    columns.forEach((c) => { row.totals[c.key] += toCents(entry[c.key]) })
    map.set(key, row)
  })
  return [...map.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((row) => ({ ...row, dayCount: row.days.size }))
}

function sumRows(rows, columns) {
  const totals = Object.fromEntries(columns.map((c) => [c.key, 0]))
  rows.forEach((row) => columns.forEach((c) => { totals[c.key] += row.totals[c.key] }))
  return {
    totals,
    count: rows.reduce((n, r) => n + r.count, 0),
    dayCount: rows.reduce((n, r) => n + r.dayCount, 0)
  }
}

function MonthlyBars({ rows, valueKey, color, goodWhenUp }) {
  const maximum = Math.max(0, ...rows.map((row) => row.totals[valueKey]))
  if (maximum === 0) return null
  return (
    <div className="monthly-bars" role="img" aria-label="Totals by month">
      {rows.map((row, index) => {
        const value = row.totals[valueKey]
        const previous = index > 0 ? rows[index - 1].totals[valueKey] : null
        return (
          <div className="monthly-bar" key={row.key} title={`${monthLabel(row.key)}: ${formatPesoCents(value)}`}>
            <span className="monthly-bar-value">{formatCompactPesoCents(value)}</span>
            <div className="monthly-bar-track">
              <span style={{ height: `${Math.max(2, (value / maximum) * 100)}%`, background: color }} />
            </div>
            <span className="monthly-bar-label">{monthLabel(row.key, 'short').replace(/ \d{4}$/, '')}</span>
            {previous !== null && <ChangeBadge current={value} previous={previous} goodWhenUp={goodWhenUp} />}
          </div>
        )
      })}
    </div>
  )
}

function useYearFilter(rows) {
  const years = useMemo(() => [...new Set(rows.map((r) => r.key.slice(0, 4)))].sort().reverse(), [rows])
  const [selected, setSelected] = useState('')
  const year = years.includes(selected) ? selected : years[0] ?? ''
  return { years, year, setYear: setSelected }
}

function SummaryShell({ title, subtitle, years, year, setYear, onDownload, isDownloading, children }) {
  return (
    <section className="monthly-summary" aria-label={title}>
      <header className="monthly-summary-header">
        <span className="monthly-summary-icon"><CalendarRange size={18} aria-hidden="true" /></span>
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        <div className="monthly-summary-controls">
          {years.length > 0 && (
            <label>
              <span>Year</span>
              <select value={year} onChange={(e) => setYear(e.target.value)}>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </label>
          )}
          <button type="button" className="finance-primary-button" onClick={onDownload} disabled={!onDownload || isDownloading}>
            <Download size={15} aria-hidden="true" />
            {isDownloading ? 'Preparing…' : 'Download Excel'}
          </button>
        </div>
      </header>
      {children}
    </section>
  )
}

/** Cash Receipts Journal totals per month. */
export function SalesMonthlySummary({ entries, isLoading, error, branchName }) {
  const allRows = useMemo(() => buildMonthlyRows(entries, SALES_MONTHLY_COLUMNS), [entries])
  const { years, year, setYear } = useYearFilter(allRows)
  const rows = useMemo(() => allRows.filter((r) => r.key.startsWith(year)), [allRows, year])
  const total = useMemo(() => sumRows(rows, SALES_MONTHLY_COLUMNS), [rows])
  const [isDownloading, setIsDownloading] = useState(false)

  const download = async () => {
    setIsDownloading(true)
    try {
      const { downloadMonthlySummary } = await import('../lib/monthlySummaryXlsx')
      await downloadMonthlySummary({
        title: `Sales Monthly Summary — ${branchName} — ${year}`,
        fileName: `Sales-Monthly-Summary-${branchName}-${year}`,
        columns: [{ key: '__days', label: 'Days recorded', isCount: true }, ...SALES_MONTHLY_COLUMNS, { key: '__avg', label: 'Avg daily net sales' }],
        rows: rows.map((r) => ({ label: monthLabel(r.key), values: { ...r.totals, __days: r.dayCount, __avg: r.dayCount ? Math.round(r.totals.net_sales / r.dayCount) : 0 } })),
        total: { label: `${year} total`, values: { ...total.totals, __days: total.dayCount, __avg: total.dayCount ? Math.round(total.totals.net_sales / total.dayCount) : 0 } }
      })
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <SummaryShell
      title="Monthly Summary"
      subtitle={`${branchName} · Cash Receipts Journal totals per month`}
      years={years}
      year={year}
      setYear={setYear}
      onDownload={rows.length ? download : null}
      isDownloading={isDownloading}
    >
      {error && <p className="accountant-inventory-error" role="alert">{error}</p>}
      {isLoading ? (
        <p className="finance-empty">Loading sales…</p>
      ) : rows.length === 0 ? (
        <p className="finance-empty">No Cash Receipts Journal entries yet.</p>
      ) : (
        <>
          <div className="monthly-summary-kpis">
            <div><span>Net sales {year}</span><strong>{formatPesoCents(total.totals.net_sales)}</strong></div>
            <div><span>Gross sales</span><strong>{formatPesoCents(total.totals.gross_sales)}</strong></div>
            <div><span>Days recorded</span><strong>{total.dayCount}</strong></div>
            <div><span>Average per day</span><strong>{formatPesoCents(total.dayCount ? Math.round(total.totals.net_sales / total.dayCount) : 0)}</strong></div>
          </div>
          <MonthlyBars rows={rows} valueKey="net_sales" color="#267e69" goodWhenUp />
          <div className="cash-advance-table-wrap">
            <table className="cash-advance-table monthly-summary-table">
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col" className="num">Days</th>
                  {SALES_MONTHLY_COLUMNS.map((c) => <th key={c.key} scope="col" className="num">{c.label}</th>)}
                  <th scope="col" className="num">Avg / day</th>
                  <th scope="col" className="num">Net sales change</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key}>
                    <th scope="row">{monthLabel(r.key)}</th>
                    <td className="num">{r.dayCount}</td>
                    {SALES_MONTHLY_COLUMNS.map((c) => (
                      <td key={c.key} className={`num${c.strong ? ' strong' : ''}${c.signed && r.totals[c.key] < 0 ? ' negative' : ''}`}>
                        {formatPesoCents(r.totals[c.key])}
                      </td>
                    ))}
                    <td className="num">{formatPesoCents(r.dayCount ? Math.round(r.totals.net_sales / r.dayCount) : 0)}</td>
                    <td className="num">{i > 0 ? <ChangeBadge current={r.totals.net_sales} previous={rows[i - 1].totals.net_sales} /> : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{year} total</th>
                  <td className="num">{total.dayCount}</td>
                  {SALES_MONTHLY_COLUMNS.map((c) => <td key={c.key} className="num">{formatPesoCents(total.totals[c.key])}</td>)}
                  <td className="num">{formatPesoCents(total.dayCount ? Math.round(total.totals.net_sales / total.dayCount) : 0)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </SummaryShell>
  )
}

/** Cash Disbursement Journal totals per month, plus account titles by month. */
export function ExpenseMonthlySummary({ entries, isLoading, error, branchName }) {
  const allRows = useMemo(() => buildMonthlyRows(entries, EXPENSE_MONTHLY_COLUMNS), [entries])
  const { years, year, setYear } = useYearFilter(allRows)
  const rows = useMemo(() => allRows.filter((r) => r.key.startsWith(year)), [allRows, year])
  const total = useMemo(() => sumRows(rows, EXPENSE_MONTHLY_COLUMNS), [rows])
  const [isDownloading, setIsDownloading] = useState(false)

  // Account title × month amounts for the selected year, grouped by category.
  const accounts = useMemo(() => {
    const map = new Map()
    entries.forEach((entry) => {
      const key = monthKeyOf(entry.date)
      if (!key.startsWith(year)) return
      const title = String(entry.account_titles ?? '').trim() || 'Unassigned'
      const row = map.get(title) ?? { title, category: expenseCategory(title), months: {}, total: 0 }
      const amount = toCents(entry.total)
      row.months[key] = (row.months[key] ?? 0) + amount
      row.total += amount
      map.set(title, row)
    })
    return EXPENSE_CATEGORIES
      .map((category) => ({ ...category, accounts: [...map.values()].filter((a) => a.category === category.key).sort((a, b) => b.total - a.total) }))
      .filter((group) => group.accounts.length > 0)
  }, [entries, year])

  const download = async () => {
    setIsDownloading(true)
    try {
      const { downloadMonthlySummary } = await import('../lib/monthlySummaryXlsx')
      await downloadMonthlySummary({
        title: `Branch CDJ Monthly Summary — ${branchName} — ${year}`,
        fileName: `CDJ-Monthly-Summary-${branchName}-${year}`,
        columns: [{ key: '__count', label: 'Entries', isCount: true }, ...EXPENSE_MONTHLY_COLUMNS],
        rows: rows.map((r) => ({ label: monthLabel(r.key), values: { ...r.totals, __count: r.count } })),
        total: { label: `${year} total`, values: { ...total.totals, __count: total.count } },
        pivot: {
          sheetName: 'By account title',
          months: rows.map((r) => ({ key: r.key, label: monthLabel(r.key, 'short') })),
          groups: accounts.map((g) => ({ label: g.label, accounts: g.accounts.map((a) => ({ label: a.title, months: a.months, total: a.total })) }))
        }
      })
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <SummaryShell
      title="Monthly Summary"
      subtitle={`${branchName} · Cash Disbursement Journal totals per month`}
      years={years}
      year={year}
      setYear={setYear}
      onDownload={rows.length ? download : null}
      isDownloading={isDownloading}
    >
      {error && <p className="accountant-inventory-error" role="alert">{error}</p>}
      {isLoading ? (
        <p className="finance-empty">Loading expenses…</p>
      ) : rows.length === 0 ? (
        <p className="finance-empty">No Cash Disbursement Journal entries yet.</p>
      ) : (
        <>
          <div className="monthly-summary-kpis">
            <div><span>Expenses {year}</span><strong>{formatPesoCents(total.totals.total)}</strong></div>
            <div><span>Entries</span><strong>{total.count}</strong></div>
            <div><span>Monthly average</span><strong>{formatPesoCents(Math.round(total.totals.total / rows.length))}</strong></div>
            <div><span>Paid in cash</span><strong>{total.totals.total ? `${((total.totals.cash / total.totals.total) * 100).toFixed(0)}%` : '—'}</strong></div>
          </div>
          <MonthlyBars rows={rows} valueKey="total" color="#d07a3a" goodWhenUp={false} />
          <div className="cash-advance-table-wrap">
            <table className="cash-advance-table monthly-summary-table">
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col" className="num">Entries</th>
                  {EXPENSE_MONTHLY_COLUMNS.map((c) => <th key={c.key} scope="col" className="num">{c.label}</th>)}
                  <th scope="col" className="num">Change</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key}>
                    <th scope="row">{monthLabel(r.key)}</th>
                    <td className="num">{r.count}</td>
                    {EXPENSE_MONTHLY_COLUMNS.map((c) => (
                      <td key={c.key} className={`num${c.strong ? ' strong' : ''}`}>{formatPesoCents(r.totals[c.key])}</td>
                    ))}
                    <td className="num">{i > 0 ? <ChangeBadge current={r.totals.total} previous={rows[i - 1].totals.total} goodWhenUp={false} /> : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{year} total</th>
                  <td className="num">{total.count}</td>
                  {EXPENSE_MONTHLY_COLUMNS.map((c) => <td key={c.key} className="num">{formatPesoCents(total.totals[c.key])}</td>)}
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          <h4 className="monthly-summary-subheading">By account title</h4>
          <div className="cash-advance-table-wrap">
            <table className="cash-advance-table monthly-summary-table monthly-summary-pivot">
              <thead>
                <tr>
                  <th scope="col">Account title</th>
                  {rows.map((r) => <th key={r.key} scope="col" className="num">{monthLabel(r.key, 'short')}</th>)}
                  <th scope="col" className="num">Total</th>
                  <th scope="col" className="num">Latest change</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((group) => {
                  const groupTotal = group.accounts.reduce((n, a) => n + a.total, 0)
                  return (
                    <Fragment key={group.key}>
                      <tr className="monthly-summary-group">
                        <th scope="rowgroup" colSpan={rows.length + 3}>
                          <span style={{ background: group.color }} />
                          {group.label}
                          <em>{formatPesoCents(groupTotal)}</em>
                        </th>
                      </tr>
                      {group.accounts.map((a) => {
                        const last = rows[rows.length - 1]?.key
                        const before = rows[rows.length - 2]?.key
                        return (
                          <tr key={a.title}>
                            <th scope="row">{a.title}</th>
                            {rows.map((r) => <td key={r.key} className="num">{a.months[r.key] ? formatPesoCents(a.months[r.key]) : '—'}</td>)}
                            <td className="num strong">{formatPesoCents(a.total)}</td>
                            <td className="num">
                              {before ? <ChangeBadge value={percentChange(a.months[last] ?? 0, a.months[before] ?? 0)} current={a.months[last] ?? 0} previous={a.months[before] ?? 0} goodWhenUp={false} /> : '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </SummaryShell>
  )
}
