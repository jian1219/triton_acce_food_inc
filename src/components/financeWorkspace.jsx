/* eslint-disable react-refresh/only-export-components */
import { useMemo } from 'react'
import { Building2, CalendarCheck2, Receipt, TrendingUp, Wallet } from 'lucide-react'
import {
  EXPENSE_CATEGORIES,
  comparisonWindow,
  daysInMonth,
  formatPesoCents,
  manilaToday,
  monthKeyOf,
  periodLabel,
  summarizePeriod,
  toCents
} from '../lib/branchFinance'
import { ChangeBadge, ShareBar } from './financeCharts'

/** Gradient page header with branch buttons; the snapshot goes in children. */
export function FinanceBranchHero({
  eyebrow,
  title,
  description,
  icon: Icon = Receipt,
  tone = 'sales',
  branches,
  selectedBranchId,
  onSelectBranch,
  isLoadingBranches,
  disabled,
  actions,
  children
}) {
  return (
    <header className={`finance-hero finance-hero-${tone}`}>
      <div className="finance-hero-top">
        <span className="finance-hero-icon"><Icon size={22} aria-hidden="true" /></span>
        <div className="finance-hero-copy">
          <p>{eyebrow}</p>
          <h2>{title}</h2>
          {description && <span>{description}</span>}
        </div>
        {actions && <div className="finance-hero-actions">{actions}</div>}
      </div>
      {branches && (
      <div className="finance-hero-branches" role="radiogroup" aria-label="Branch">
        {isLoadingBranches && <span className="finance-hero-branch is-loading">Loading branches…</span>}
        {!isLoadingBranches && branches.length === 0 && <span className="finance-hero-branch is-loading">No branches available</span>}
        {branches.map((branch) => {
          const active = branch.branch_id === selectedBranchId
          return (
            <button
              key={branch.branch_id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`finance-hero-branch${active ? ' active' : ''}`}
              onClick={() => !active && onSelectBranch(branch.branch_id)}
              disabled={disabled}
            >
              <Building2 size={14} aria-hidden="true" />
              {branch.branch_name}
            </button>
          )
        })}
      </div>
      )}
      {children}
    </header>
  )
}

function SnapshotTile({ icon: Icon, label, value, footer, badge }) {
  return (
    <div className="finance-snapshot-tile">
      <span className="finance-snapshot-label">
        <Icon size={14} aria-hidden="true" />
        {label}
        {badge}
      </span>
      <strong>{value}</strong>
      {footer && <small>{footer}</small>}
    </div>
  )
}

function useMonthWindow() {
  return useMemo(() => {
    const key = monthKeyOf(manilaToday())
    const period = comparisonWindow(key, 'to-date')
    return {
      ...period,
      currentLabel: periodLabel(period.currentKey, period.dayLimit),
      previousLabel: periodLabel(period.previousKey, period.dayLimit)
    }
  }, [])
}

export const SALES_SECTION_TITLES = {
  'sales-crj': ['Cash Receipts Journal', 'Daily sales entries, targets and cash count'],
  'sales-deposit': ['Deposits', 'Bank deposits of each day’s cash sales'],
  'sales-transactions': ['Transactions', 'GCash and Foodpanda transactions'],
  'sales-discounts': ['Discounts', 'Senior, PWD and other sales discounts'],
  'sales-summary': ['Sales Summary', 'Daily summary of the Cash Receipts Journal'],
  'sales-monthly': ['Monthly Summary', 'Cash Receipts Journal totals for each month']
}

const SALES_MIX = [
  { key: 'net_cash_sales', label: 'Cash', color: '#7be0b6' },
  { key: 'gcash', label: 'GCash', color: '#8cc7ea' },
  { key: 'food_panda', label: 'Foodpanda', color: '#f7a8c8' },
  { key: 'creditable_withholding_tax', label: 'CWT', color: '#c9b8f0' }
]

