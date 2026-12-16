// Printable PDF forms: Cash Advance Form, Leave Application Form and the employee payslip.
// jsPDF is loaded only when a form is downloaded.
import { formatDate, leaveTypeLabel } from './workflowApi'

const COMPANY = 'TRITON ACCE FOOD INC.'
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// jsPDF's built-in fonts have no peso sign.
const money = (value) => (value === null || value === undefined || value === '')
  ? ''
  : `PHP ${Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const longDate = (value) => formatDate(value, { dateStyle: 'long' })
const stamp = (value) => formatDate(value, { dateStyle: 'medium', timeStyle: 'short' })

async function newDocument(orientation = 'portrait') {
  const { jsPDF } = await import('jspdf')
  return new jsPDF({ orientation, unit: 'mm', format: 'letter' })
}

function safeFileName(...parts) {
  return parts.filter(Boolean).join(' ').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_')
}

function header(doc, title, { x, width, y }) {
  doc.setFillColor(205, 205, 205)
  doc.rect(x, y, width, 21, 'F')
  doc.setTextColor(20, 20, 20)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(22)
  doc.text(COMPANY, x + width / 2, y + 10, { align: 'center' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(13)
  doc.text(title, x + width / 2, y + 17.5, { align: 'center' })
  return y + 21
}

function labelValue(doc, label, value, x, y, width, height = 8) {
  doc.rect(x, y, width, height)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text(label, x + 2, y + height / 2 + 1.3)
  const labelWidth = doc.getTextWidth(label) + 5
  doc.setFont('helvetica', 'bold')
  const text = doc.splitTextToSize(String(value ?? ''), width - labelWidth - 3)
  doc.text(text[0] ?? '', x + labelWidth, y + height / 2 + 1.3)
}

function watermark(doc, text) {
  if (!text) return
  const { width, height } = doc.internal.pageSize
  doc.setTextColor(220, 38, 38)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text(text, width / 2, height - 8, { align: 'center' })
  doc.setTextColor(20, 20, 20)
}

function signature(doc, { x, y, width, label, name, title, date }) {
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text(label, x, y)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text(name ? name.toUpperCase() : '', x + width / 2 + 8, y, { align: 'center' })
  doc.line(x + 18, y + 1.2, x + width, y + 1.2)
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(9)
  doc.text(title, x + width / 2 + 8, y + 5.5, { align: 'center' })
  if (date) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.text(date, x + width / 2 + 8, y + 9.5, { align: 'center' })
  }
}

// ---------------------------------------------------------------------------------------------
// Cash Advance Form (same layout as the paper form)
// ---------------------------------------------------------------------------------------------
export async function downloadCashAdvanceForm(form) {
  const doc = await newDocument('landscape')
  const pageWidth = doc.internal.pageSize.width
  const x = 14
  const width = pageWidth - 28
  doc.setLineWidth(0.3)
  doc.rect(x - 4, 8, width + 8, 196)

  let y = header(doc, 'CASH ADVANCE FORM', { x, width, y: 12 }) + 3

  const half = width * 0.58
  labelValue(doc, 'Payee :', form.payee, x, y, half)
  labelValue(doc, 'CA No.', form.ca_no, x + half, y, width - half)
  y += 8
  labelValue(doc, 'Date of Advance', longDate(form.advance_date), x, y, half)
  labelValue(doc, 'Department', form.department, x + half, y, width - half)
  y += 8
  labelValue(doc, 'Released Date', form.release_date ? longDate(form.release_date) : '', x, y, half)
  labelValue(doc, 'Amount', money(form.amount), x + half, y, width - half)
  y += 8

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('Purpose :', x + 2, y + 5.5)
  doc.setFont('helvetica', 'bold')
  const purpose = doc.splitTextToSize(form.purpose ?? '', width - 26)
  doc.text(purpose.slice(0, 2), x + 22, y + 5.5)
  y += 13

  // Deduction ledger
  const columns = [
    { label: 'Month', width: 0.14 },
    { label: 'Date', width: 0.1 },
    { label: 'Year', width: 0.09 },
    { label: 'Total Amount', width: 0.17 },
    { label: 'Deduction', width: 0.15 },
    { label: 'Total Remaining Balance', width: 0.2 },
    { label: 'REMARKS', width: 0.15 },
  ].map((column) => ({ ...column, width: column.width * width }))

  const payments = form.payments ?? []
  let remaining = Number(form.loan_amount ?? form.amount ?? 0)
  const rows = payments.map((payment) => {
    const date = new Date(`${payment.period_end}T00:00:00`)
    remaining = Math.max(remaining - Number(payment.amount), 0)
    return [
      MONTHS[date.getMonth()], String(date.getDate()), String(date.getFullYear()),
      money(form.loan_amount ?? form.amount), money(payment.amount), money(remaining),
      `${formatDate(payment.period_start)} - ${formatDate(payment.period_end)}`,
    ]
  })
  const rowCount = Math.max(8, Math.min(rows.length, 14))
  const rowHeight = rows.length > 8 ? 6 : 7

  let cx = x
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.5)
  for (const column of columns) {
    doc.rect(cx, y, column.width, 8)
    doc.text(column.label, cx + column.width / 2, y + 5.3, { align: 'center' })
    cx += column.width
  }
  y += 8
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  for (let index = 0; index < rowCount; index += 1) {
    cx = x
    columns.forEach((column, columnIndex) => {
      doc.rect(cx, y, column.width, rowHeight)
      const value = rows[index]?.[columnIndex]
      if (value) doc.text(doc.splitTextToSize(value, column.width - 2)[0], cx + column.width / 2, y + rowHeight / 2 + 1.2, { align: 'center' })
      cx += column.width
    })
    y += rowHeight
  }

  // Employee signature
  y += 9
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text((form.employee_name ?? form.payee ?? '').toUpperCase(), x + width / 2, y - 1, { align: 'center' })
  doc.line(x + width / 2 - 45, y, x + width / 2 + 45, y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text('Signature Over Printed Name of Employee', x + width / 2, y + 4, { align: 'center' })

  // Authority to deduct
  y += 7
  const box = { x: x + 4, width: width - 8 }
  doc.rect(box.x, y, box.width, 19)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text('AUTHORITY TO DEDUCT', x + width / 2, y + 4.5, { align: 'center' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  const authority = 'I acknowledge receipt of the amount stated above and undertake to liquidate the same within seven (7) days after the completion of its intended purpose. Should I fail to comply within the prescribed period, I hereby authorize the "Company" to deduct any unliquidated or unreturned amount from my succeeding salary.'
  doc.text(doc.splitTextToSize(authority, box.width - 6), x + width / 2, y + 9, { align: 'center' })

  y += 28
  signature(doc, {
    x, y, width: width / 2 - 14, label: 'Prepared by:',
    name: form.prepared_by_name, title: 'Branch Admin',
    date: form.prepared_at ? stamp(form.prepared_at) : '',
  })
  signature(doc, {
    x: x + width / 2 + 6, y, width: width / 2 - 14, label: 'Approved by:',
    name: form.approved_by_name, title: 'Store Manager',
    date: form.approved_at ? stamp(form.approved_at) : '',
  })

  const pending = {
    pending: 'PENDING: WAITING FOR THE BRANCH ADMIN TO PREPARE',
    prepared: 'PENDING: WAITING FOR THE STORE MANAGER TO APPROVE',
    rejected: `DENIED BY ${(form.rejected_by_name ?? '').toUpperCase()}: ${form.rejection_reason ?? ''}`,
    cancelled: 'CANCELLED BY THE EMPLOYEE',
  }[form.status]
  watermark(doc, pending)

  doc.save(`${safeFileName('Cash_Advance', form.ca_no, form.payee)}.pdf`)
}

// ---------------------------------------------------------------------------------------------
// Leave Application Form
// ---------------------------------------------------------------------------------------------
export async function downloadLeaveForm(form) {
  const doc = await newDocument('portrait')
  const pageWidth = doc.internal.pageSize.width
  const x = 16
  const width = pageWidth - 32
  doc.setLineWidth(0.3)
  doc.rect(x - 5, 10, width + 10, 258)

  let y = header(doc, 'LEAVE APPLICATION FORM', { x, width, y: 14 }) + 4

  const half = width / 2
  labelValue(doc, 'Employee :', form.employee_name, x, y, half)
  labelValue(doc, 'Employee ID :', form.employee_code, x + half, y, half)
  y += 8
  labelValue(doc, 'Position :', form.employee_position, x, y, half)
  labelValue(doc, 'Branch :', form.branch_name, x + half, y, half)
  y += 8
  labelValue(doc, 'Date filed :', longDate(form.created_at), x, y, half)
  labelValue(doc, 'Filed by :', `${form.filed_by_name ?? ''} (${form.filed_by_role ?? ''})`, x + half, y, half)
  y += 12

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('LEAVE DETAILS', x, y)
  y += 3
  const days = Math.round((new Date(`${form.end_date}T00:00:00`) - new Date(`${form.start_date}T00:00:00`)) / 86400000) + 1
  labelValue(doc, 'Type of leave :', leaveTypeLabel(form.leave_type), x, y, width)
  y += 8
  labelValue(doc, 'From :', longDate(form.start_date), x, y, half)
  labelValue(doc, 'To :', longDate(form.end_date), x + half, y, half)
  y += 8
  labelValue(doc, 'Number of days :', `${days} day${days === 1 ? '' : 's'}`, x, y, half)
  labelValue(doc, 'Leave credits used :', `${Number(form.credit_days ?? 0)} day(s)`, x + half, y, half)
  y += 8

  doc.rect(x, y, width, 26)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('Reason :', x + 2, y + 5.5)
  doc.setFont('helvetica', 'bold')
  doc.text(doc.splitTextToSize(form.reason ?? '', width - 22).slice(0, 5), x + 20, y + 5.5)
  y += 30

  if (form.leave_balance && form.employment_classification === 'Regular') {
    const balance = form.leave_balance
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.text(
      `Leave credits today: earned ${Number(balance.earned_credits) + Number(balance.manual_credits)} · used ${Number(balance.used_credits)} · pending ${Number(balance.pending_credits)} · available ${Number(balance.available_balance)} day(s)`,
      x, y,
    )
    y += 6
  }

  // Employee signature
  y += 12
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text((form.employee_name ?? '').toUpperCase(), x + width / 2, y - 1, { align: 'center' })
  doc.line(x + width / 2 - 45, y, x + width / 2 + 45, y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text('Signature Over Printed Name of Employee', x + width / 2, y + 4, { align: 'center' })
  y += 14

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('APPROVALS', x, y)
  y += 8
  const colWidth = width / 2 - 6
  signature(doc, { x, y, width: colWidth, label: 'Prepared by:', name: form.prepared_by_name, title: 'Branch Admin', date: form.prepared_at ? stamp(form.prepared_at) : '' })
  signature(doc, { x: x + width / 2 + 6, y, width: colWidth, label: 'Certified by:', name: form.certified_by_name, title: 'TAFI Admin', date: form.certified_at ? stamp(form.certified_at) : '' })
  y += 22
  signature(doc, { x, y, width: colWidth, label: 'Approved by:', name: form.manager_approved_by_name, title: 'Store Manager', date: form.manager_approved_at ? stamp(form.manager_approved_at) : '' })
  const decisionLabel = form.status === 'approved' ? 'Accepted by:' : form.status === 'rejected' && form.decided_by_name ? 'Denied by:' : 'Accepted by:'
  signature(doc, { x: x + width / 2 + 6, y, width: colWidth, label: decisionLabel, name: form.decided_by_name, title: 'Owner', date: form.decided_at ? stamp(form.decided_at) : '' })
  y += 22

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  const decision = form.status === 'approved' ? 'DECISION: ACCEPTED'
    : form.status === 'rejected' ? 'DECISION: DENIED'
      : form.status === 'cancelled' ? 'CANCELLED BY THE EMPLOYEE'
        : 'PENDING APPROVAL'
  doc.setTextColor(...(form.status === 'approved' ? [21, 128, 61] : form.status === 'rejected' ? [185, 28, 28] : [180, 83, 9]))
  doc.text(decision, x + width / 2, y, { align: 'center' })
  doc.setTextColor(20, 20, 20)
  if (form.status === 'rejected' && form.rejection_reason) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.text(doc.splitTextToSize(`Reason: ${form.rejection_reason}`, width), x + width / 2, y + 6, { align: 'center' })
  }

  doc.save(`${safeFileName('Leave', form.employee_name, form.start_date)}.pdf`)
}

// ---------------------------------------------------------------------------------------------
// Employee payslip
// ---------------------------------------------------------------------------------------------
export async function downloadPayslip({ payslip, employee, branchName, periodLabel }) {
  const doc = await newDocument('portrait')
  const pageWidth = doc.internal.pageSize.width
  const x = 18
  const width = pageWidth - 36
  doc.setLineWidth(0.3)

  let y = header(doc, 'PAYSLIP', { x, width, y: 14 }) + 6
  const half = width / 2
  labelValue(doc, 'Employee :', employee.name, x, y, half)
  labelValue(doc, 'Employee ID :', employee.id, x + half, y, half)
  y += 8
  labelValue(doc, 'Position :', employee.position, x, y, half)
  labelValue(doc, 'Branch :', branchName, x + half, y, half)
  y += 8
  labelValue(doc, 'Pay period :', periodLabel, x, y, width)
  y += 12

  const section = (title, rows, totalLabel, total) => {
    doc.setFillColor(240, 240, 240)
    doc.rect(x, y, width, 8, 'FD')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10.5)
    doc.text(title, x + 2, y + 5.5)
    y += 8
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    for (const [label, value] of rows) {
      doc.rect(x, y, width, 7)
      doc.text(label, x + 3, y + 4.8)
      doc.text(money(value), x + width - 3, y + 4.8, { align: 'right' })
      y += 7
    }
    doc.setFont('helvetica', 'bold')
    doc.rect(x, y, width, 8)
    doc.text(totalLabel, x + 3, y + 5.4)
    doc.text(money(total), x + width - 3, y + 5.4, { align: 'right' })
    y += 13
  }

  section('EARNINGS', [
    [`Basic pay (${payslip.paidDays} paid day${payslip.paidDays === 1 ? '' : 's'} x ${money(employee.dailyRate)})`, payslip.basicSalary],
    ['Overtime pay', payslip.overtimePay],
    ['Holiday pay', payslip.holidayPay],
  ], 'Total earnings', payslip.totalEarnings)

  section('DEDUCTIONS', [
    ['Late and undertime', payslip.lateAndUndertime],
    ['SSS', payslip.sss],
    ['PhilHealth', payslip.philhealth],
    ['Pag-IBIG', payslip.pagibig],
    ['HDMF loan', payslip.hdmfLoan],
    ['Cash advance', payslip.cashAdvance],
    ['Other deductions', payslip.otherDeductions],
  ], 'Total deductions', payslip.totalDeductions)

  doc.setFillColor(254, 243, 199)
  doc.rect(x, y, width, 12, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.text('NET PAY', x + 3, y + 8)
  doc.text(money(payslip.netPay), x + width - 3, y + 8, { align: 'right' })
  y += 20

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(100, 100, 100)
  doc.text(`Absences: ${payslip.absenceDays} · Leave days: ${payslip.leaveDays}`, x, y)
  doc.text(`Generated from the Triton employee app on ${stamp(new Date().toISOString())}. Final pay is the amount released by payroll.`, x, y + 5)
  doc.setTextColor(20, 20, 20)

  doc.save(`${safeFileName('Payslip', employee.name, periodLabel)}.pdf`)
}
