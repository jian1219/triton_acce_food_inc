// Printable payroll PDF in the same format as the payroll workbook (payroll example.xlsx):
// logo and branch header, green two-row column headings, peso amounts in whole pesos,
// a green TOTAL row and the four signatories. Landscape, every column on the paper width.
// jsPDF loads only on download.
import logoUrl from './xlsl_format/payroll-logo.png'
import { getBranchPayrollDetails, roundPayrollRow } from './payrollXlsxExport'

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

const MARGIN = 7
const GREEN = [56, 118, 29] // 38761D, heading row
const GREEN_MID = [106, 168, 79] // 6AA84F, sub-headings
const GREEN_LIGHT = [146, 208, 80] // 92D050, contributions and TOTAL row
const BLACK = [0, 0, 0]
const LINK = [17, 85, 204]
const MIN_ROWS = 22 // the workbook has 22 employee rows

const ADDRESS = 'P-7, Brgy. Bancasi, Butuan City, Agusan del Norte'
const PHONE = 'Tel. No.: 085-817-3917/09121834990'
const ACKNOWLEDGEMENT = 'We acknowledge receipt of the sum shown opposite our names as full compensation for services rendered for the period stated.'
const REVIEWED_BY = ['RELYN C. BIHAG', 'Administrative Officer II']
const APPROVED_BY = ['MARICRIS L. MACLANG', 'Corporate Secretary']

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)
const count = (value) => (value === null || value === undefined ? '' : String(Math.round(value * 100) / 100))

// Columns A–Z of the workbook with their Excel widths. `money` cells print as ₱ amounts.
// Grouped headings: [group label, sub-label, sub-heading fill].
const COLUMNS = [
  { label: 'No.', width: 5, align: 'center', value: (row, index) => String(index + 1) },
  { label: 'EMPLOYEE ID NO.', width: 23, value: (row) => row.id },
  { label: 'EMPLOYEE NAME', width: 33, wrap: true, value: (row) => row.name },
  { label: 'EMPLOYMENT STATUS', width: 15.5, value: (row) => row.employmentClassification || '' },
  { label: 'POSITION', width: 24, wrap: true, value: (row) => row.position || '' },
  { label: 'MONTHLY RATE', width: 12, money: (row) => row.monthlyRate },
  { label: 'DAILY RATE', width: 10, money: (row) => row.dailyRate },
  { group: 'NO. OF DAYS', label: 'Working Days', fill: GREEN_MID, width: 8.5, align: 'center', value: (row) => (row.hasAttendance ? count(row.presentDays) : '') },
  { group: 'NO. OF DAYS', label: 'Leave w/ Pay', fill: GREEN_MID, width: 8.5, align: 'center', value: (row) => (row.hasAttendance ? count(row.leaveWithPayDays) : '') },
  { label: 'TOTAL NO. OF DAYS', width: 9, align: 'center', value: (row) => count(row.totalDays) },
  { label: 'BASIC SALARY', width: 12.63, money: (row) => row.basicSalary, total: 'basicSalary' },
  { label: 'REGULAR HOLIDAY', width: 11, money: (row) => row.holiday_regular_pay },
  { label: 'OVERTIME', width: 11, money: (row) => row.overtime_pay },
  { label: 'SPECIAL NON-WORKING HOLIDAY', width: 12, money: (row) => row.special_nonworking_holiday },
  { label: 'MONTHLY SALARY CREDIT', width: 12.5, money: (row) => row.salaryCredit, total: 'salaryCredit' },
  { group: 'MANDATORY CONTRIBUTION', label: 'SSS', fill: GREEN_LIGHT, width: 10.5, money: (row) => (row.hasContributions ? row.sss : null) },
  { group: 'MANDATORY CONTRIBUTION', label: 'PhilHealth', fill: GREEN_LIGHT, width: 10.5, money: (row) => (row.hasContributions ? row.philhealth : null) },
  { group: 'MANDATORY CONTRIBUTION', label: 'Pag-Ibig', fill: GREEN_LIGHT, width: 10.5, money: (row) => (row.hasContributions ? row.pagibig : null) },
  { group: 'DEDUCTIONS', label: 'HDMF Loan', fill: GREEN_MID, width: 10.5, money: (row) => row.hdmfLoanDeduction },
  { group: 'DEDUCTIONS', label: 'CA', fill: GREEN_MID, width: 10.5, money: (row) => row.cashAdvanceDeduction },
  { group: 'DEDUCTIONS', label: 'Late', fill: GREEN_MID, width: 10, money: (row) => row.lateDeduction },
  { group: 'DEDUCTIONS', label: 'Und', fill: GREEN_MID, width: 10, money: (row) => row.undertimeDeduction },
  { label: 'OTHERS', width: 10.5, money: (row) => row.otherDeduction },
  { label: 'TOTAL DEDUCTIONS', width: 12, money: (row) => (row.hasContributions ? row.totalDeductions : null), total: 'totalDeductions' },
  { label: 'TOTAL NET PAY', width: 13, money: (row) => row.weeklyNet, total: 'weeklyNet' },
  { label: 'SIGNATURE', width: 20, value: () => '' },
]

