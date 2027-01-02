import { Trash2 } from 'lucide-react'
import { overtimeHoursText } from '../lib/faceOvertime'

const timeOf = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).format(new Date(value))
const dayOf = (date) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })

// Overtime of one employee, in a daily attendance table.
export function FaceOvertimeTimes({ rows }) {
  if (!rows.length) return '—'
  return [...rows].reverse().map((row) => (
    <div key={row.overtime_id}>
      {timeOf(row.time_in_at)} – {row.time_out_at ? timeOf(row.time_out_at) : 'now'}
      <small className="branch-face-table-progress">{row.time_out_at ? overtimeHoursText(row.hours) : 'Overtime started'}</small>
    </div>
  ))
}

// The month's overtime scans, under the overtime hours form.
export function FaceOvertimeTable({ rows, error, onDelete, busyId }) {
  return (
    <section className="mt-6">
      <div className="other-deduction-history-heading other-addition-history-heading">
        <div>
          <h4>Overtime from the face attendance</h4>
          <p>The time is rounded up to whole hours and added to that day’s overtime hours automatically.</p>
        </div>
      </div>
      {error && <p className="other-deduction-message error" role="alert">{error}</p>}
      <div className="other-deduction-table-wrap" role="region" aria-label="Overtime from the face attendance" tabIndex="0">
        <table className="other-deduction-table">
          <thead>
            <tr><th>Employee</th><th>Date</th><th>Overtime time in</th><th>Overtime time out</th><th>Hours</th>{onDelete && <th>Actions</th>}</tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.overtime_id}>
                <td><strong>{row.employee_name}</strong><span>{row.employee_code}</span></td>
                <td>{dayOf(row.overtime_date)}</td>
                <td>{timeOf(row.time_in_at)}</td>
                <td>{row.time_out_at ? timeOf(row.time_out_at) : 'No time out yet'}</td>
                <td>{row.time_out_at ? overtimeHoursText(row.hours) : '—'}</td>
                {onDelete && (
                  <td>
                    <button type="button" className="overtime-history-delete-button" onClick={() => onDelete(row)} disabled={Boolean(busyId)}
                      aria-label={`Delete overtime of ${row.employee_name}, ${dayOf(row.overtime_date)}`} title="Delete this overtime">
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {!rows.length && !error && (
              <tr><td className="employee-empty-state" colSpan={onDelete ? 6 : 5}>No overtime from the face attendance this month.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
