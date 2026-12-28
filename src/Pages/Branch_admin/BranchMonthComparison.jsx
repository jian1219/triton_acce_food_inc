import { useMemo, useState } from 'react'
import { CalendarRange } from 'lucide-react'
import {
  EXPENSE_CATEGORIES,
  accountComparison,
  availableMonths,
  comparisonWindow,
  daysInMonth,
  formatPesoCents,
  monthLabel,
  periodLabel,
  summarizePeriod
} from '../../lib/branchFinance'
import { ChangeBadge, CompareBars, KpiCard, ShareBar } from '../../components/financeCharts'

const EXPENSE_COLOR = '#d07a3a'

/** This month vs previous month for one branch: KPIs, expense categories, top accounts, checks. */
export default function BranchMonthComparison({ sales, expenses, isLoading, error }) {
  const [selectedMonth, setSelectedMonth] = useState('')
  const [mode, setMode] = useState('to-date')

  const months = useMemo(() => availableMonths([sales, expenses]), [sales, expenses])
  const monthKey = months.includes(selectedMonth) ? selectedMonth : months[0] ?? ''
  const period = useMemo(() => (monthKey ? comparisonWindow(monthKey, mode) : null), [monthKey, mode])

  const view = useMemo(() => {
    if (!period) return null
    const current = summarizePeriod(sales, expenses, period.currentKey, period.dayLimit)
    const previous = summarizePeriod(sales, expenses, period.previousKey, period.dayLimit)
    return { current, previous, accounts: accountComparison(current, previous) }
  }, [expenses, period, sales])

  if (!period || !view) return null
  const currentLabel = periodLabel(period.currentKey, period.dayLimit)
  const previousLabel = periodLabel(period.previousKey, period.dayLimit)
  const { current, previous, accounts } = view
  const periodDays = period.dayLimit ?? daysInMonth(period.currentKey)
  const missingSalesDays = Math.max(0, periodDays - current.salesDays)
  const rising = accounts.filter((a) => a.change > 0).sort((a, b) => b.change - a.change).slice(0, 3)

  const checks = []
  if (current.expenseRatio !== null) {
    checks.push({
      tone: current.expenseRatio >= 70 ? 'bad' : current.expenseRatio >= 50 ? 'warn' : 'good',
      text: `Expenses are ${current.expenseRatio.toFixed(0)}% of net sales${previous.expenseRatio !== null ? ` (was ${previous.expenseRatio.toFixed(0)}%)` : ''}.`
    })
  }
  if (missingSalesDays > 0) {
    checks.push({ tone: 'warn', text: `${missingSalesDays} of ${periodDays} days in ${currentLabel} have no sales entry yet.` })
  } else if (current.salesDays > 0) {
    checks.push({ tone: 'good', text: `Sales are recorded for every day of ${currentLabel}.` })
  }
  rising.forEach((a) => checks.push({ tone: 'bad', text: `${a.title} went up by ${formatPesoCents(a.change)}.` }))

  return (
    <section data-part="branch-analytics#compare" className="finance-card finance-branch-compare" aria-labelledby="branch-month-compare-heading">
      <header className="finance-card-header finance-card-header-wrap">
        <CalendarRange size={18} aria-hidden="true" />
        <div className="finance-card-title">
          <h3 id="branch-month-compare-heading">Month vs month</h3>
          <span>{currentLabel} vs {previousLabel}</span>
        </div>
        <div className="finance-report-controls">
          <label>
            <span>Month</span>
            <select value={monthKey} onChange={(e) => setSelectedMonth(e.target.value)} disabled={isLoading}>
              {months.map((key) => <option key={key} value={key}>{monthLabel(key)}</option>)}
            </select>
          </label>
          <div className="finance-segmented" role="group" aria-label="Comparison period">
            <button type="button" className={mode === 'to-date' ? 'active' : ''} onClick={() => setMode('to-date')}>Same days</button>
            <button type="button" className={mode === 'full' ? 'active' : ''} onClick={() => setMode('full')}>Full month</button>
          </div>
        </div>
      </header>

      {error && <p className="branch-analytics-error" role="alert">{error}</p>}
      {isLoading ? (
        <p className="finance-empty">Loading…</p>
      ) : (
        <>
          {period.isPartial && (
            <p className="finance-note">This month is still in progress, so it is compared with the same days of last month.</p>
          )}
          <div className="finance-kpi-grid">
            <KpiCard label="Net sales" current={current.netSales} previous={previous.netSales} previousLabel={previousLabel} tone="sales" />
            <KpiCard label="Expenses" current={current.expense} previous={previous.expense} previousLabel={previousLabel} goodWhenUp={false} tone="expense" />
            <KpiCard label="Net (sales − expenses)" current={current.net} previous={previous.net} previousLabel={previousLabel} tone="net" />
            <KpiCard
              label="Average daily sales"
              current={current.averageDailySales}
              previous={previous.averageDailySales}
              previousLabel={previousLabel}
              hint={`${current.salesDays} day${current.salesDays === 1 ? '' : 's'} with sales`}
            />
          </div>

          <div className="finance-two-column">
            <div className="finance-subcard">
              <h4>Expenses by category</h4>
              <ShareBar items={EXPENSE_CATEGORIES.map((c) => ({ ...c, value: current.byCategory[c.key] }))} />
              <CompareBars
                rows={EXPENSE_CATEGORIES
                  .map((c) => ({ key: c.key, label: c.label, current: current.byCategory[c.key], previous: previous.byCategory[c.key] }))
                  .filter((r) => r.current > 0 || r.previous > 0)}
                currentLabel={currentLabel}
                previousLabel={previousLabel}
                color={EXPENSE_COLOR}
                goodWhenUp={false}
                emptyMessage="No expenses recorded for these months."
              />
            </div>
            <div className="finance-subcard">
              <h4>Top expense accounts</h4>
              {accounts.length === 0 ? (
                <p className="finance-empty">No expenses recorded for these months.</p>
              ) : (
                <table className="finance-table finance-table-compact">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th className="num">{previousLabel}</th>
                      <th className="num">{currentLabel}</th>
                      <th className="num">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.slice(0, 8).map((a) => (
                      <tr key={a.title}>
                        <th scope="row">{a.title}</th>
                        <td className="num muted">{formatPesoCents(a.previous)}</td>
                        <td className="num strong">{formatPesoCents(a.current)}</td>
                        <td className="num"><ChangeBadge current={a.current} previous={a.previous} goodWhenUp={false} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {checks.length > 0 && (
                <>
                  <h4 className="finance-subcard-gap">Things to check</h4>
                  <ul className="finance-checks">
                    {checks.map((c, i) => <li key={i} className={`finance-insight-${c.tone}`}>{c.text}</li>)}
                  </ul>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  )
}
