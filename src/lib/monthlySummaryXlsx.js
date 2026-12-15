const PESO = '"₱"#,##0.00;[Red]-"₱"#,##0.00'
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17363A' } }
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9F3EE' } }
const GROUP_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F8F5' } }

const peso = (cents) => Math.round(cents ?? 0) / 100

function styleHeader(row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = HEADER_FILL
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  })
  row.height = 30
}

function addTitle(sheet, title, columnCount) {
  sheet.mergeCells(1, 1, 1, columnCount)
  sheet.getCell(1, 1).value = title
  sheet.getCell(1, 1).font = { bold: true, size: 14, color: { argb: 'FF17363A' } }
  sheet.mergeCells(2, 1, 2, columnCount)
  sheet.getCell(2, 1).value = `Generated ${new Date().toLocaleString('en-PH')}`
  sheet.getCell(2, 1).font = { italic: true, color: { argb: 'FF5B6B66' } }
  sheet.addRow([])
}

/**
 * rows/total: { label, values: { [columnKey]: centavos | count } }
 * pivot (optional): { sheetName, months: [{key,label}], groups: [{ label, accounts: [{ label, months: {key: cents}, total }] }] }
 */
export async function downloadMonthlySummary({ title, fileName, columns, rows, total, pivot }) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Triton Ace Food Inc.'

  const sheet = workbook.addWorksheet('Monthly summary', { views: [{ state: 'frozen', ySplit: 4, xSplit: 1 }] })
  addTitle(sheet, title, columns.length + 1)
  styleHeader(sheet.addRow(['Month', ...columns.map((c) => c.label)]))
  const toCells = (values) => columns.map((c) => (c.isCount ? values[c.key] ?? 0 : peso(values[c.key])))
  rows.forEach((row) => sheet.addRow([row.label, ...toCells(row.values)]))
  const totalRow = sheet.addRow([total.label, ...toCells(total.values)])
  totalRow.eachCell((cell) => { cell.font = { bold: true }; cell.fill = TOTAL_FILL })
  sheet.getColumn(1).width = 20
  columns.forEach((c, index) => {
    const column = sheet.getColumn(index + 2)
    column.width = c.isCount ? 12 : 17
    if (!c.isCount) column.numFmt = PESO
  })

  if (pivot && pivot.months.length) {
    const pivotSheet = workbook.addWorksheet(pivot.sheetName, { views: [{ state: 'frozen', ySplit: 4, xSplit: 1 }] })
    addTitle(pivotSheet, title, pivot.months.length + 2)
    styleHeader(pivotSheet.addRow(['Account title', ...pivot.months.map((m) => m.label), 'Total']))
    pivot.groups.forEach((group) => {
      const groupRow = pivotSheet.addRow([group.label])
      groupRow.eachCell((cell) => { cell.font = { bold: true, color: { argb: 'FF1F5A4D' } }; cell.fill = GROUP_FILL })
      group.accounts.forEach((account) => {
        pivotSheet.addRow([account.label, ...pivot.months.map((m) => peso(account.months[m.key] ?? 0)), peso(account.total)])
      })
    })
    pivotSheet.getColumn(1).width = 34
    for (let index = 2; index <= pivot.months.length + 2; index += 1) {
      pivotSheet.getColumn(index).width = 16
      pivotSheet.getColumn(index).numFmt = PESO
    }
  }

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
