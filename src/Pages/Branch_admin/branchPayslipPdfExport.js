// Monthly payslip as a PDF, laid out like the PaySlip.xlsx template: logo and green
// "MONTHLY PAYSLIP" header, employee information, summary, Earnings and Deductions boxes,
// payee signature and Prepared by / Approved by. Same figures as the Excel payslip.
import logoUrl from '../TAFI_Admin/xlsl_format/payroll-logo.png'
import { downloadBranchPayslipWorkbook, payslipFigures } from './branchPayslipXlsxExport'

// The payslip file type (PDF or Excel), remembered on this device.
const FORMAT_KEY = 'payslip-file-format'
export const PAYSLIP_FORMATS = [
  { value: 'pdf', label: 'PDF' },
  { value: 'xlsx', label: 'Excel (.xlsx)' },
]

export function savedPayslipFormat() {
  try {
    return localStorage.getItem(FORMAT_KEY) === 'xlsx' ? 'xlsx' : 'pdf'
  } catch {
    return 'pdf'
  }
}

export function rememberPayslipFormat(format) {
  try {
    localStorage.setItem(FORMAT_KEY, format)
  } catch {
    // Storage can be unavailable (private mode); the choice just isn't remembered.
  }
}

export function downloadPayslipFile(payslip, branchName, format) {
  return format === 'xlsx'
    ? downloadBranchPayslipWorkbook(payslip, branchName)
    : downloadBranchPayslipPdf(payslip)
}

const GREEN = [56, 118, 29] // 38761D
const GRAY_VALUE = [217, 217, 217] // D9D9D9
const GRAY_SUMMARY = [239, 239, 239] // EFEFEF
const GRAY_BAR = [183, 183, 183] // B7B7B7
const BLACK = [0, 0, 0]

