import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Download, Lightbulb, Printer, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react'
import {
  listTafiAdminBranchCDJEntries,
  listTafiAdminBranchCashReceiptsJournalEntries,
  listTafiAdminBranches
} from '../../lib/supabase'
import {
  EXPENSE_CATEGORIES,
  accountComparison,
  availableMonths,
  combineSummaries,
  comparisonWindow,
  formatPercent,
  formatPesoCents,
  monthLabel,
  percentChange,
  periodLabel,
  summarizePeriod
} from '../../lib/branchFinance'
import { ChangeBadge, CompareBars, KpiCard, ShareBar } from '../../components/financeCharts'
import { withoutHeadOffice } from '../../lib/branches'

const SALES_COLOR = '#267e69'
const EXPENSE_COLOR = '#d07a3a'
const HIGH_EXPENSE_RATIO = 70

function buildInsights({ total, previousTotal, branchRows, accounts, currentLabel, previousLabel }) {
  const insights = []
  const salesChange = percentChange(total.current.netSales, previousTotal.netSales)
  const expenseChange = percentChange(total.current.expense, previousTotal.expense)

  if (salesChange !== null) {
    insights.push({
      tone: salesChange >= 0 ? 'good' : 'bad',
      text: `Net sales across all branches are ${salesChange >= 0 ? 'up' : 'down'} ${Math.abs(salesChange).toFixed(1)}% (${formatPesoCents(total.current.netSales)} vs ${formatPesoCents(previousTotal.netSales)}).`
    })
  }
  if (expenseChange !== null) {
    insights.push({
      tone: expenseChange <= 0 ? 'good' : 'bad',
      text: `Total expenses are ${expenseChange >= 0 ? 'up' : 'down'} ${Math.abs(expenseChange).toFixed(1)}% compared with ${previousLabel}.`
    })
  }

  const movers = branchRows
    .map((row) => ({ row, change: row.current.expense - row.previous.expense }))
    .filter(({ row }) => row.previous.expense > 0 || row.current.expense > 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
  if (movers[0] && movers[0].change !== 0) {
    const { row, change } = movers[0]
    insights.push({
      tone: change > 0 ? 'bad' : 'good',
      text: `${row.name} had the biggest expense change: ${change > 0 ? '+' : '−'}${formatPesoCents(Math.abs(change))} (${formatPercent(percentChange(row.current.expense, row.previous.expense))}).`
    })
  }

  const rising = [...accounts].filter((a) => a.change > 0).sort((a, b) => b.change - a.change)[0]
  if (rising) {
    insights.push({ tone: 'bad', text: `Largest expense increase: ${rising.title} (+${formatPesoCents(rising.change)}).` })
  }
  const falling = [...accounts].filter((a) => a.change < 0).sort((a, b) => a.change - b.change)[0]
  if (falling) {
    insights.push({ tone: 'good', text: `Largest expense decrease: ${falling.title} (−${formatPesoCents(Math.abs(falling.change))}).` })
  }

  branchRows
    .filter((row) => row.current.expenseRatio !== null && row.current.expenseRatio >= HIGH_EXPENSE_RATIO)
    .forEach((row) => {
      insights.push({
        tone: 'warn',
        text: `${row.name}: expenses are ${row.current.expenseRatio.toFixed(0)}% of net sales in ${currentLabel}.`
      })
    })

  branchRows
    .filter((row) => row.previous.salesCount > 0 && row.current.salesCount === 0)
    .forEach((row) => insights.push({ tone: 'warn', text: `${row.name} has no sales recorded for ${currentLabel} yet.` }))

  return insights
}

export default function TafiOverviewReport({
  sessionToken,
  roleLabel = 'TAFI Admin',
  listBranches = listTafiAdminBranches,
  listSalesEntries = listTafiAdminBranchCashReceiptsJournalEntries,
  listExpenseEntries = listTafiAdminBranchCDJEntries
}) {
  const [data, setData] = useState({ branches: [], isLoading: true, error: '', loadedAt: null })
  const [reloadKey, setReloadKey] = useState(0)
  const [selectedMonth, setSelectedMonth] = useState('')
  const [mode, setMode] = useState('to-date')
  const [accountBranch, setAccountBranch] = useState('all')
  const [showAllAccounts, setShowAllAccounts] = useState(false)
  const [isExporting, setIsExporting] = useState(false)

  useEffect(() => {
    let isCurrent = true
    const load = async () => {
      setData((current) => ({ ...current, isLoading: true, error: '' }))
      if (!sessionToken) {
        setData({ branches: [], isLoading: false, error: `${roleLabel} session is unavailable. Please sign in again.`, loadedAt: null })
        return
      }
      const branchResult = await listBranches(sessionToken)
      if (!isCurrent) return
      if (branchResult.error) {
        setData({ branches: [], isLoading: false, error: branchResult.error.message, loadedAt: null })
        return
      }
      const branches = await Promise.all(withoutHeadOffice(branchResult.data).map(async (branch) => {
        const [sales, expenses] = await Promise.all([
          listSalesEntries(sessionToken, branch.branch_id),
          listExpenseEntries(sessionToken, branch.branch_id)
        ])
        return {
          id: branch.branch_id,
          name: branch.branch_name,
          sales: sales.data ?? [],
          expenses: expenses.data ?? [],
          error: sales.error?.message || expenses.error?.message || ''
        }
      }))
      if (!isCurrent) return
      setData({ branches, isLoading: false, error: '', loadedAt: new Date() })
    }
    void load()
    return () => {
      isCurrent = false
    }
  }, [listBranches, listExpenseEntries, listSalesEntries, reloadKey, roleLabel, sessionToken])

  const months = useMemo(
    () => availableMonths(data.branches.flatMap((b) => [b.sales, b.expenses])),
    [data.branches]
  )
  const monthKey = months.includes(selectedMonth) ? selectedMonth : months[0] ?? ''
  const period = useMemo(() => (monthKey ? comparisonWindow(monthKey, mode) : null), [monthKey, mode])
  const currentLabel = period ? periodLabel(period.currentKey, period.dayLimit) : ''
  const previousLabel = period ? periodLabel(period.previousKey, period.dayLimit) : ''

  const report = useMemo(() => {
    if (!period) return null
    const branchRows = data.branches
      .map((branch) => ({
        id: branch.id,
        name: branch.name,
        error: branch.error,
        current: summarizePeriod(branch.sales, branch.expenses, period.currentKey, period.dayLimit),
        previous: summarizePeriod(branch.sales, branch.expenses, period.previousKey, period.dayLimit)
      }))
      // Hide branches with nothing in either month (e.g. head office without journals).
      .filter((row) => row.error || row.current.salesCount + row.current.expenseCount + row.previous.salesCount + row.previous.expenseCount > 0)
      .sort((a, b) => b.current.netSales - a.current.netSales || a.name.localeCompare(b.name))

    const current = combineSummaries(branchRows.map((r) => r.current))
    const previous = combineSummaries(branchRows.map((r) => r.previous))
    const total = { current, previous }

    const accountSource = accountBranch === 'all' ? total : branchRows.find((r) => r.id === accountBranch) ?? total
    const accounts = accountComparison(accountSource.current, accountSource.previous)
    const allAccounts = accountComparison(current, previous)

    return {
      branchRows,
      total,
      accounts,
      insights: buildInsights({ total, previousTotal: previous, branchRows, accounts: allAccounts, currentLabel, previousLabel })
    }
  }, [accountBranch, currentLabel, data.branches, previousLabel, period])

  const handleExport = async () => {
    if (!report) return
    setIsExporting(true)
    try {
      const { downloadSalesExpenseReport } = await import('./tafiSalesExpenseReportXlsx')
      await downloadSalesExpenseReport({
        currentLabel,
        previousLabel,
        branchRows: report.branchRows,
        total: report.total,
        accounts: accountComparison(report.total.current, report.total.previous),
        insights: report.insights
      })
    } finally {
      setIsExporting(false)
    }
  }

  const branchErrors = data.branches.filter((b) => b.error)
  const visibleAccounts = report ? (showAllAccounts ? report.accounts : report.accounts.slice(0, 12)) : []
  const currentShort = period ? periodLabel(period.currentKey, period.dayLimit) : ''

  return (
    <section className="finance-report" aria-labelledby="finance-report-heading">
      <header className="finance-report-header">
        <div>
          <p className="branch-overview-heading-label">{roleLabel.toUpperCase()} REPORT</p>
          <h2 id="finance-report-heading">Sales &amp; Expense Report</h2>
          <p className="branch-analytics-page-description">
            All branches · {currentLabel || 'Loading'}{previousLabel ? ` vs ${previousLabel}` : ''}
          </p>
        </div>
        <div className="finance-report-controls">
          <label>
            <span>Month</span>
            <select value={monthKey} onChange={(e) => setSelectedMonth(e.target.value)} disabled={data.isLoading}>
              {months.map((key) => <option key={key} value={key}>{monthLabel(key)}</option>)}
            </select>
          </label>
          <div className="finance-segmented" role="group" aria-label="Comparison period">
            <button type="button" className={mode === 'to-date' ? 'active' : ''} onClick={() => setMode('to-date')}
              title="For the current month, compare the same number of days in both months">
              Same days
            </button>
            <button type="button" className={mode === 'full' ? 'active' : ''} onClick={() => setMode('full')}>Full month</button>
          </div>
          <button type="button" className="finance-icon-button" onClick={() => setReloadKey((k) => k + 1)} disabled={data.isLoading} aria-label="Refresh report">
            <RefreshCw size={16} aria-hidden="true" className={data.isLoading ? 'finance-spin' : ''} />
          </button>
          <button type="button" className="finance-icon-button" onClick={() => period && globalThis.print()} disabled={!report} aria-label="Print report">
            <Printer size={16} aria-hidden="true" />
          </button>
          <button type="button" className="finance-primary-button" onClick={handleExport} disabled={!report || isExporting || data.isLoading}>
            <Download size={16} aria-hidden="true" />
            {isExporting ? 'Preparing…' : 'Download Excel'}
          </button>
        </div>
      </header>

      {data.error && <p className="cash-advance-message error" role="alert">{data.error}</p>}
      {branchErrors.length > 0 && (
        <p className="cash-advance-message error" role="alert">
          Some branch data could not be loaded: {branchErrors.map((b) => `${b.name} (${b.error})`).join('; ')}
        </p>
      )}
      {data.isLoading && <p className="branch-analytics-loading" role="status">Loading every branch’s sales and expense journals…</p>}
      {period?.isPartial && !data.isLoading && (
        <p className="finance-note">
          {monthLabel(period.currentKey)} is still in progress, so it is compared day-for-day with the same days of {monthLabel(period.previousKey)}. Choose “Full month” to compare whole months.
        </p>
      )}

      {report && !data.isLoading && (
        <>
          <div className="finance-kpi-grid">
            <KpiCard label="Net sales" current={report.total.current.netSales} previous={report.total.previous.netSales} previousLabel={previousLabel} tone="sales" />
            <KpiCard label="Expenses" current={report.total.current.expense} previous={report.total.previous.expense} previousLabel={previousLabel} goodWhenUp={false} tone="expense" />
            <KpiCard label="Net (sales − expenses)" current={report.total.current.net} previous={report.total.previous.net} previousLabel={previousLabel} tone="net" />
            <KpiCard
              label="Expense ratio"
              current={report.total.current.expenseRatio ?? 0}
              previous={report.total.previous.expenseRatio ?? 0}
              previousLabel={previousLabel}
              goodWhenUp={false}
              format={(v) => `${v.toFixed(1)}%`}
              hint="Expenses as a share of net sales"
            />
          </div>

          {report.insights.length > 0 && (
            <section className="finance-card finance-insights" data-part="finance-report#insights" aria-labelledby="finance-insights-heading">
              <header className="finance-card-header">
                <Lightbulb size={18} aria-hidden="true" />
                <h3 id="finance-insights-heading">Highlights</h3>
              </header>
              <ul>
                {report.insights.map((insight, index) => {
                  const Icon = insight.tone === 'good' ? TrendingUp : insight.tone === 'bad' ? TrendingDown : AlertTriangle
                  return (
                    <li key={index} className={`finance-insight-${insight.tone}`}>
                      <Icon size={15} aria-hidden="true" />
                      <span>{insight.text}</span>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <section className="finance-card" data-part="finance-report#branches" aria-labelledby="finance-branch-heading">
            <header className="finance-card-header">
              <h3 id="finance-branch-heading">Branch comparison</h3>
              <span>{currentLabel} vs {previousLabel}</span>
            </header>
            {report.branchRows.length === 0 ? (
              <p className="finance-empty">No sales or expenses are recorded for these months.</p>
            ) : (
              <div className="finance-table-scroll">
                <table className="finance-table">
                  <thead>
                    <tr>
                      <th rowSpan={2}>Branch</th>
                      <th colSpan={3} className="finance-th-group finance-th-sales">Net sales</th>
                      <th colSpan={3} className="finance-th-group finance-th-expense">Expenses</th>
                      <th rowSpan={2} className="num">Net</th>
                      <th rowSpan={2} className="num">Expense ratio</th>
                    </tr>
                    <tr>
                      <th className="num">{previousLabel}</th>
                      <th className="num">{currentShort}</th>
                      <th className="num">Change</th>
                      <th className="num">{previousLabel}</th>
                      <th className="num">{currentShort}</th>
                      <th className="num">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.branchRows.map((row) => (
                      <tr key={row.id}>
                        <th scope="row">{row.name}</th>
                        <td className="num muted">{formatPesoCents(row.previous.netSales)}</td>
                        <td className="num strong">{formatPesoCents(row.current.netSales)}</td>
                        <td className="num"><ChangeBadge current={row.current.netSales} previous={row.previous.netSales} /></td>
                        <td className="num muted">{formatPesoCents(row.previous.expense)}</td>
                        <td className="num strong">{formatPesoCents(row.current.expense)}</td>
                        <td className="num"><ChangeBadge current={row.current.expense} previous={row.previous.expense} goodWhenUp={false} /></td>
                        <td className={`num strong ${row.current.net < 0 ? 'negative' : ''}`}>{formatPesoCents(row.current.net)}</td>
                        <td className={`num ${row.current.expenseRatio >= HIGH_EXPENSE_RATIO ? 'negative' : ''}`}>
                          {row.current.expenseRatio === null ? '—' : `${row.current.expenseRatio.toFixed(1)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">All branches</th>
                      <td className="num">{formatPesoCents(report.total.previous.netSales)}</td>
                      <td className="num">{formatPesoCents(report.total.current.netSales)}</td>
                      <td className="num"><ChangeBadge current={report.total.current.netSales} previous={report.total.previous.netSales} /></td>
                      <td className="num">{formatPesoCents(report.total.previous.expense)}</td>
                      <td className="num">{formatPesoCents(report.total.current.expense)}</td>
                      <td className="num"><ChangeBadge current={report.total.current.expense} previous={report.total.previous.expense} goodWhenUp={false} /></td>
                      <td className={`num ${report.total.current.net < 0 ? 'negative' : ''}`}>{formatPesoCents(report.total.current.net)}</td>
                      <td className="num">{report.total.current.expenseRatio === null ? '—' : `${report.total.current.expenseRatio.toFixed(1)}%`}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          <div className="finance-two-column">
            <section className="finance-card" data-part="finance-report#expense-by-branch" aria-labelledby="finance-expense-branch-heading">
              <header className="finance-card-header">
                <h3 id="finance-expense-branch-heading">Expenses by branch</h3>
                <span>Month vs month</span>
              </header>
              <CompareBars
                rows={report.branchRows.map((r) => ({ key: r.id, label: r.name, current: r.current.expense, previous: r.previous.expense }))}
                currentLabel={currentShort}
                previousLabel={previousLabel}
                color={EXPENSE_COLOR}
                goodWhenUp={false}
              />
            </section>
            <section className="finance-card" data-part="finance-report#sales-by-branch" aria-labelledby="finance-sales-branch-heading">
              <header className="finance-card-header">
                <h3 id="finance-sales-branch-heading">Net sales by branch</h3>
                <span>Month vs month</span>
              </header>
              <CompareBars
                rows={report.branchRows.map((r) => ({ key: r.id, label: r.name, current: r.current.netSales, previous: r.previous.netSales }))}
                currentLabel={currentShort}
                previousLabel={previousLabel}
                color={SALES_COLOR}
              />
            </section>
          </div>

          <section className="finance-card" data-part="finance-report#categories" aria-labelledby="finance-category-heading">
            <header className="finance-card-header">
              <h3 id="finance-category-heading">Where the money went</h3>
              <span>Expense categories · all branches</span>
            </header>
            <ShareBar items={EXPENSE_CATEGORIES.map((c) => ({ ...c, value: report.total.current.byCategory[c.key] }))} />
            <CompareBars
              rows={EXPENSE_CATEGORIES
                .map((c) => ({ key: c.key, label: c.label, current: report.total.current.byCategory[c.key], previous: report.total.previous.byCategory[c.key] }))
                .filter((r) => r.current > 0 || r.previous > 0)}
              currentLabel={currentShort}
              previousLabel={previousLabel}
              color={EXPENSE_COLOR}
              goodWhenUp={false}
            />
          </section>

          <section className="finance-card" data-part="finance-report#accounts" aria-labelledby="finance-accounts-heading">
            <header className="finance-card-header">
              <h3 id="finance-accounts-heading">Expense accounts</h3>
              <label className="finance-inline-select">
                <span>Branch</span>
                <select value={accountBranch} onChange={(e) => setAccountBranch(e.target.value)}>
                  <option value="all">All branches</option>
                  {report.branchRows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </label>
            </header>
            {report.accounts.length === 0 ? (
              <p className="finance-empty">No expenses recorded for these months.</p>
            ) : (
              <>
                <div className="finance-table-scroll">
                  <table className="finance-table">
                    <thead>
                      <tr>
                        <th>Account title</th>
                        <th>Category</th>
                        <th className="num">{previousLabel}</th>
                        <th className="num">{currentShort}</th>
                        <th className="num">Difference</th>
                        <th className="num">Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleAccounts.map((a) => (
                        <tr key={a.title}>
                          <th scope="row">{a.title}</th>
                          <td className="muted">{EXPENSE_CATEGORIES.find((c) => c.key === a.category)?.label}</td>
                          <td className="num muted">{formatPesoCents(a.previous)}</td>
                          <td className="num strong">{formatPesoCents(a.current)}</td>
                          <td className={`num ${a.change > 0 ? 'negative' : a.change < 0 ? 'positive' : ''}`}>
                            {a.change === 0 ? '—' : `${a.change > 0 ? '+' : '−'}${formatPesoCents(Math.abs(a.change))}`}
                          </td>
                          <td className="num"><ChangeBadge current={a.current} previous={a.previous} goodWhenUp={false} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {report.accounts.length > 12 && (
                  <button type="button" className="finance-link-button" onClick={() => setShowAllAccounts((v) => !v)}>
                    {showAllAccounts ? 'Show top 12' : `Show all ${report.accounts.length} accounts`}
                  </button>
                )}
              </>
            )}
          </section>

          {data.loadedAt && (
            <p className="finance-footnote">
              Sales from the Cash Receipts Journal (net sales); expenses from the Cash Disbursement Journal. Updated {data.loadedAt.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}.
            </p>
          )}
        </>
      )}
    </section>
  )
}
