// Printable PDF forms: Cash Advance Form, Leave Application Form and the employee payslip.
// jsPDF is loaded only when a form is downloaded.
import { formatDate, leaveTypeLabel } from './workflowApi'
import { saveBlob } from './nativeApp'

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

function signature(doc, { x, y, width, label, name, title, date, image }) {
  drawSignature(doc, image, x + width / 2 + 8, y - 1)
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
  const signatures = await loadSignatures(form.signatures)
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
  drawSignature(doc, signatures.applicant, x + width / 2, y - 2)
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
    date: form.prepared_at ? stamp(form.prepared_at) : '', image: signatures.prepared,
  })
  signature(doc, {
    x: x + width / 2 + 6, y, width: width / 2 - 14, label: 'Approved by:',
    name: form.approved_by_name, title: 'Store Manager',
    date: form.approved_at ? stamp(form.approved_at) : '', image: signatures.approved,
  })

  const pending = {
    pending: 'PENDING: WAITING FOR THE BRANCH ADMIN TO PREPARE',
    prepared: 'PENDING: WAITING FOR THE STORE MANAGER TO APPROVE',
    rejected: `DENIED BY ${(form.rejected_by_name ?? '').toUpperCase()}: ${form.rejection_reason ?? ''}`,
    cancelled: 'CANCELLED BY THE EMPLOYEE',
  }[form.status]
  watermark(doc, pending)

  return saveBlob(doc.output('blob'), `${safeFileName('Cash_Advance', form.ca_no, form.payee)}.pdf`)
}

// ---------------------------------------------------------------------------------------------
// Approved cash advance receipt: the employee shows it to the cashier to receive the money.
// Half letter (5.5 × 8.5 in), portrait.
// ---------------------------------------------------------------------------------------------
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function belowThousand(n) {
  const parts = []
  if (n >= 100) parts.push(`${ONES[Math.floor(n / 100)]} Hundred`)
  const rest = n % 100
  if (rest >= 20) parts.push(TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : ''))
  else if (rest) parts.push(ONES[rest])
  return parts.join(' ')
}

// 1250.5 → "One Thousand Two Hundred Fifty Pesos and 50/100"
export function pesosInWords(value) {
  const amount = Math.round(Number(value ?? 0) * 100)
  let whole = Math.floor(amount / 100)
  const cents = amount % 100
  if (!whole) return `Zero Pesos and ${String(cents).padStart(2, '0')}/100`
  const groups = []
  for (const scale of ['', 'Thousand', 'Million', 'Billion']) {
    const chunk = whole % 1000
    if (chunk) groups.unshift(`${belowThousand(chunk)}${scale ? ` ${scale}` : ''}`)
    whole = Math.floor(whole / 1000)
    if (!whole) break
  }
  return `${groups.join(' ')} Peso${amount >= 200 ? 's' : ''}${cents ? ` and ${String(cents).padStart(2, '0')}/100` : ' Only'}`
}

