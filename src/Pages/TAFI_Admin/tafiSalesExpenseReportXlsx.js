import { EXPENSE_CATEGORIES, percentChange } from '../../lib/branchFinance'

const PESO = '"₱"#,##0.00;[Red]-"₱"#,##0.00'
const PERCENT = '+0.0%;[Red]-0.0%;0.0%'
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17363A' } }
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9F3EE' } }

const peso = (cents) => Math.round(cents) / 100
const ratio = (current, previous) => {
  const change = percentChange(current, previous)
  return change === null ? null : change / 100
}

function styleHeader(row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = HEADER_FILL
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  })
  row.height = 30
}

function addTitle(sheet, title, subtitle, columnCount) {
  sheet.mergeCells(1, 1, 1, columnCount)
  sheet.getCell(1, 1).value = title
  sheet.getCell(1, 1).font = { bold: true, size: 14, color: { argb: 'FF17363A' } }
  sheet.mergeCells(2, 1, 2, columnCount)
  sheet.getCell(2, 1).value = subtitle
  sheet.getCell(2, 1).font = { italic: true, color: { argb: 'FF5B6B66' } }
  sheet.addRow([])
}

function downloadFile(fileName, buffer) {
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export async function downloadSalesExpenseReport({ currentLabel, previousLabel, branchRows, total, accounts, insights }) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Triton Ace Food Inc.'
  workbook.created = new Date()
  const subtitle = `${currentLabel} vs ${previousLabel} · generated ${new Date().toLocaleString('en-PH')}`

  // Summary + branches
  const summary = workbook.addWorksheet('Branch comparison', { views: [{ state: 'frozen', ySplit: 4 }] })
  addTitle(summary, 'Sales & Expense Report — All branches', subtitle, 10)
  styleHeader(summary.addRow([
    'Branch',
    `Net sales ${previousLabel}`, `Net sales ${currentLabel}`, 'Sales change',
    `Expenses ${previousLabel}`, `Expenses ${currentLabel}`, 'Expense change',
    `Net ${previousLabel}`, `Net ${currentLabel}`, 'Expense ratio'
  ]))
  const branchLine = (name, current, previous) => [
    name,
    peso(previous.netSales), peso(current.netSales), ratio(current.netSales, previous.netSales),
    peso(previous.expense), peso(current.expense), ratio(current.expense, previous.expense),
    peso(previous.net), peso(current.net),
    current.expenseRatio === null ? null : current.expenseRatio / 100
  ]
  branchRows.forEach((row) => summary.addRow(branchLine(row.name, row.current, row.previous)))
  const totalRow = summary.addRow(branchLine('All branches', total.current, total.previous))
  totalRow.eachCell((cell) => { cell.font = { bold: true }; cell.fill = TOTAL_FILL })
  summary.columns.forEach((column, index) => {
    column.width = index === 0 ? 28 : 18
    if ([1, 2, 4, 5, 7, 8].includes(index)) column.numFmt = PESO
    if ([3, 6].includes(index)) column.numFmt = PERCENT
    if (index === 9) column.numFmt = '0.0%'
  })

  if (insights.length) {
    summary.addRow([])
    summary.addRow(['Highlights']).font = { bold: true }
    insights.forEach((insight) => summary.addRow([`• ${insight.text}`]))
  }

  // Categories
  const categories = workbook.addWorksheet('Expense categories')
  addTitle(categories, 'Expenses by category', subtitle, 2 + branchRows.length * 2 + 3)
  styleHeader(categories.addRow([
    'Category',
    ...branchRows.flatMap((r) => [`${r.name} ${previousLabel}`, `${r.name} ${currentLabel}`]),
    `All ${previousLabel}`, `All ${currentLabel}`, 'Change'
  ]))
  EXPENSE_CATEGORIES.forEach((c) => {
    categories.addRow([
      c.label,
      ...branchRows.flatMap((r) => [peso(r.previous.byCategory[c.key]), peso(r.current.byCategory[c.key])]),
      peso(total.previous.byCategory[c.key]), peso(total.current.byCategory[c.key]),
      ratio(total.current.byCategory[c.key], total.previous.byCategory[c.key])
    ])
  })
  categories.columns.forEach((column, index) => {
    column.width = index === 0 ? 26 : 20
    if (index > 0) column.numFmt = PESO
  })
  categories.getColumn(categories.columnCount).numFmt = PERCENT

  // Accounts
  const accountSheet = workbook.addWorksheet('Expense accounts', { views: [{ state: 'frozen', ySplit: 4 }] })
  addTitle(accountSheet, 'Expense accounts — All branches', subtitle, 6)
  styleHeader(accountSheet.addRow(['Account title', 'Category', previousLabel, currentLabel, 'Difference', 'Change']))
  accounts.forEach((a) => {
    accountSheet.addRow([
      a.title,
      EXPENSE_CATEGORIES.find((c) => c.key === a.category)?.label ?? '',
      peso(a.previous), peso(a.current), peso(a.change), ratio(a.current, a.previous)
    ])
  })
  accountSheet.columns.forEach((column, index) => {
    column.width = [34, 22, 18, 18, 18, 12][index]
    if (index >= 2 && index <= 4) column.numFmt = PESO
    if (index === 5) column.numFmt = PERCENT
  })

  const buffer = await workbook.xlsx.writeBuffer()
  const safe = currentLabel.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')
  downloadFile(`TAFI-Sales-Expense-Report-${safe}.xlsx`, buffer)
}
