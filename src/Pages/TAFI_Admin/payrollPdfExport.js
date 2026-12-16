// Printable payroll PDF: landscape, every column fits on one bond paper width.
// Amounts are whole pesos, the same rounding as the payroll XLSX. jsPDF loads only on download.
import { getBranchPayrollDetails, roundPayrollRow } from './payrollXlsxExport'

const COMPANY = 'TRITON ACCE FOOD INC.'

export const PAPER_SIZES = [
  { value: 'short', label: 'Short bond (8.5 × 11 in)', format: 'letter' },
  { value: 'long', label: 'Long bond (8.5 × 13 in)', format: [215.9, 330.2] },
  { value: 'a4', label: 'A4', format: 'a4' },
]

// Last paper size picked for payroll PDFs.
const PAPER_KEY = 'tafi-payroll-paper'
export const savedPaperSize = () => {
  try {
    const saved = window.localStorage.getItem(PAPER_KEY)
    return PAPER_SIZES.some((size) => size.value === saved) ? saved : 'short'
  } catch {
    return 'short'
  }
}
export const rememberPaperSize = (value) => {
  try {
    window.localStorage.setItem(PAPER_KEY, value)
  } catch {
    // Private mode: the choice is just not remembered.
  }
}

const MARGIN = 8
const INK = [30, 41, 59]
const MUTED = [100, 116, 139]
const LINE = [203, 213, 225]
const BAND = [241, 245, 249]
const ZEBRA = [248, 250, 252]

const peso = (value) => (typeof value === 'number' && Number.isFinite(value)
  ? (Math.round(value) === 0 ? '-' : Math.round(value).toLocaleString('en-PH'))
  : '')
const count = (value) => (value === null || value === undefined ? '' : String(Math.round(value * 100) / 100))

// [header, relative width, value, align, group]
const COLUMNS = [
  ['No.', 5, (row, index) => String(index + 1), 'center', 'Employee'],
  ['Employee\nID', 13, (row) => row.id, 'left', 'Employee'],
  ['Employee name', 38, (row) => row.name, 'left', 'Employee'],
  ['Status', 15, (row) => row.employmentClassification || '', 'left', 'Employee'],
  ['Monthly\nrate', 13, (row) => peso(row.monthlyRate), 'right', 'Rate'],
  ['Daily\nrate', 10, (row) => peso(row.dailyRate), 'right', 'Rate'],
  ['Present', 9, (row) => (row.hasAttendance ? count(row.presentDays) : ''), 'center', 'Days'],
  ['Leave\nw/ pay', 9, (row) => (row.hasAttendance ? count(row.leaveWithPayDays) : ''), 'center', 'Days'],
  ['Total\ndays', 9, (row) => count(row.totalDays), 'center', 'Days'],
  ['Basic\nsalary', 13, (row) => peso(row.basicSalary), 'right', 'Earnings'],
  ['Regular\nholiday', 11, (row) => peso(row.holiday_regular_pay), 'right', 'Earnings'],
  ['Overtime', 11, (row) => peso(row.overtime_pay), 'right', 'Earnings'],
  ['Special\nholiday', 11, (row) => peso(row.special_nonworking_holiday), 'right', 'Earnings'],
  ['Salary\ncredit', 13, (row) => peso(row.salaryCredit), 'right', 'Earnings'],
  ['SSS', 10, (row) => (row.hasContributions ? peso(row.sss) : ''), 'right', 'Deductions'],
  ['Phil-\nHealth', 10, (row) => (row.hasContributions ? peso(row.philhealth) : ''), 'right', 'Deductions'],
  ['Pag-IBIG', 10, (row) => (row.hasContributions ? peso(row.pagibig) : ''), 'right', 'Deductions'],
  ['HDMF\nloan', 10, (row) => peso(row.hdmfLoanDeduction), 'right', 'Deductions'],
  ['Cash\nadvance', 10, (row) => peso(row.cashAdvanceDeduction), 'right', 'Deductions'],
  ['Late', 9, (row) => peso(row.lateDeduction), 'right', 'Deductions'],
  ['Und', 9, (row) => peso(row.undertimeDeduction), 'right', 'Deductions'],
  ['Others', 10, (row) => peso(row.otherDeduction), 'right', 'Deductions'],
  ['Total\ndeduction', 13, (row) => (row.hasContributions ? peso(row.totalDeductions) : ''), 'right', 'Deductions'],
  ['Net pay', 14, (row) => peso(row.weeklyNet), 'right', 'Net'],
  ['Signature', 15, () => '', 'left', 'Net'],
]