export async function downloadCashAdvanceReceipt(form) {
  if (form.status !== 'approved') throw new Error('A receipt is available only after the cash advance is approved.')
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [139.7, 215.9] })
  const signatures = await loadSignatures(form.signatures)
  const pageWidth = doc.internal.pageSize.getWidth()
  const x = 10
  const width = pageWidth - 20
  const center = pageWidth / 2

  doc.setLineWidth(0.3)
  doc.setDrawColor(20, 20, 20)
  doc.rect(x - 4, 6, width + 8, 203.9)

  doc.setFillColor(205, 205, 205)
  doc.rect(x, 10, width, 17, 'F')
  doc.setTextColor(20, 20, 20)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.text(COMPANY, center, 17.5, { align: 'center' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('CASH ADVANCE RELEASE RECEIPT', center, 23.5, { align: 'center' })

  // APPROVED stamp
  let y = 33
  doc.setDrawColor(22, 128, 61)
  doc.setTextColor(22, 128, 61)
  doc.setLineWidth(0.8)
  doc.roundedRect(center - 24, y, 48, 11, 2, 2)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text('APPROVED', center, y + 8, { align: 'center' })
  doc.setLineWidth(0.3)
  doc.setDrawColor(20, 20, 20)
  doc.setTextColor(20, 20, 20)
  y += 18

  const row = (label, value) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(90, 90, 90)
    doc.text(label, x, y)
    doc.setTextColor(20, 20, 20)
    doc.setFont('helvetica', 'bold')
    const lines = doc.splitTextToSize(String(value ?? '') || '-', width - 36)
    doc.text(lines.slice(0, 3), x + 36, y)
    y += 5.5 + (Math.min(lines.length, 3) - 1) * 4.2
  }
  row('CA No.', form.ca_no)
  row('Employee', form.employee_name ?? form.payee)
  if (form.employee_code) row('Employee code', form.employee_code)
  row('Branch', form.branch_name)
  if (form.department) row('Department', form.department)
  row('Date approved', form.approved_at ? stamp(form.approved_at) : '')
  row('Purpose', form.purpose)

  // Amount box
  y += 2
  doc.rect(x, y, width, 22)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text('Amount to release', center, y + 5.5, { align: 'center' })
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.text(money(form.amount), center, y + 13.5, { align: 'center' })
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(8)
  doc.text(doc.splitTextToSize(pesosInWords(form.amount), width - 6)[0], center, y + 19, { align: 'center' })
  y += 30

  const half = width / 2
  const sign = (label, cx, { name, title, date, image }) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(90, 90, 90)
    doc.text(label, cx - half / 2 + 2, y)
    doc.setTextColor(20, 20, 20)
    const lineY = y + 13
    drawSignature(doc, image, cx, lineY - 1.5, 40, 10)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    if (name) doc.text(doc.splitTextToSize(name.toUpperCase(), half - 6)[0], cx, lineY - 0.8, { align: 'center' })
    doc.line(cx - half / 2 + 3, lineY, cx + half / 2 - 3, lineY)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.text(title, cx, lineY + 3.8, { align: 'center' })
    if (date) doc.text(date, cx, lineY + 7.3, { align: 'center' })
  }
  sign('Prepared by:', x + half / 2, {
    name: form.prepared_by_name, title: 'Prepared', image: signatures.prepared,
    date: form.prepared_at ? stamp(form.prepared_at) : '',
  })
  sign('Approved by:', x + half + half / 2, {
    name: form.approved_by_name, title: 'Approved', image: signatures.approved,
    date: form.approved_at ? stamp(form.approved_at) : '',
  })
  y += 33
  sign('Received by:', x + half / 2, {
    name: form.employee_name ?? form.payee, title: 'Employee signature / date', image: null,
  })
  sign('Released by:', x + half + half / 2, { name: '', title: 'Cashier signature / date', image: null })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.setTextColor(110, 110, 110)
  const note = 'Present this receipt to the cashier to receive the cash advance. The amount is deducted from your salary every payroll until fully paid.'
  doc.text(doc.splitTextToSize(note, width), center, 196, { align: 'center' })
  doc.text(`Generated from the Triton employee app on ${stamp(new Date().toISOString())}.`, center, 204, { align: 'center' })

  return saveBlob(doc.output('blob'), `${safeFileName('CA_Receipt', form.ca_no, form.payee)}.pdf`)
}

// ---------------------------------------------------------------------------------------------
// Signatures and logo
// ---------------------------------------------------------------------------------------------
const LONG_BOND = [215.9, 330.2]

// { data, width, height } for a data URL, or null.
function loadImage(src) {
  if (!src) return Promise.resolve(null)
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => resolve({ data: src, width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => resolve(null)
    image.src = src
  })
}

async function loadLogo() {
  try {
    const response = await fetch('/tafi-attendance-icon-512.png')
    if (!response.ok) return null
    const blob = await response.blob()
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
    return loadImage(data)
  } catch {
    return null
  }
}

async function loadSignatures(signatures) {
  const entries = await Promise.all(Object.entries(signatures ?? {}).map(async ([step, src]) => [step, await loadImage(src)]))
  return Object.fromEntries(entries.filter(([, image]) => image))
}