/** This month so far vs the same days last month, from Cash Receipts Journal rows. */
export function SalesSnapshot({ entries, isLoading, error }) {
  const period = useMonthWindow()
  const view = useMemo(() => {
    const current = summarizePeriod(entries, [], period.currentKey, period.dayLimit)
    const previous = summarizePeriod(entries, [], period.previousKey, period.dayLimit)
    const rows = entries.filter((row) => monthKeyOf(row.date) === period.currentKey)
    const mix = SALES_MIX.map((item) => ({
      ...item,
      value: rows.reduce((sum, row) => sum + Math.max(0, toCents(row[item.key])), 0)
    }))
    const best = rows.reduce((top, row) => (toCents(row.net_sales) > toCents(top?.net_sales) ? row : top), null)
    const difference = rows.reduce((sum, row) => sum + toCents(row.difference), 0)
    return { current, previous, mix, best, difference }
  }, [entries, period])

  if (error) return <p className="finance-hero-message">{error}</p>
  const expectedDays = period.dayLimit ?? daysInMonth(period.currentKey)
  const missing = Math.max(0, expectedDays - view.current.salesDays)

  return (
    <div className={`finance-snapshot${isLoading ? ' is-loading' : ''}`} aria-live="polite">
      <SnapshotTile
        icon={TrendingUp}
        label={`Net sales · ${period.currentLabel}`}
        value={isLoading ? '…' : formatPesoCents(view.current.netSales)}
        badge={!isLoading && <ChangeBadge current={view.current.netSales} previous={view.previous.netSales} />}
        footer={`${period.previousLabel}: ${formatPesoCents(view.previous.netSales)}`}
      />
      <SnapshotTile
        icon={Wallet}
        label="Average per day"
        value={isLoading ? '…' : formatPesoCents(view.current.averageDailySales)}
        badge={!isLoading && <ChangeBadge current={view.current.averageDailySales} previous={view.previous.averageDailySales} />}
        footer={view.best ? `Best day: ${view.best.date.slice(5)} · ${formatPesoCents(toCents(view.best.net_sales))}` : 'No entries yet'}
      />
      <SnapshotTile
        icon={CalendarCheck2}
        label="Days recorded"
        value={isLoading ? '…' : `${view.current.salesDays} / ${expectedDays}`}
        footer={missing > 0 ? `${missing} day${missing === 1 ? '' : 's'} not entered yet` : 'Every day is entered'}
      />
      <div className="finance-snapshot-tile finance-snapshot-mix">
        <span className="finance-snapshot-label"><Receipt size={14} aria-hidden="true" />How customers paid</span>
        {isLoading ? <strong>…</strong> : <ShareBar items={view.mix} />}
        {!isLoading && view.mix.every((m) => m.value === 0) && <small>No sales this month yet</small>}
        {!isLoading && view.difference !== 0 && (
          <small className={view.difference < 0 ? 'is-short' : ''}>
            Cash count {view.difference < 0 ? 'short' : 'over'} by {formatPesoCents(Math.abs(view.difference))} this month
          </small>
        )}
      </div>
    </div>
  )
}

/** This month so far vs the same days last month, from Cash Disbursement Journal rows. */
export function ExpenseSnapshot({ entries, isLoading, error }) {
  const period = useMonthWindow()
  const view = useMemo(() => {
    const current = summarizePeriod([], entries, period.currentKey, period.dayLimit)
    const previous = summarizePeriod([], entries, period.previousKey, period.dayLimit)
    const categories = EXPENSE_CATEGORIES.map((c) => ({ ...c, value: current.byCategory[c.key] }))
    const topCategory = [...categories].sort((a, b) => b.value - a.value)[0]
    const payees = new Map()
    entries
      .filter((row) => monthKeyOf(row.date) === period.currentKey)
      .forEach((row) => {
        const name = String(row.payee_supplier ?? '').trim() || 'Unnamed payee'
        payees.set(name, (payees.get(name) ?? 0) + toCents(row.total))
      })
    const topPayee = [...payees.entries()].sort((a, b) => b[1] - a[1])[0]
    return { current, previous, categories, topCategory, topPayee }
  }, [entries, period])

  if (error) return <p className="finance-hero-message">{error}</p>

  return (
    <div className={`finance-snapshot${isLoading ? ' is-loading' : ''}`} aria-live="polite">
      <SnapshotTile
        icon={Wallet}
        label={`Expenses · ${period.currentLabel}`}
        value={isLoading ? '…' : formatPesoCents(view.current.expense)}
        badge={!isLoading && <ChangeBadge current={view.current.expense} previous={view.previous.expense} goodWhenUp={false} />}
        footer={`${period.previousLabel}: ${formatPesoCents(view.previous.expense)}`}
      />
      <SnapshotTile
        icon={Receipt}
        label="Entries this month"
        value={isLoading ? '…' : view.current.expenseCount}
        footer={view.current.expenseCount ? `Avg ${formatPesoCents(Math.round(view.current.expense / view.current.expenseCount))} per entry` : 'No entries yet'}
      />
      <SnapshotTile
        icon={Building2}
        label="Biggest payee"
        value={isLoading ? '…' : view.topPayee ? formatPesoCents(view.topPayee[1]) : '—'}
        footer={view.topPayee ? view.topPayee[0] : 'No payees this month'}
      />
      <div className="finance-snapshot-tile finance-snapshot-mix">
        <span className="finance-snapshot-label">
          <TrendingUp size={14} aria-hidden="true" />
          Where it went{view.topCategory?.value ? ` · mostly ${view.topCategory.label.toLowerCase()}` : ''}
        </span>
        {isLoading ? <strong>…</strong> : <ShareBar items={view.categories} />}
        {!isLoading && view.current.expense === 0 && <small>No expenses this month yet</small>}
      </div>
    </div>
  )
}