const totalOf = (rows, key) => rows.reduce((sum, row) => {
  const value = key === 'totalDeductions' && !row.hasContributions ? null : row[key]
  return sum + (isNumber(value) ? value : 0)
}, 0)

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

// jsPDF's built-in fonts have no ₱, so the peso sign is a P with its two bars drawn in.
function pesoSign(doc, x, y, size) {
  doc.text('P', x, y)
  const width = doc.getTextWidth('P')
  const cap = size * 0.3528 * 0.72
  doc.setLineWidth(size * 0.012)
  doc.line(x - width * 0.18, y - cap * 0.74, x + width * 0.92, y - cap * 0.74)
  doc.line(x - width * 0.18, y - cap * 0.56, x + width * 0.92, y - cap * 0.56)
  return width
}

// "₱10,769" right-aligned in the cell, "₱ -" for zero, nothing for an empty value.
function pesoCell(doc, value, x, y, width, size) {
  if (!isNumber(value)) return
  const rounded = Math.round(value)
  const text = rounded === 0 ? ' -' : `${rounded < 0 ? '-' : ''}${Math.abs(rounded).toLocaleString('en-PH')}`
  let fontSize = size
  doc.setFontSize(fontSize)
  while (doc.getTextWidth(`P${text}`) > width - 1.4 && fontSize > size - 1.6) {
    fontSize -= 0.2
    doc.setFontSize(fontSize)
  }
  const right = x + width - 0.8
  doc.text(text, right, y, { align: 'right' })
  pesoSign(doc, right - doc.getTextWidth(text) - doc.getTextWidth('P') - 0.15, y, fontSize)
  doc.setFontSize(size)
}

// Plain text in a cell, shrunk a little and then cut so it never spills into the next column.
// With `wrap`, text that still does not fit goes on two smaller lines.
function textCell(doc, text, x, y, width, align, size, wrap = false) {
  if (!text) return
  let fontSize = size
  doc.setFontSize(fontSize)
  while (doc.getTextWidth(text) > width - 1.4 && fontSize > size - 1.6) {
    fontSize -= 0.2
    doc.setFontSize(fontSize)
  }
  if (wrap && doc.getTextWidth(text) > width - 1.4) {
    doc.setFontSize(size - 1.4)
    const lines = doc.splitTextToSize(text, width - 1.4).slice(0, 2)
    doc.text(lines, x + 0.8, y - 1.05, { lineHeightFactor: 1.05 })
    doc.setFontSize(size)
    return
  }
  let shown = text
  while (shown.length > 1 && doc.getTextWidth(shown) > width - 1.4) shown = `${shown.slice(0, -2)}…`
  const tx = align === 'right' ? x + width - 0.8 : align === 'center' ? x + width / 2 : x + 0.8
  doc.text(shown, tx, y, { align })
  doc.setFontSize(size)
}

// Wrapped white heading text, shrinking until every line fits the cell.
function wrapWords(doc, text, width) {
  const lines = []
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1]
    if (last && doc.getTextWidth(`${last} ${word}`) <= width) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}

function headingText(doc, text, x, y, width, height) {
  let size = 5.6
  let lines
  for (;;) {
    doc.setFontSize(size)
    lines = wrapWords(doc, text, width - 1)
    const tooWide = lines.some((line) => doc.getTextWidth(line) > width - 1)
    if ((!tooWide && lines.length * size * 0.3528 * 1.15 <= height - 0.6) || size <= 3.6) break
    size -= 0.1
  }
  const lineHeight = size * 0.3528 * 1.15
  const top = y + height / 2 - (lines.length * lineHeight) / 2 + lineHeight * 0.78
  doc.text(lines, x + width / 2, top, { align: 'center', lineHeightFactor: 1.15 })
}

