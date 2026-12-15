// Excel export of a branch stock in / stock out report.
import { monthLabel } from './branchFinance'

const PESO = '"₱"#,##0.00;[Red]-"₱"#,##0.00'
const QTY = '#,##0.###'
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17363A' } }
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9F3EE' } }
const peso = (cents) => Math.round(cents ?? 0) / 100

function addSheet(workbook, name, title, columns, rows, totalRow) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 4 }] })
  sheet.mergeCells(1, 1, 1, columns.length)
  sheet.getCell(1, 1).value = title
  sheet.getCell(1, 1).font = { bold: true, size: 14, color: { argb: 'FF17363A' } }
  sheet.mergeCells(2, 1, 2, columns.length)
  sheet.getCell(2, 1).value = `Generated ${new Date().toLocaleString('en-PH')}`
  sheet.getCell(2, 1).font = { italic: true, color: { argb: 'FF5B6B66' } }
  sheet.addRow([])
  const header = sheet.addRow(columns.map((column) => column.label))
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = HEADER_FILL
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  })
  header.height = 28
  rows.forEach((row) => sheet.addRow(row))
  if (totalRow) {
    const total = sheet.addRow(totalRow)
    total.eachCell((cell) => { cell.font = { bold: true }; cell.fill = TOTAL_FILL })
  }
  columns.forEach((column, index) => {
    const sheetColumn = sheet.getColumn(index + 1)
    sheetColumn.width = column.width ?? 16
    if (column.format === 'peso') sheetColumn.numFmt = PESO
    if (column.format === 'qty') sheetColumn.numFmt = QTY
  })
}

export async function downloadStockMovements({ title, fileName, days, weeks, months, items, lines, showBranch }) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Triton Ace Food Inc.'
  const sum = (list, key) => peso(list.reduce((total, item) => total + item[key], 0))

  addSheet(workbook, 'Daily', title,
    [{ label: 'Date', width: 14 }, { label: 'Stock in', format: 'peso' }, { label: 'Consumption', format: 'peso' }, { label: 'Items used', width: 12 }],
    days.map((day) => [day.date, peso(day.inCents), peso(day.outCents), day.items]),
    ['Total', sum(days, 'inCents'), sum(days, 'outCents'), ''])

  addSheet(workbook, 'Weekly', title,
    [{ label: 'Week', width: 12 }, { label: 'Dates', width: 14 }, { label: 'Stock in', format: 'peso' }, { label: 'Consumption', format: 'peso' }, { label: 'Days logged', width: 12 }, { label: 'Avg / day', format: 'peso' }],
    weeks.map((week) => [week.label, week.range, peso(week.inCents), peso(week.outCents), week.daysUsed, peso(week.daysUsed ? week.outCents / week.daysUsed : 0)]),
    ['Total', '', sum(weeks, 'inCents'), sum(weeks, 'outCents'), '', ''])

  addSheet(workbook, 'Monthly', title,
    [{ label: 'Month', width: 18 }, { label: 'Stock in', format: 'peso' }, { label: 'Consumption', format: 'peso' }, { label: 'Days logged', width: 12 }, { label: 'Avg / day', format: 'peso' }],
    months.map((month) => [monthLabel(month.key), peso(month.inCents), peso(month.outCents), month.daysUsed, peso(month.daysUsed ? month.outCents / month.daysUsed : 0)]),
    ['Total', sum(months, 'inCents'), sum(months, 'outCents'), '', ''])

  addSheet(workbook, 'Per item', title,
    [{ label: 'Stock no.', width: 12 }, { label: 'Item', width: 32 }, { label: 'Unit', width: 10 }, { label: 'Category', width: 16 }, { label: 'In qty', format: 'qty' }, { label: 'In value', format: 'peso' }, { label: 'Used qty', format: 'qty' }, { label: 'Used value', format: 'peso' }, { label: 'Avg used / day', format: 'qty' }],
    items.map((item) => [item.stockNo ?? '', item.name, item.unit, item.category, item.inQty, peso(item.inCents), item.outQty, peso(item.outCents), item.avgDailyOut]),
    ['', 'Total', '', '', '', sum(items, 'inCents'), '', sum(items, 'outCents'), ''])

  const priceNote = (line) => (line.price_source === 'tafi' ? 'TAFI barcode price' : line.price_source === 'none' ? 'No price' : '')
  addSheet(workbook, 'Records', title,
    [{ label: 'Date', width: 12 }, ...(showBranch ? [{ label: 'Branch', width: 22 }] : []), { label: 'Type', width: 10 }, { label: 'Stock no.', width: 12 }, { label: 'Item', width: 32 }, { label: 'Unit', width: 10 }, { label: 'Qty', format: 'qty' }, { label: 'Unit price', format: 'peso' }, { label: 'Total', format: 'peso' }, { label: 'Reference', width: 18 }, { label: 'Price note', width: 18 }],
    lines.map((line) => [
      line.movement_date, ...(showBranch ? [line.branch_name] : []), line.movement === 'in' ? 'Stock in' : 'Stock out',
      line.stock_no ?? '', line.item_description, line.unit_of_measure, line.qty,
      line.unit_price === null || line.unit_price === undefined ? null : Number(line.unit_price), peso(line.cents), line.reference ?? '', priceNote(line)
    ]))

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${fileName.replace(/[^\w-]+/g, '-').replace(/-+/g, '-')}.xlsx`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
