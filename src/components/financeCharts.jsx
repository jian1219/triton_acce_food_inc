/* eslint-disable react-refresh/only-export-components */
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { formatCompactPesoCents, formatPercent, formatPesoCents, percentChange } from '../lib/branchFinance'

/** ▲ +12.4% — green when the move is good (sales up, expenses down), red when bad. */
export function ChangeBadge({ current, previous, goodWhenUp = true, value }) {
  const change = value !== undefined ? value : percentChange(current, previous)
  if (change === null || change === undefined) {
    const label = current > 0 && !previous ? 'New' : 'No prior data'
    return <span className="finance-change finance-change-neutral">{label}</span>
  }
  const flat = Math.abs(change) < 0.05
  const up = change > 0
  const tone = flat ? 'neutral' : up === goodWhenUp ? 'good' : 'bad'
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight
  return (
    <span className={`finance-change finance-change-${tone}`}>
      <Icon size={13} aria-hidden="true" />
      {flat ? '0.0%' : formatPercent(change)}
    </span>
  )
}

export function KpiCard({ label, current, previous, previousLabel, goodWhenUp = true, format = formatPesoCents, tone = 'default', hint }) {
  const difference = current - previous
  return (
    <article className={`finance-kpi finance-kpi-${tone}`}>
      <header>
        <span>{label}</span>
        <ChangeBadge current={current} previous={previous} goodWhenUp={goodWhenUp} />
      </header>
      <strong>{format(current)}</strong>
      <p>
        {previousLabel}: {format(previous)}
        {previous !== 0 || current !== 0 ? (
          <span className="finance-kpi-diff"> · {difference >= 0 ? '+' : '−'}{format(Math.abs(difference))}</span>
        ) : null}
      </p>
      {hint && <p className="finance-kpi-hint">{hint}</p>}
    </article>
  )
}

/** Horizontal paired bars: this period (colored) vs previous period (grey). */
export function CompareBars({ rows, currentLabel, previousLabel, color = '#267e69', goodWhenUp = true, emptyMessage = 'No data for these months.' }) {
  const maximum = Math.max(0, ...rows.flatMap((row) => [row.current, row.previous]))
  if (maximum === 0) return <p className="finance-empty">{emptyMessage}</p>

  return (
    <div className="finance-compare">
      <ul className="finance-compare-legend" aria-hidden="true">
        <li><span style={{ background: color }} />{currentLabel}</li>
        <li><span className="finance-compare-previous-swatch" />{previousLabel}</li>
      </ul>
      {rows.map((row) => (
        <div className="finance-compare-row" key={row.key ?? row.label}>
          <div className="finance-compare-label">
            <span>{row.label}</span>
            <ChangeBadge current={row.current} previous={row.previous} goodWhenUp={goodWhenUp} />
          </div>
          <div className="finance-compare-bars" title={`${currentLabel}: ${formatPesoCents(row.current)} · ${previousLabel}: ${formatPesoCents(row.previous)}`}>
            <div className="finance-compare-track">
              <span style={{ width: `${(row.current / maximum) * 100}%`, background: color }} />
              <em>{formatCompactPesoCents(row.current)}</em>
            </div>
            <div className="finance-compare-track finance-compare-track-previous">
              <span style={{ width: `${(row.previous / maximum) * 100}%` }} />
              <em>{formatCompactPesoCents(row.previous)}</em>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Stacked share bar for expense categories. */
export function ShareBar({ items }) {
  const total = items.reduce((sum, item) => sum + item.value, 0)
  if (total <= 0) return null
  return (
    <div className="finance-share">
      <div className="finance-share-bar" role="img" aria-label="Expense share by category">
        {items.filter((item) => item.value > 0).map((item) => (
          <span key={item.key} style={{ width: `${(item.value / total) * 100}%`, background: item.color }} title={`${item.label}: ${formatPesoCents(item.value)}`} />
        ))}
      </div>
      <ul className="finance-share-legend">
        {items.filter((item) => item.value > 0).map((item) => (
          <li key={item.key}>
            <span style={{ background: item.color }} />
            {item.label}
            <strong>{((item.value / total) * 100).toFixed(0)}%</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}