function layoutColumns(doc) {
  const available = doc.internal.pageSize.getWidth() - MARGIN * 2
  const units = COLUMNS.reduce((sum, column) => sum + column.width, 0)
  let x = MARGIN
  return COLUMNS.map((column) => {
    const width = (column.width / units) * available
    const placed = { ...column, x, w: width }
    x += width
    return placed
  })
}

// Logo, address, branch email, branch name, payroll title and the covered period, centered.
function drawHeader(doc, section, logo, details) {
  const center = doc.internal.pageSize.getWidth() / 2
  let y = MARGIN
  if (logo) {
    doc.addImage(logo, 'PNG', center - 15, y, 30, 17.2)
    y += 19.5
  } else {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(13)
    doc.text('TRITON ACCE FOOD INC.', center, y + 6, { align: 'center' })
    y += 9
  }
  doc.setTextColor(...BLACK)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.text(ADDRESS, center, y, { align: 'center' })
  doc.text(PHONE, center, y + 3.3, { align: 'center' })
  y += 6.6
  if (details?.email) {
    doc.setTextColor(...LINK)
    doc.text(details.email, center, y, { align: 'center' })
    const width = doc.getTextWidth(details.email)
    doc.setDrawColor(...LINK)
    doc.setLineWidth(0.15)
    doc.line(center - width / 2, y + 0.5, center + width / 2, y + 0.5)
    doc.setDrawColor(...BLACK)
    doc.setTextColor(...BLACK)
    y += 3.6
  }
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.text(details?.branchLabel ?? section.branchName, center, y, { align: 'center' })
  doc.setFontSize(9.5)
  doc.text(section.payrollTitle, center, y + 4, { align: 'center' })
  doc.setFontSize(7.8)
  doc.text(section.coveredText, center, y + 8, { align: 'center' })
  y += 12
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.text(ACKNOWLEDGEMENT, MARGIN + 2, y)
  return y + 2
}

// Two heading rows: green labels, with grouped columns split into lighter sub-headings.
function drawTableHeading(doc, columns, y) {
  const top = 7.2
  const bottom = 5.4
  doc.setLineWidth(0.2)
  doc.setDrawColor(...BLACK)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(255, 255, 255)
  let index = 0
  while (index < columns.length) {
    const column = columns[index]
    if (column.group) {
      let end = index
      while (end + 1 < columns.length && columns[end + 1].group === column.group) end += 1
      const width = columns[end].x + columns[end].w - column.x
      doc.setFillColor(...GREEN)
      doc.rect(column.x, y, width, top, 'FD')
      headingText(doc, column.group, column.x, y, width, top)
      for (let sub = index; sub <= end; sub += 1) {
        doc.setFillColor(...columns[sub].fill)
        doc.rect(columns[sub].x, y + top, columns[sub].w, bottom, 'FD')
        headingText(doc, columns[sub].label, columns[sub].x, y + top, columns[sub].w, bottom)
      }
      index = end + 1
    } else {
      doc.setFillColor(...GREEN)
      doc.rect(column.x, y, column.w, top + bottom, 'FD')
      headingText(doc, column.label, column.x, y, column.w, top + bottom)
      index += 1
    }
  }
  doc.setTextColor(...BLACK)
  doc.setFont('helvetica', 'normal')
  return y + top + bottom
}

function drawRow(doc, columns, row, index, y, height) {
  doc.setLineWidth(0.2)
  columns.forEach((column) => {
    doc.rect(column.x, y, column.w, height)
    if (!row) return
    const baseline = y + height / 2 + 1.1
    if (column.money) pesoCell(doc, column.money(row), column.x, baseline, column.w, 6.4)
    else textCell(doc, String(column.value(row, index) ?? ''), column.x, baseline, column.w, column.align ?? 'left', 6.4, column.wrap)
  })
}

function drawTotalRow(doc, columns, rows, y, height) {
  const last = columns[columns.length - 1]
  doc.setFillColor(...GREEN_LIGHT)
  doc.rect(MARGIN, y, last.x + last.w - MARGIN, height, 'F')
  doc.setLineWidth(0.2)
  doc.setFont('helvetica', 'bold')
  const baseline = y + height / 2 + 1.2
  columns.forEach((column, index) => {
    doc.rect(column.x, y, column.w, height)
    if (index === 2) textCell(doc, 'TOTAL', column.x, baseline + 0.2, column.w, 'right', 8)
    if (column.total) pesoCell(doc, totalOf(rows, column.total), column.x, baseline, column.w, 6.6)
  })
  doc.setFont('helvetica', 'normal')
}