const total = (rows, key, only = () => true) => rows.reduce((sum, row) => {
  const value = row[key]
  return sum + (only(row) && typeof value === 'number' && Number.isFinite(value) ? value : 0)
}, 0)

const TOTALS = {
  'Basic salary': (rows) => total(rows, 'basicSalary'),
  'Regular holiday': (rows) => total(rows, 'holiday_regular_pay'),
  Overtime: (rows) => total(rows, 'overtime_pay'),
  'Special holiday': (rows) => total(rows, 'special_nonworking_holiday'),
  'Salary credit': (rows) => total(rows, 'salaryCredit'),
  SSS: (rows) => total(rows, 'sss', (row) => row.hasContributions),
  PhilHealth: (rows) => total(rows, 'philhealth', (row) => row.hasContributions),
  'Pag-IBIG': (rows) => total(rows, 'pagibig', (row) => row.hasContributions),
  'HDMF loan': (rows) => total(rows, 'hdmfLoanDeduction'),
  'Cash advance': (rows) => total(rows, 'cashAdvanceDeduction'),
  Late: (rows) => total(rows, 'lateDeduction'),
  Und: (rows) => total(rows, 'undertimeDeduction'),
  Others: (rows) => total(rows, 'otherDeduction'),
  'Total deduction': (rows) => total(rows, 'totalDeductions', (row) => row.hasContributions),
  'Net pay': (rows) => total(rows, 'weeklyNet'),
}

// Writes text inside a cell, shrinking then cutting it so it never spills into the next column.
function cellText(doc, text, x, y, width, align, size) {
  if (!text) return
  let fontSize = size
  doc.setFontSize(fontSize)
  const minimum = /^[\d,.\s-]+$/.test(text) ? size - 1.5 : size - 0.6
  while (doc.getTextWidth(text) > width - 1.6 && fontSize > minimum) {
    fontSize -= 0.25
    doc.setFontSize(fontSize)
  }
  let shown = text
  while (shown.length > 1 && doc.getTextWidth(shown) > width - 1.6) shown = shown.slice(0, -2) + '…'
  const tx = align === 'right' ? x + width - 0.8 : align === 'center' ? x + width / 2 : x + 0.8
  doc.text(shown, tx, y, { align: align === 'left' ? 'left' : align })
  doc.setFontSize(size)
}

function pageHeader(doc, { title, subtitle, note }) {
  const width = doc.internal.pageSize.getWidth()
  doc.setTextColor(...INK)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.text(COMPANY, MARGIN, MARGIN + 5)
  doc.setFontSize(10.5)
  doc.text(title, MARGIN, MARGIN + 10.5)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(...MUTED)
  doc.text(subtitle, MARGIN, MARGIN + 15)
  if (note) doc.text(note, width - MARGIN, MARGIN + 5, { align: 'right' })
  doc.setDrawColor(...INK)
  doc.setLineWidth(0.4)
  doc.line(MARGIN, MARGIN + 17.5, width - MARGIN, MARGIN + 17.5)
  doc.setLineWidth(0.15)
  doc.setTextColor(...INK)
  return MARGIN + 21
}