// Draws a signature centered on (cx), sitting on the line at y, at most maxWidth × maxHeight.
function drawSignature(doc, image, cx, y, maxWidth = 46, maxHeight = 13) {
  if (!image) return
  const scale = Math.min(maxWidth / image.width, maxHeight / image.height)
  const width = image.width * scale
  const height = image.height * scale
  doc.addImage(image.data, 'PNG', cx - width / 2, y - height + 2.5, width, height, undefined, 'FAST')
}

// Name line with a signature above it and a title below, centered on cx.
function signedName(doc, { cx, y, width = 70, name, title, image, date }) {
  drawSignature(doc, image, cx, y - 4.2, 46, 11)
  doc.setTextColor(20, 20, 20)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.5)
  if (name) doc.text(name.toUpperCase(), cx, y, { align: 'center' })
  doc.setLineWidth(0.25)
  doc.line(cx - width / 2, y + 1, cx + width / 2, y + 1)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text(title, cx, y + 4.6, { align: 'center' })
  if (date) {
    doc.setFontSize(7)
    doc.setTextColor(110, 110, 110)
    doc.text(date, cx, y + 8, { align: 'center' })
    doc.setTextColor(20, 20, 20)
  }
}

function checkbox(doc, x, y, checked, label) {
  doc.setLineWidth(0.3)
  doc.rect(x, y - 3, 3.4, 3.4)
  if (checked) {
    doc.setLineWidth(0.6)
    doc.line(x + 0.6, y - 1.3, x + 1.5, y - 0.1)
    doc.line(x + 1.5, y - 0.1, x + 3.1, y - 2.8)
    doc.setLineWidth(0.3)
  }
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.text(label, x + 5.2, y)
}

// "SINGGILAN, REYMART LOPEZ" → { last: 'SINGGILAN', first: 'REYMART', middle: 'L.' }
function splitName(name = '') {
  const [last, rest] = name.includes(',') ? name.split(/,(.*)/s).map((part) => part?.trim() ?? '') : ['', name.trim()]
  const parts = (rest || '').split(/\s+/).filter(Boolean)
  if (!last) return { last: '', first: name.trim(), middle: '' }
  if (parts.length < 2) return { last, first: parts.join(' '), middle: '' }
  const middle = parts.pop()
  return { last, first: parts.join(' '), middle: `${middle.replace(/\.$/, '')[0]}.` }
}

const shortMonth = (date) => date.toLocaleDateString('en-US', { month: 'short' }).replace(/^(\w{3})$/, '$1.')

// "Oct. 19, 20, 21, 2026" for a few days in one month, otherwise "Oct. 28, 2026 – Nov. 2, 2026".
function inclusiveDates(start, end) {
  const from = new Date(`${start}T00:00:00`)
  const to = new Date(`${end}T00:00:00`)
  const days = Math.round((to - from) / 86400000) + 1
  if (from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear() && days <= 7) {
    const list = Array.from({ length: days }, (_, index) => from.getDate() + index).join(', ')
    return `${shortMonth(from)} ${list}, ${from.getFullYear()}`
  }
  const one = (date) => `${shortMonth(date)} ${date.getDate()}, ${date.getFullYear()}`
  return `${one(from)} – ${one(to)}`
}

const fieldLabel = (doc, text, x, y) => {
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(20, 20, 20)
  doc.text(text, x, y)
}
const fieldValue = (doc, text, x, y, width) => {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.setTextColor(11, 31, 77)
  const shown = doc.splitTextToSize(String(text ?? ''), width)[0] ?? ''
  doc.text(shown, x, y)
  doc.setTextColor(20, 20, 20)
  doc.setLineWidth(0.2)
  doc.line(x, y + 1, x + width, y + 1)
}
const band = (doc, text, x, y, width) => {
  doc.setLineWidth(0.3)
  doc.rect(x, y, width, 7)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.5)
  doc.text(text, x + width / 2, y + 4.8, { align: 'center' })
  return y + 7
}

