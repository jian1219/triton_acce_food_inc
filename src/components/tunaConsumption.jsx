import { formatPesoCents } from '../lib/branchFinance'
import { kgFormatter } from '../lib/tunaRoyalty'

const kg = (value) => (value ? kgFormatter.format(value) : '—')

/**
 * Product × week table for one branch and month, like the workbook's
 * "SUMMARY OF TOTAL CONSUMPTION PER MONTH". startedWeekNos marks weeks that should have data.
 */
export function ConsumptionMatrixTable({ matrix, startedWeekNos = [], activeWeekNo, onSelectWeek, emptyMessage = 'No consumption recorded for this month yet.' }) {
  const { weeks, items, weekTotals, totalKg, totalCents } = matrix
  const shownItems = items

  if (!shownItems.length) return <p className="tuna-empty">{emptyMessage}</p>

  return (
    <div className="tuna-table-wrap">
      <table className="tuna-table tuna-matrix">
        <thead>
          <tr>
            <th scope="col" className="tuna-col-product">Product</th>
            <th scope="col" className="num">Price / kg</th>
            {weeks.map((week) => {
              const missing = startedWeekNos.includes(week.no) && !weekTotals[week.no].lines
              const upcoming = !startedWeekNos.includes(week.no)
              return (
                <th
                  key={week.no}
                  scope="col"
                  className={`num tuna-week-head${week.no === activeWeekNo ? ' is-active' : ''}${missing ? ' is-missing' : ''}${upcoming ? ' is-upcoming' : ''}`}
                >
                  {onSelectWeek && !upcoming ? (
                    <button type="button" onClick={() => onSelectWeek(week.no)} title={`Open ${week.label}`}>
                      {week.label}<small>{week.range}</small>
                    </button>
                  ) : (
                    <span>{week.label}<small>{week.range}</small></span>
                  )}
                </th>
              )
            })}
            <th scope="col" className="num">Total kg</th>
            <th scope="col" className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {shownItems.map((item) => (
            <tr key={item.productId} className={item.totalKg ? '' : 'is-zero'}>
              <th scope="row" className="tuna-col-product">{item.name}</th>
              <td className="num muted">{formatPesoCents(Math.round(item.pricePerKg * 100))}</td>
              {weeks.map((week) => (
                <td key={week.no} className={`num${week.no === activeWeekNo ? ' is-active' : ''}`}>{kg(item.weeks[week.no])}</td>
              ))}
              <td className="num strong">{kg(item.totalKg)}</td>
              <td className="num strong">{item.totalCents ? formatPesoCents(item.totalCents) : '—'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className="tuna-col-product">Total</th>
            <td />
            {weeks.map((week) => (
              <td key={week.no} className={`num${week.no === activeWeekNo ? ' is-active' : ''}`}>
                {weekTotals[week.no].lines ? kg(weekTotals[week.no].kg) : startedWeekNos.includes(week.no) ? <span className="tuna-missing-tag">Missing</span> : '—'}
              </td>
            ))}
            <td className="num">{kg(totalKg)}</td>
            <td className="num">{formatPesoCents(totalCents)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

/**
 * Product × day table for one week, with the week's total (the workbook's daily monitoring layout).
 * dates beyond today are shown as upcoming.
 */
export function DailyConsumptionTable({ matrix, today, activeDate, onSelectDate, weekLabel }) {
  const { dates, items, dayTotals, totalKg, totalCents } = matrix
  if (!items.length) return <p className="tuna-empty">No tuna products are set up yet.</p>

  return (
    <div className="tuna-table-wrap">
      <table className="tuna-table tuna-matrix">
        <thead>
          <tr>
            <th scope="col" className="tuna-col-product">Product</th>
            <th scope="col" className="num">Price / kg</th>
            {dates.map((date) => {
              const upcoming = today && date > today
              const missing = !upcoming && !dayTotals[date]
              const [year, month, day] = date.split('-').map(Number)
              const weekday = new Date(year, month - 1, day).toLocaleDateString('en-PH', { weekday: 'short' })
              return (
                <th key={date} scope="col" className={`num tuna-week-head${date === activeDate ? ' is-active' : ''}${missing ? ' is-missing' : ''}${upcoming ? ' is-upcoming' : ''}`}>
                  {onSelectDate && !upcoming ? (
                    <button type="button" onClick={() => onSelectDate(date)} title="Open this day">{weekday}<small>{day}</small></button>
                  ) : (
                    <span>{weekday}<small>{day}</small></span>
                  )}
                </th>
              )
            })}
            <th scope="col" className="num">{weekLabel ? `${weekLabel} kg` : 'Total kg'}</th>
            <th scope="col" className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.productId} className={item.totalKg ? '' : 'is-zero'}>
              <th scope="row" className="tuna-col-product">{item.name}</th>
              <td className="num muted">{formatPesoCents(Math.round(item.pricePerKg * 100))}</td>
              {dates.map((date) => (
                <td key={date} className={`num${date === activeDate ? ' is-active' : ''}`}>{kg(item.days[date])}</td>
              ))}
              <td className="num strong">{kg(item.totalKg)}</td>
              <td className="num strong">{item.totalCents ? formatPesoCents(item.totalCents) : '—'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className="tuna-col-product">Total</th>
            <td />
            {dates.map((date) => (
              <td key={date} className={`num${date === activeDate ? ' is-active' : ''}`}>
                {dayTotals[date] ? kg(dayTotals[date].kg) : today && date > today ? '—' : <span className="tuna-missing-tag">Missing</span>}
              </td>
            ))}
            <td className="num">{kg(totalKg)}</td>
            <td className="num">{formatPesoCents(totalCents)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