const amount = (value) => (value === 0 ? '-' : Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const days = (value) => (value === 0 || value === null || value === undefined ? '-' : String(Math.round(Number(value) * 100) / 100))

async function loadLogo() {
  try {
    const response = await fetch(logoUrl)
    if (!response.ok) return null
    const blob = await response.blob()
    return await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

function cell(doc, { x, y, w, h, text = '', fill, color = BLACK, bold = false, size = 10, align = 'left', border = false }) {
  if (fill) {
    doc.setFillColor(...fill)
    doc.rect(x, y, w, h, 'F')
  }
  if (border) {
    doc.setDrawColor(...BLACK)
    doc.setLineWidth(0.2)
    doc.rect(x, y, w, h)
  }
  if (text === '' || text === null || text === undefined) return
  doc.setFont('helvetica', bold ? 'bold' : 'normal')
  let fontSize = size
  doc.setFontSize(fontSize)
  const value = String(text)
  while (doc.getTextWidth(value) > w - 2.4 && fontSize > size - 3) {
    fontSize -= 0.25
    doc.setFontSize(fontSize)
  }
  const tx = align === 'center' ? x + w / 2 : align === 'right' ? x + w - 1.5 : x + 1.5
  doc.setTextColor(...color)
  doc.text(value, tx, y + h / 2 + fontSize * 0.3528 * 0.35, { align })
  doc.setTextColor(...BLACK)
}

// A bordered box with a gray title bar, a Descriptions / Amount heading and the lines.
function itemsBox(doc, { x, y, w, title, rows, totals }) {
  const line = 5.1
  const top = y
  cell(doc, { x, y, w, h: 6.5, text: title, fill: GRAY_BAR, bold: true, size: 11 })
  y += 7.5
  const descWidth = w * 0.62
  cell(doc, { x, y, w: descWidth, h: line, text: 'Descriptions', bold: true, size: 10, align: 'center' })
  cell(doc, { x: x + descWidth, y, w: w - descWidth, h: line, text: 'Amount', bold: true, size: 10, align: 'center' })
  doc.setLineWidth(0.2)
  doc.line(x + 4, y + line, x + w - 4, y + line)
  y += line + 1
  rows.forEach(([label, value]) => {
    cell(doc, { x: x + 3, y, w: descWidth - 3, h: line, text: label, size: 10 })
    cell(doc, { x: x + descWidth, y, w: w - descWidth, h: line, text: amount(value), size: 10, align: 'center' })
    y += line
  })
  y += 1
  totals.forEach(([label, value]) => {
    cell(doc, { x: x + descWidth - 40, y, w: 40, h: line + 0.6, text: label, bold: true, size: 10.5, align: 'right' })
    cell(doc, { x: x + descWidth, y, w: w - descWidth, h: line + 0.6, text: amount(value), bold: true, size: 10.5, align: 'center' })
    y += line + 1
  })
  y += 1
  doc.setDrawColor(...BLACK)
  doc.setLineWidth(0.5)
  doc.rect(x, top, w, y - top)
  return y
}

export async function downloadBranchPayslipPdf(payslip) {
  const [{ jsPDF }, logo] = await Promise.all([import('jspdf'), loadLogo()])
  const figures = payslipFigures(payslip)
  const { employee } = figures
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const x = 12
  const width = pageWidth - 24

  // Letterhead
  if (logo) doc.addImage(logo, 'PNG', x, 8, 34, 19.5)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text('P-7, Brgy. Bancasi, Butuan City', x, 31)
  doc.text('Contact No: +63 948-302-7109  / e-mail: tritonaccefoodinc2025@gmail.com', x, 35)
  doc.setFillColor(...GREEN)
  doc.rect(pageWidth - x - 78, 13, 78, 12, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(17)
  doc.text('MONTHLY PAYSLIP', pageWidth - x - 39, 21.2, { align: 'center' })
  doc.setTextColor(...BLACK)

  // Employee information (left) and month / pay type / period (right)
  let y = 40
  const left = width * 0.6
  const nameWidth = left * 0.58
  const right = width - left - 3
  const rx = x + left + 3
  const third = right / 3
  cell(doc, { x, y, w: nameWidth, h: 7, text: 'EMPLOYEE INFORMATION', fill: GREEN, color: [255, 255, 255], bold: true, size: 10.5 })
  cell(doc, { x: x + nameWidth, y, w: left - nameWidth, h: 7, text: 'POSITION', fill: GREEN, color: [255, 255, 255], bold: true, size: 10.5 })
  ;['MONTH', 'PAY TYPE', 'PERIOD'].forEach((label, index) => cell(doc, { x: rx + third * index, y, w: third, h: 7, text: label, fill: GREEN, color: [255, 255, 255], bold: true, size: 9.5 }))
  y += 7
  cell(doc, { x, y, w: nameWidth, h: 8, text: figures.employeeName.toLocaleUpperCase('en-PH'), bold: true, size: 11 })
  cell(doc, { x: x + nameWidth, y, w: left - nameWidth, h: 8, text: employee.position || '—', size: 10 })
  ;[figures.monthLabel, 'Monthly', figures.periodLabel].forEach((value, index) => cell(doc, { x: rx + third * index, y, w: third, h: 8, text: value, fill: GRAY_VALUE, size: 9.5 }))
  y += 8
  cell(doc, { x, y, w: left, h: 6, text: employee.address || 'Address not provided', size: 10 })
  ;['EMPLOYEE ID', 'EMPLOYMENT STATUS', 'PAYMENT METHOD'].forEach((label, index) => cell(doc, { x: rx + third * index, y, w: third, h: 6.5, text: label, fill: GREEN, color: [255, 255, 255], bold: true, size: 8 }))
  y += 6.5
  cell(doc, { x, y, w: left, h: 6, text: employee.phone ? `Phone: ${employee.phone}` : 'Phone: Not provided', size: 10 })
  ;[employee.id, employee.employmentClassification || '—', 'Not specified'].forEach((value, index) => cell(doc, { x: rx + third * index, y, w: third, h: 6.5, text: value, fill: GRAY_VALUE, size: 9.5 }))
  y += 6.5
  cell(doc, { x, y, w: left, h: 6, text: employee.email ? `Email: ${employee.email}` : 'Email: Not provided', size: 10 })
  y += 9

  // Summary
  const half = (width - 4) / 2
  const issued = new Date().toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })
  const summary = [
    ['Gross Salary:', amount(figures.totalEarnings), 'Net Pay:', amount(figures.netPay)],
    ['Working Days:', days(payslip.paidDays), 'Absences', days(payslip.absenceDays)],
    ['Date Issued:', issued, 'Leave', days(payslip.leaveDays)],
  ]
  summary.forEach(([label, value, label2, value2], index) => {
    cell(doc, { x, y, w: half * 0.5, h: 6.5, text: label, fill: GRAY_SUMMARY, size: 10.5 })
    cell(doc, { x: x + half * 0.5, y, w: half * 0.5, h: 6.5, text: value, fill: GRAY_SUMMARY, bold: index === 0, size: 10.5 })
    cell(doc, { x: x + half + 4, y, w: half * 0.5, h: 6.5, text: label2, fill: GRAY_SUMMARY, size: 10.5 })
    cell(doc, { x: x + half + 4 + half * 0.5, y, w: half * 0.5, h: 6.5, text: value2, fill: GRAY_SUMMARY, bold: index === 0, size: 10.5 })
    y += 6.9
  })
  y += 4

  // Earnings and deductions
  const { earnings, deductions } = figures
  y = itemsBox(doc, {
    x, y, w: width, title: 'EARNINGS',
    rows: [
      ['Basic Salary', earnings.basicSalary], ['Overtime Pay', earnings.overtimePay], ['Holiday Pay', earnings.holidayPay],
      ['Sick Leave Pay', earnings.sickLeavePay], ['Vacation Leave Pay', earnings.vacationLeavePay], ['Allowance', earnings.allowance],
      ['Meals', earnings.meals], ['Transportation', earnings.transportation],
    ],
    totals: [['Total Earnings', figures.totalEarnings]],
  }) + 3
  y = itemsBox(doc, {
    x, y, w: width, title: 'DEDUCTIONS',
    rows: [
      ['Lates/Undertime', deductions.lateAndUndertime], ['SSS Contribution', deductions.sss], ['Philhealth Contribution', deductions.philhealth],
      ['Pagibig Contribution', deductions.pagibig], ['Pagibig Loan', deductions.pagibigLoan], ['SSS Loan', deductions.sssLoan],
      ['Cash Advance', deductions.cashAdvance], ['Others', deductions.others],
    ],
    totals: [['Total Deductions', figures.totalDeductions], ['NET PAY', figures.netPay]],
  })

  // Payee signature
  y += 13
  doc.setLineWidth(0.7)
  doc.line(pageWidth / 2 - 42, y, pageWidth / 2 + 42, y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text("PAYEE'S SIGNATURE OVER PRINTED NAME", pageWidth / 2, y + 4.5, { align: 'center' })

  // Prepared by / Approved by
  y += 11
  const signer = (sx, label, name, title) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.text(label, sx, y)
    doc.setFont('helvetica', 'bold')
    doc.text(name, sx + 12, y + 9)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.text(title, sx + 12, y + 13.5)
  }
  signer(x + 6, 'Prepared by:', 'RELYN C. BIHAG', 'Administrative Officer II')
  signer(pageWidth / 2 + 14, 'Approved by:', 'APRIL A. DABALOS', 'President')

  const fileName = `${figures.fileStem}.pdf`
  doc.setProperties({ title: `${figures.employeeName} payslip - ${figures.monthLabel}`, creator: 'TAFI System' })
  doc.save(fileName)
  return fileName
}