// ---------------------------------------------------------------------------------------------
// Leave Application Form (Form 2 - LAF, same layout as the paper form, long bond paper)
// ---------------------------------------------------------------------------------------------
export async function downloadLeaveForm(form) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: LONG_BOND })
  const [logo, signatures] = await Promise.all([loadLogo(), loadSignatures(form.signatures)])
  const pageWidth = doc.internal.pageSize.getWidth()
  const x = 16
  const width = pageWidth - 32
  const right = x + width
  const mid = x + width / 2
  doc.setTextColor(20, 20, 20)

  // Letterhead
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text('Form 2 - LAF', x, 12)
  if (logo) doc.addImage(logo.data, 'PNG', pageWidth / 2 - 13, 5, 26, 26)
  else {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(18)
    doc.text(COMPANY, pageWidth / 2, 26, { align: 'center' })
  }
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('P-7 Brgy. Bancasi, Butuan City, Agusan del Norte', pageWidth / 2, 33.5, { align: 'center' })
  doc.text('Tel. No.: 085-817-3917/09121834990', pageWidth / 2, 37.7, { align: 'center' })
  doc.text('e-mail address: tritonaccefoodinc2025@gmail.com', pageWidth / 2, 41.9, { align: 'center' })
  doc.setLineWidth(0.4)
  doc.line(x + 8, 44.5, right - 8, 44.5)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.text('LEAVE APPLICATION FORM', pageWidth / 2, 51.5, { align: 'center' })

  let y = 55
  const top = y
  doc.setLineWidth(0.3)

  // 1-2 Branch and name
  const name = splitName(form.employee_name)
  fieldLabel(doc, '1. BRANCH', x + 3, y + 5)
  fieldLabel(doc, '2. NAME (Last)', x + 50, y + 5)
  fieldLabel(doc, '(First)', x + 110, y + 5)
  fieldLabel(doc, '(M.I)', x + 166, y + 5)
  fieldValue(doc, (form.branch_name ?? '').replace(/ branch$/i, '').toUpperCase(), x + 3, y + 10.3, 42)
  fieldValue(doc, name.last, x + 50, y + 10.3, 55)
  fieldValue(doc, name.first, x + 110, y + 10.3, 50)
  fieldValue(doc, name.middle, x + 166, y + 10.3, 14)
  y += 12.8
  doc.line(x, y, right, y)

  // 3-6 Filing date, position, salary, phone
  fieldLabel(doc, '3. DATE OF FILING', x + 3, y + 5)
  fieldLabel(doc, '4. POSITION', x + 45, y + 5)
  fieldLabel(doc, '5. MONTHLY SALARY', x + 95, y + 5)
  fieldLabel(doc, '6. CELLPHONE NO.', x + 140, y + 5)
  fieldValue(doc, formatDate(form.created_at, { dateStyle: 'medium' }), x + 3, y + 10.3, 38)
  fieldValue(doc, (form.employee_position ?? '').toUpperCase(), x + 45, y + 10.3, 46)
  fieldValue(doc, form.monthly_salary ? money(form.monthly_salary).replace('PHP ', 'P ') : '', x + 95, y + 10.3, 41)
  fieldValue(doc, form.employee_phone ?? '', x + 140, y + 10.3, 40)
  y += 12.8
  doc.line(x, y, right, y)
  y = band(doc, 'DETAILS OF APPLICATION', x, y, width)

  // 6. Type of leave / where it will be spent
  const type = form.leave_type
  const isVacation = type === 'vl_with_pay' || type === 'vl_without_pay'
  const otherType = ['emergency_leave', 'birthday_leave', 'authorized_leave'].includes(type)
  fieldLabel(doc, '6. TYPE OF LEAVE', x + 3, y + 6)
  let ly = y + 12
  checkbox(doc, x + 5, ly, isVacation, `Vacation${type === 'vl_without_pay' ? ' (without pay)' : type === 'vl_with_pay' ? ' (with pay)' : ''}`)
  checkbox(doc, x + 5, ly += 5.2, type === 'sick_leave', 'Sick')
  checkbox(doc, x + 5, ly += 5.2, type === 'maternity_leave', 'Maternity')
  checkbox(doc, x + 5, ly += 5.2, type === 'paternity_leave', 'Paternity')
  checkbox(doc, x + 5, ly += 5.2, otherType, 'Other (specify)')
  if (otherType) fieldValue(doc, leaveTypeLabel(type), x + 33, ly, 50)
  else { doc.setLineWidth(0.2); doc.line(x + 33, ly + 1, x + 83, ly + 1) }

  fieldLabel(doc, '6. a) WHERE LEAVE WILL BE SPENT:', mid + 4, y + 6)
  fieldLabel(doc, '(1) IN CASE OF VACATION LEAVE', mid + 9, y + 11)
  checkbox(doc, mid + 11, y + 16.5, false, 'within the Philippines (specify)')
  doc.line(mid + 16, y + 22, mid + 74, y + 22)
  checkbox(doc, mid + 11, y + 27.5, false, 'abroad (specify)')
  doc.line(mid + 16, y + 33, mid + 74, y + 33)
  fieldLabel(doc, '(2) IN CASE OF SICK LEAVE', mid + 9, y + 39)
  checkbox(doc, mid + 11, y + 44.5, false, 'in hospital (specify)')
  doc.line(mid + 47, y + 45.5, mid + 84, y + 45.5)
  checkbox(doc, mid + 11, y + 50.5, false, 'outpatient (specify)')
  doc.line(mid + 47, y + 51.5, mid + 84, y + 51.5)

  // Reason
  ly += 9
  fieldLabel(doc, 'Leave Reason:', x + 3, ly)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(11, 31, 77)
  const reasonLines = doc.splitTextToSize(form.reason ?? '', width / 2 - 28)
  doc.text(reasonLines.slice(0, 2), x + 25, ly, { lineHeightFactor: 1.55 })
  doc.setTextColor(20, 20, 20)
  doc.setLineWidth(0.2)
  for (let line = 0; line < 2; line += 1) doc.line(x + (line ? 3 : 25), ly + 1 + line * 5.6, mid - 4, ly + 1 + line * 5.6)

  // 6. b) Days and applicant signature
  y = Math.max(ly + 12, y + 53)
  const days = Math.round((new Date(`${form.end_date}T00:00:00`) - new Date(`${form.start_date}T00:00:00`)) / 86400000) + 1
  fieldLabel(doc, '6. b) NUMBER OF WORKING DAYS APPLIED FOR', x + 3, y)
  fieldValue(doc, String(days), x + 9, y + 6.5, 12)
  fieldLabel(doc, 'day/s', x + 22, y + 6.5)
  fieldLabel(doc, 'Inclusive date/s', x + 9, y + 12)
  fieldValue(doc, inclusiveDates(form.start_date, form.end_date), x + 33, y + 12, 52)
  const applicantName = (form.employee_name ?? '').includes(',')
    ? `${name.first} ${name.last}`.trim()
    : form.employee_name ?? ''
  drawSignature(doc, signatures.applicant, mid + 45, y + 6.8, 50, 12)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.setTextColor(11, 31, 77)
  doc.text(applicantName.replace(/\b\w+/g, (word) => word[0] + word.slice(1).toLowerCase()), mid + 45, y + 11, { align: 'center' })
  doc.setTextColor(20, 20, 20)
  doc.line(mid + 8, y + 12.5, mid + 82, y + 12.5)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.text('(Signature Over Printed Name of Applicant)', mid + 45, y + 16.5, { align: 'center' })
  y += 19.5
  doc.setLineWidth(0.3)
  doc.line(x, y, right, y)
  y = band(doc, 'DETAILS OF ACTION ON APPLICATION', x, y, width)

  // 7. Certification of leave credits (VL)
  const sectionTop = y
  const balance = form.leave_balance
  const regular = form.employment_classification === 'Regular' && balance
  const asOf = form.certified_at || form.prepared_at || new Date().toISOString()
  fieldLabel(doc, '7. CERTIFICATION OF LEAVE CREDITS', x + 3, y + 6)
  fieldLabel(doc, 'As of', x + 3, y + 11)
  fieldValue(doc, formatDate(asOf, { dateStyle: 'long' }), x + 12, y + 11, 50)
  const credit = Number(form.credit_days ?? 0)
  const earned = regular ? Number(balance.earned_credits) + Number(balance.manual_credits) : null
  const used = regular ? Number(balance.used_credits) - (form.status === 'approved' ? credit : 0) : null
  const before = regular ? earned - used : null
  const fmtDays = (value) => (value === null ? '' : `${Math.round(value * 100) / 100} day${value === 1 ? '' : 's'}`)
  const table = [
    ['Total Earned', fmtDays(earned)],
    ['Total Enjoyed', fmtDays(used)],
    ['Total Leave Balance', fmtDays(before)],
    ['Less This Application', regular ? fmtDays(credit) : ''],
    ['Balance', regular ? fmtDays(before - credit) : ''],
  ]
  const tx = x + 4
  const cols = [32, 14, 14, 24]
  let ty = y + 13
  doc.setFillColor(225, 225, 225)
  doc.rect(tx, ty, cols.reduce((a, b) => a + b, 0), 5.5, 'F')
  ;['DESCRIPTION', 'BL', 'SL', 'VL'].forEach((label, index) => {
    const cx0 = tx + cols.slice(0, index).reduce((a, b) => a + b, 0)
    doc.setLineWidth(0.25)
    doc.rect(cx0, ty, cols[index], 5.5)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.text(label, cx0 + cols[index] / 2, ty + 3.9, { align: 'center' })
  })
  ty += 5.5
  table.forEach(([label, value]) => {
    let cx0 = tx
    cols.forEach((columnWidth, index) => {
      doc.rect(cx0, ty, columnWidth, 5)
      if (index === 0) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(7)
        doc.text(label, cx0 + 1.2, ty + 3.6)
      }
      if (index === 3 && value) {
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(8.5)
        doc.setTextColor(11, 31, 77)
        doc.text(value, cx0 + columnWidth / 2, ty + 3.7, { align: 'center' })
        doc.setTextColor(20, 20, 20)
      }
      cx0 += columnWidth
    })
    ty += 5
  })
  if (!regular) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(7)
    doc.text('Leave credits apply to Regular employees only.', tx, ty + 3.5)
  }
  fieldLabel(doc, 'Prepared by:', x + 3, ty + 6)
  signedName(doc, {
    cx: x + 46, y: ty + 15, width: 62, name: form.prepared_by_name, title: 'Administrative Officer I',
    image: signatures.prepared, date: form.prepared_at ? stamp(form.prepared_at) : '',
  })

  // 7. a) Recommending approval
  fieldLabel(doc, '7. a) RECOMMENDING APPROVAL', mid + 4, sectionTop + 6)
  fieldLabel(doc, 'Certified by:', mid + 4, sectionTop + 14)
  signedName(doc, {
    cx: mid + 50, y: sectionTop + 26, width: 66, name: form.certified_by_name, title: 'Administrative Officer II',
    image: signatures.certified, date: form.certified_at ? stamp(form.certified_at) : '',
  })
  fieldLabel(doc, 'Approved by:', mid + 4, sectionTop + 37)
  signedName(doc, {
    cx: mid + 50, y: sectionTop + 50, width: 66, name: form.manager_approved_by_name, title: 'Store Manager',
    image: signatures.manager_approved, date: form.manager_approved_at ? stamp(form.manager_approved_at) : '',
  })
  y = Math.max(ty + 25.5, sectionTop + 58)
  doc.setLineWidth(0.3)
  doc.line(x, y, right, y)

  // 8. Final decision (Owner / CEO)
  const approved = form.status === 'approved'
  const rejected = form.status === 'rejected'
  const withPay = approved && (credit > 0 || type === 'vl_with_pay')
  fieldLabel(doc, '8. APPROVED FOR', x + 3, y + 6)
  fieldValue(doc, approved ? String(days) : '', x + 5, y + 12, 12)
  fieldLabel(doc, 'day/s', x + 18, y + 12)
  checkbox(doc, x + 5, y + 18, withPay, 'with pay')
  checkbox(doc, x + 5, y + 24, approved && !withPay, 'without pay')
  fieldLabel(doc, '8. a) DISAPPROVED DUE TO', mid + 4, y + 6)
  if (rejected && form.rejection_reason) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(185, 28, 28)
    doc.text(doc.splitTextToSize(form.rejection_reason, width / 2 - 10).slice(0, 2), mid + 6, y + 11)
    doc.setTextColor(20, 20, 20)
  }
  fieldLabel(doc, 'Approved/Disapproved by:', mid + 4, y + 14)
  signedName(doc, {
    cx: mid + 54, y: y + 25, width: 62, name: form.decided_by_name, title: 'CEO/President',
    image: signatures.decided, date: form.decided_at ? stamp(form.decided_at) : '',
  })
  y += 35.5
  doc.line(x, y, right, y)

  // Rules
  const rules = [
    'Application for vacation or sick leave for one full day or more shall be on this form to be accomplished at least in duplicate.',
    'Application for vacation leave shall be filed in advance or whenever possible five (5) days before going on such leave.',
    'Application for sick leave filed in advance or exceeding three (3) days shall be accompanied by a medical certification. In case medical consultation was not availed of, an affidavit should be executed by the applicant.',
    'An employee who is absent without approved leave shall not be entitled to receive his salary corresponding to the period of his unauthorized leave of absence.',
    'An application for leave of absence for thirty (30) calendar days or more shall be accompanied by a clearance from money and property accountabilities.',
  ]
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.6)
  let ry = y + 4.3
  rules.forEach((rule, index) => {
    const lines = doc.splitTextToSize(rule, width - 16)
    doc.text(`${index + 1}.`, x + 4, ry)
    doc.text(lines, x + 10, ry, { lineHeightFactor: 1.2 })
    ry += lines.length * 3.25 + 0.4
  })
  y = ry
  doc.line(x, y, right, y)

  // HR / Admin use only
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.text('HR/ADMIN USE ONLY:', x + 3, y + 5.5)
  checkbox(doc, x + 8, y + 11.5, approved, 'Recorded in System')
  checkbox(doc, x + 52, y + 11.5, !approved, 'Not Yet Recorded')
  fieldLabel(doc, 'Recorded by:', mid + 4, y + 5.5)
  fieldValue(doc, approved ? 'Triton system (automatic)' : '', mid + 24, y + 5.5, 58)
  fieldLabel(doc, 'Date:', mid + 4, y + 11.5)
  fieldValue(doc, approved && form.decided_at ? formatDate(form.decided_at, { dateStyle: 'medium' }) : '', mid + 24, y + 11.5, 58)
  y += 14.5
  doc.setLineWidth(0.4)
  doc.rect(x, top, width, y - top)

  const status = {
    filed: 'PENDING: WAITING FOR THE BRANCH ADMIN TO PREPARE',
    prepared: 'PENDING: WAITING FOR THE TAFI ADMIN TO CERTIFY',
    certified: 'PENDING: WAITING FOR THE STORE MANAGER TO APPROVE',
    manager_approved: 'PENDING: WAITING FOR THE OWNER TO ACCEPT',
  }
  watermark(doc, form.status === 'pending'
    ? status[form.approval_stage]
    : rejected ? `DENIED${form.rejection_reason ? `: ${form.rejection_reason}` : ''}`
      : form.status === 'cancelled' ? 'CANCELLED BY THE EMPLOYEE' : '')

  return saveBlob(doc.output('blob'), `${safeFileName('Leave', form.employee_name, form.start_date)}.pdf`)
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

  return saveBlob(doc.output('blob'), `${safeFileName('Payslip', employee.name, periodLabel)}.pdf`)
}