function tableHeader(doc, columns, y) {
  // Group band (Employee / Rate / Days / Earnings / Deductions / Net)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.5)
  let start = 0
  while (start < columns.length) {
    let end = start
    while (end + 1 < columns.length && columns[end + 1].group === columns[start].group) end += 1
    const x = columns[start].x
    const width = columns[end].x + columns[end].width - x
    doc.setFillColor(...INK)
    doc.rect(x, y, width, 4.2, 'F')
    doc.setTextColor(255, 255, 255)
    doc.text(columns[start].group.toUpperCase(), x + width / 2, y + 2.9, { align: 'center' })
    doc.setDrawColor(255, 255, 255)
    doc.line(x, y, x, y + 4.2)
    start = end + 1
  }
  y += 4.2
  doc.setFillColor(...BAND)
  const last = columns[columns.length - 1]
  doc.rect(columns[0].x, y, last.x + last.width - columns[0].x, 7.5, 'F')
  doc.setTextColor(...INK)
  doc.setFontSize(5.8)
  doc.setDrawColor(...LINE)
  columns.forEach((column) => {
    const lines = column.lines
    let size = 5.8
    while (size > 4.4 && lines.some((line) => doc.getTextWidth(line) * (size / doc.getFontSize()) > column.width - 1.2)) size -= 0.2
    doc.setFontSize(size)
    const ty = lines.length === 1 ? y + 4.6 : y + 3.1
    const tx = column.align === 'right' ? column.x + column.width - 0.8 : column.align === 'center' ? column.x + column.width / 2 : column.x + 0.8
    doc.text(lines, tx, ty, { align: column.align === 'left' ? 'left' : column.align, lineHeightFactor: 1.15 })
    doc.line(column.x, y, column.x, y + 7.5)
    doc.setFontSize(5.8)
  })
  doc.line(last.x + last.width, y, last.x + last.width, y + 7.5)
  doc.line(columns[0].x, y + 7.5, last.x + last.width, y + 7.5)
  doc.setFont('helvetica', 'normal')
  return y + 7.5
}

function layoutColumns(doc) {
  const available = doc.internal.pageSize.getWidth() - MARGIN * 2
  const units = COLUMNS.reduce((sum, column) => sum + column[1], 0)
  let x = MARGIN
  return COLUMNS.map(([label, units_, value, align, group]) => {
    const width = (units_ / units) * available
    const column = { header: label.replace('-\n', '').replace(/\n/g, ' '), lines: label.split('\n'), width, value, align, group, x }
    x += width
    return column
  })
}

function signatures(doc, y, details) {
  const width = doc.internal.pageSize.getWidth() - MARGIN * 2
  const slot = width / 3
  const people = [
    ['Prepared by', details?.administrativeOfficer ?? '', 'Administrative Officer'],
    ['Checked by', details?.branchManager ?? '', 'Branch Manager'],
    ['Approved by', '', 'TAFI Admin'],
  ]
  people.forEach(([label, name, role], index) => {
    const x = MARGIN + slot * index + 4
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...MUTED)
    doc.text(`${label}:`, x, y)
    doc.setTextColor(...INK)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    if (name) doc.text(name, x + (slot - 12) / 2, y + 9, { align: 'center' })
    doc.setDrawColor(...INK)
    doc.line(x, y + 10, x + slot - 12, y + 10)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...MUTED)
    doc.text(role, x + (slot - 12) / 2, y + 13.5, { align: 'center' })
  })
  doc.setTextColor(...INK)
}