// Prepared by / Checked by / Reviewed by / Approved by.
function drawSignatories(doc, y, details) {
  const width = doc.internal.pageSize.getWidth() - MARGIN * 2
  const slot = width / 4
  const people = [
    ['Prepared by:', details?.administrativeOfficer ?? '', 'Administrative Officer I'],
    ['Checked by:', details?.branchManager ?? '', 'Branch Manager'],
    ['Reviewed by:', ...REVIEWED_BY],
    ['Approved by:', ...APPROVED_BY],
  ]
  people.forEach(([label, name, title], index) => {
    const x = MARGIN + slot * index
    const center = x + slot / 2 + 4
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.text(label, x + 6, y)
    doc.setLineWidth(0.2)
    doc.line(center - 25, y + 10.5, center + 25, y + 10.5)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    if (name) doc.text(name, center, y + 9.8, { align: 'center' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.text(title, center, y + 14, { align: 'center' })
  })
}

// One branch, starting on a new page (except the first).
function drawBranch(doc, section, { first, logo }) {
  if (!first) doc.addPage()
  const pageHeight = doc.internal.pageSize.getHeight()
  const details = getBranchPayrollDetails(section.branchName)
  const columns = layoutColumns(doc)
  const rows = section.rows.map(roundPayrollRow)
  const footer = 22
  const totalHeight = 6.2

  let y = drawTableHeading(doc, columns, drawHeader(doc, section, logo, details))
  // Row height: fit the workbook's 22 rows on the first page when the paper allows it.
  const room = pageHeight - MARGIN - footer - totalHeight - y
  const rowHeight = Math.floor(Math.max(4.6, Math.min(6, room / Math.max(MIN_ROWS, Math.min(rows.length, 30)))) * 100) / 100
  const slots = Math.max(MIN_ROWS, rows.length)

  for (let index = 0; index < slots; index += 1) {
    const isLast = index === slots - 1
    const needed = rowHeight + (isLast ? totalHeight + footer : 0)
    if (y + needed > pageHeight - MARGIN + 0.01) {
      doc.addPage()
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8)
      doc.text(`${details?.branchLabel ?? section.branchName} · ${section.payrollTitle} · ${section.coveredText} (continued)`, MARGIN, MARGIN + 3)
      doc.setFont('helvetica', 'normal')
      y = drawTableHeading(doc, columns, MARGIN + 6)
    }
    drawRow(doc, columns, rows[index], index, y, rowHeight)
    y += rowHeight
  }
  drawTotalRow(doc, columns, rows, y, totalHeight)
  drawSignatories(doc, y + totalHeight + 6, details)
}

// Summary page for the all-branches PDF, in the same green style.
function drawSummary(doc, sections, { title, subtitle, logo }) {
  const pageWidth = doc.internal.pageSize.getWidth()
  const center = pageWidth / 2
  let y = MARGIN
  if (logo) {
    doc.addImage(logo, 'PNG', center - 15, y, 30, 17.2)
    y += 19.5
  }
  doc.setTextColor(...BLACK)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.text(ADDRESS, center, y, { align: 'center' })
  doc.text(PHONE, center, y + 3.3, { align: 'center' })
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text(title, center, y + 8.5, { align: 'center' })
  doc.setFontSize(7.8)
  doc.text(subtitle, center, y + 12.5, { align: 'center' })
  y += 18

  const width = pageWidth - MARGIN * 2
  const layout = [
    ['BRANCH', 0.2, 'left'], ['PAYROLL', 0.1, 'left'], ['PERIOD', 0.26, 'left'], ['EMPLOYEES', 0.08, 'center'],
    ['MONTHLY SALARY CREDIT', 0.12, 'money'], ['TOTAL DEDUCTIONS', 0.12, 'money'], ['TOTAL NET PAY', 0.12, 'money'],
  ].reduce((list, [label, share, align]) => {
    const x = list.length ? list[list.length - 1].x + list[list.length - 1].w : MARGIN
    return [...list, { label, x, w: width * share, align }]
  }, [])

  doc.setLineWidth(0.2)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(255, 255, 255)
  layout.forEach((column) => {
    doc.setFillColor(...GREEN)
    doc.rect(column.x, y, column.w, 8, 'FD')
    headingText(doc, column.label, column.x, y, column.w, 8)
  })
  doc.setTextColor(...BLACK)
  y += 8

  const grand = { employees: 0, salary: 0, deductions: 0, net: 0 }
  sections.forEach((section) => {
    const rows = section.rows.map(roundPayrollRow)
    const values = {
      employees: rows.length,
      salary: totalOf(rows, 'salaryCredit'),
      deductions: totalOf(rows, 'totalDeductions'),
      net: totalOf(rows, 'weeklyNet'),
    }
    Object.keys(grand).forEach((key) => { grand[key] += values[key] })
    const cells = [section.branchName, section.frequencyLabel, section.periodText, String(values.employees), values.salary, values.deductions, values.net]
    layout.forEach((column, index) => {
      doc.rect(column.x, y, column.w, 7)
      doc.setFont('helvetica', index === 0 ? 'bold' : 'normal')
      if (column.align === 'money') pesoCell(doc, cells[index], column.x, y + 4.8, column.w, 8.5)
      else textCell(doc, cells[index], column.x + 0.6, y + 4.8, column.w - 1.2, column.align, 8.5)
    })
    y += 7
  })

  doc.setFillColor(...GREEN_LIGHT)
  doc.rect(MARGIN, y, width, 8, 'F')
  doc.setFont('helvetica', 'bold')
  const totals = ['TOTAL', '', '', String(grand.employees), grand.salary, grand.deductions, grand.net]
  layout.forEach((column, index) => {
    doc.rect(column.x, y, column.w, 8)
    if (column.align === 'money') pesoCell(doc, totals[index], column.x, y + 5.3, column.w, 9)
    else textCell(doc, totals[index], column.x + 0.6, y + 5.3, column.w - 1.2, column.align, 9)
  })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.text('Amounts are in whole pesos. Each branch follows on its own page.', MARGIN, y + 14)
}

function pageNumbers(doc) {
  const pages = doc.getNumberOfPages()
  if (pages < 2) return
  const width = doc.internal.pageSize.getWidth()
  const height = doc.internal.pageSize.getHeight()
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(110, 110, 110)
    doc.text(`Page ${page} of ${pages}`, width - MARGIN, height - 3, { align: 'right' })
    doc.setTextColor(...BLACK)
  }
}