// One branch, starting on a new page (except the first).
function drawBranch(doc, section, { first, generated }) {
  if (!first) doc.addPage()
  const height = doc.internal.pageSize.getHeight()
  const columns = layoutColumns(doc)
  const rows = section.rows.map(roundPayrollRow)
  const head = {
    title: `${section.payrollTitle} — ${section.branchName}`,
    subtitle: section.coveredText,
    note: `${rows.length} employee${rows.length === 1 ? '' : 's'} · Printed ${generated}`,
  }
  const rowHeight = 5.6
  const bottom = height - MARGIN - 6
  let y = tableHeader(doc, columns, pageHeader(doc, head))

  rows.forEach((row, index) => {
    if (y + rowHeight > bottom) {
      doc.addPage()
      y = tableHeader(doc, columns, pageHeader(doc, { ...head, title: `${head.title} (continued)` }))
    }
    if (index % 2 === 1) {
      doc.setFillColor(...ZEBRA)
      doc.rect(MARGIN, y, columns.at(-1).x + columns.at(-1).width - MARGIN, rowHeight, 'F')
    }
    columns.forEach((column) => {
      doc.setFont('helvetica', column.header === 'Employee name' || column.header === 'Net pay' ? 'bold' : 'normal')
      cellText(doc, String(column.value(row, index) ?? ''), column.x, y + 3.8, column.width, column.align, 6.6)
    })
    doc.setDrawColor(...LINE)
    doc.line(MARGIN, y + rowHeight, columns.at(-1).x + columns.at(-1).width, y + rowHeight)
    y += rowHeight
  })

  if (rows.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8)
    doc.setTextColor(...MUTED)
    doc.text('No active employees in this branch.', MARGIN + 2, y + 5)
    doc.setTextColor(...INK)
    y += 8
  }

  // Totals row
  if (y + 7 > bottom) {
    doc.addPage()
    y = tableHeader(doc, columns, pageHeader(doc, { ...head, title: `${head.title} (continued)` }))
  }
  doc.setFillColor(...BAND)
  doc.rect(MARGIN, y, columns.at(-1).x + columns.at(-1).width - MARGIN, 6.5, 'F')
  doc.setDrawColor(...INK)
  doc.setLineWidth(0.35)
  doc.line(MARGIN, y, columns.at(-1).x + columns.at(-1).width, y)
  doc.setLineWidth(0.15)
  doc.setFont('helvetica', 'bold')
  cellText(doc, 'TOTAL', columns[2].x, y + 4.4, columns[2].width, 'left', 7)
  columns.forEach((column) => {
    if (TOTALS[column.header]) cellText(doc, peso(TOTALS[column.header](rows)), column.x, y + 4.4, column.width, 'right', 6.6)
  })
  y += 6.5

  // Signatures, on a new page if there is no room.
  if (y + 24 > bottom) {
    doc.addPage()
    y = pageHeader(doc, { ...head, title: `${head.title} (continued)` })
  }
  signatures(doc, y + 9, getBranchPayrollDetails(section.branchName))
}