/**
 * sections: [{ branchName, payrollTitle, frequencyLabel, periodText, coveredText, rows }]
 * summary: { title, subtitle } adds a first page with every branch's totals.
 */
async function buildPayrollPdf({ sections, paper = 'short', fileName, summary }) {
  const [{ jsPDF }, logo] = await Promise.all([import('jspdf'), loadLogo()])
  const format = PAPER_SIZES.find((size) => size.value === paper)?.format ?? 'letter'
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format })
  if (summary) drawSummary(doc, sections, { ...summary, logo })
  sections.forEach((section, index) => drawBranch(doc, section, { first: !summary && index === 0, logo }))
  pageNumbers(doc)
  doc.setProperties({ title: fileName.replace(/\.pdf$/, ''), creator: 'TAFI Admin' })
  return doc
}

export async function downloadPayrollPdf(options) {
  const doc = await buildPayrollPdf(options)
  doc.save(options.fileName)
  return options.fileName
}

// The same PDF as downloadPayrollPdf, as a blob: URL to show on screen before downloading.
// Call URL.revokeObjectURL(url) when the preview closes.
export async function previewPayrollPdf(options) {
  const doc = await buildPayrollPdf(options)
  return URL.createObjectURL(doc.output('blob'))
}

const slug = (text) => String(text || 'branch').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'branch'

const longDate = (dateKey) => {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}

// Section fields for one branch and period (the covered line reads like the workbook's).
export function payrollSection({ branchName, period, rows }) {
  const isSemiMonthly = period.frequency === 'semi_monthly'
  return {
    branchName,
    rows,
    payrollTitle: isSemiMonthly ? 'SEMI-MONTHLY PAYROLL' : 'WEEKLY PAYROLL',
    frequencyLabel: isSemiMonthly ? 'Semi-monthly' : 'Weekly',
    periodText: `${period.label} · ${longDate(period.startDate).replace(/, \d{4}$/, '')} – ${longDate(period.endDate)}`,
    coveredText: `${period.label} - Covered from ${longDate(period.startDate)} - ${longDate(period.endDate)}`,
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