// Summary page for the all-branches PDF.
function drawSummary(doc, sections, { title, subtitle, generated }) {
  let y = pageHeader(doc, { title, subtitle, note: `Printed ${generated}` })
  const width = doc.internal.pageSize.getWidth() - MARGIN * 2
  const cols = [
    ['Branch', 0.2, 'left'], ['Payroll', 0.1, 'left'], ['Period', 0.26, 'left'], ['Employees', 0.08, 'center'],
    ['Salary credit', 0.12, 'right'], ['Total deduction', 0.12, 'right'], ['Net pay', 0.12, 'right'],
  ]
  let x = MARGIN
  const layout = cols.map(([header, share, align]) => {
    const column = { header, width: width * share, align, x }
    x += column.width
    return column
  })
  doc.setFillColor(...INK)
  doc.rect(MARGIN, y, width, 7, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  layout.forEach((column) => cellText(doc, column.header.toUpperCase(), column.x + 1, y + 4.7, column.width - 2, column.align, 7.5))
  doc.setTextColor(...INK)
  y += 7

  const grand = { employees: 0, salary: 0, deductions: 0, net: 0 }
  sections.forEach((section, index) => {
    const rows = section.rows.map(roundPayrollRow)
    const values = {
      employees: rows.length,
      salary: TOTALS['Salary credit'](rows),
      deductions: TOTALS['Total deduction'](rows),
      net: TOTALS['Net pay'](rows),
    }
    Object.keys(grand).forEach((key) => { grand[key] += values[key] })
    if (index % 2 === 1) {
      doc.setFillColor(...ZEBRA)
      doc.rect(MARGIN, y, width, 7, 'F')
    }
    const cells = [section.branchName, section.frequencyLabel, section.periodText, String(values.employees), peso(values.salary), peso(values.deductions), peso(values.net)]
    layout.forEach((column, i) => {
      doc.setFont('helvetica', i === 0 || i === 6 ? 'bold' : 'normal')
      cellText(doc, cells[i], column.x + 1, y + 4.7, column.width - 2, column.align, 8.5)
    })
    doc.setDrawColor(...LINE)
    doc.line(MARGIN, y + 7, MARGIN + width, y + 7)
    y += 7
  })

  doc.setFillColor(...BAND)
  doc.rect(MARGIN, y, width, 8, 'F')
  doc.setDrawColor(...INK)
  doc.setLineWidth(0.35)
  doc.line(MARGIN, y, MARGIN + width, y)
  doc.setLineWidth(0.15)
  doc.setFont('helvetica', 'bold')
  const totals = ['ALL BRANCHES', '', '', String(grand.employees), peso(grand.salary), peso(grand.deductions), peso(grand.net)]
  layout.forEach((column, i) => cellText(doc, totals[i], column.x + 1, y + 5.3, column.width - 2, column.align, 9))
  y += 14
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(...MUTED)
  doc.text('Amounts are in Philippine pesos, rounded to the nearest peso. Each branch follows on its own page.', MARGIN, y)
  doc.setTextColor(...INK)
}

function pageNumbers(doc) {
  const pages = doc.getNumberOfPages()
  const width = doc.internal.pageSize.getWidth()
  const height = doc.internal.pageSize.getHeight()
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...MUTED)
    doc.text('Amounts in PHP (whole pesos)', MARGIN, height - MARGIN + 2)
    doc.text(`Page ${page} of ${pages}`, width - MARGIN, height - MARGIN + 2, { align: 'right' })
  }
}

/**
 * sections: [{ branchName, payrollTitle, frequencyLabel, periodText, coveredText, rows }]
 * summary: { title, subtitle } adds a first page with every branch's totals.
 */
export async function downloadPayrollPdf({ sections, paper = 'short', fileName, summary }) {
  const { jsPDF } = await import('jspdf')
  const format = PAPER_SIZES.find((size) => size.value === paper)?.format ?? 'letter'
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format })
  const generated = new Date().toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })
  doc.setLineWidth(0.15)
  if (summary) drawSummary(doc, sections, { ...summary, generated })
  sections.forEach((section, index) => drawBranch(doc, section, { first: !summary && index === 0, generated }))
  pageNumbers(doc)
  doc.setProperties({ title: fileName.replace(/\.pdf$/, ''), creator: 'TAFI Admin' })
  doc.save(fileName)
  return fileName
}

const slug = (text) => String(text || 'branch').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'branch'

const longDate = (dateKey) => {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}

// Section fields for one branch and period.
export function payrollSection({ branchName, period, rows }) {
  const isSemiMonthly = period.frequency === 'semi_monthly'
  return {
    branchName,
    rows,
    payrollTitle: isSemiMonthly ? 'SEMI-MONTHLY PAYROLL' : 'WEEKLY PAYROLL',
    frequencyLabel: isSemiMonthly ? 'Semi-monthly' : 'Weekly',
    periodText: `${period.label} · ${longDate(period.startDate).replace(/, \d{4}$/, '')} – ${longDate(period.endDate)}`,
    coveredText: `${period.label} — Covered from ${longDate(period.startDate)} to ${longDate(period.endDate)}`,
  }
}

export function payrollPdfFileName({ branchName, monthKey, period }) {
  const part = period
    ? period.frequency === 'semi_monthly'
      ? `${period.index === 0 ? '1st' : '2nd'}-half`
      : period.type === 'week' ? `week-${period.weekNumber}` : `covered-${period.startDay}-${period.endDay}`
    : 'all-periods'
  return `payroll-${branchName ? slug(branchName) : 'all-branches'}-${monthKey}-${part}.pdf`
}
