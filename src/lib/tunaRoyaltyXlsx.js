// Excel exports for tuna consumption and royalty fee billing.
import { monthLabel } from './branchFinance'
import { rateLabel, shortDay, weekDates } from './tunaRoyalty'

const PESO = '"₱"#,##0.00;[Red]-"₱"#,##0.00'
const KG = '#,##0.00'
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17363A' } }
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9F3EE' } }
const BLOCK_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F8F5' } }
const THIN = { style: 'thin', color: { argb: 'FFC9D6D1' } }
const BOX = { top: THIN, left: THIN, bottom: THIN, right: THIN }

const peso = (cents) => Math.round(cents ?? 0) / 100
const statusText = (value) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : 'Pending')
const sheetName = (name) => name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)

function styleHeader(row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = HEADER_FILL
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  })
  row.height = 30
}

function styleTotal(row) {
  row.eachCell((cell) => { cell.font = { bold: true }; cell.fill = TOTAL_FILL })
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

async function saveWorkbook(workbook, fileName) {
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

async function newWorkbook() {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Triton Ace Food Inc.'
  return workbook
}

/** branches: [{ branch_name, matrix }] from consumptionMatrix; productTotals from the page. */
export async function downloadTunaConsumption({ monthKey, branches, productTotals, totalKg, totalCents }) {
  const workbook = await newWorkbook()
  const title = `Tuna Stocks Consumption · ${monthLabel(monthKey)}`

  const summary = workbook.addWorksheet('All branches', { views: [{ state: 'frozen', ySplit: 4, xSplit: 1 }] })
  const columns = ['Product', ...branches.map((branch) => `${branch.branch_name} (kg)`), 'Total kg', 'Value']
  addTitle(summary, title, columns.length)
  styleHeader(summary.addRow(columns))
  productTotals.forEach((product) => {
    summary.addRow([product.name, ...branches.map((branch) => product.byBranch[branch.branch_id] ?? 0), product.kg, peso(product.cents)])
  })
  styleTotal(summary.addRow(['Total', ...branches.map((branch) => branch.matrix.totalKg), totalKg, peso(totalCents)]))
  summary.getColumn(1).width = 18
  for (let index = 2; index <= columns.length; index += 1) {
    summary.getColumn(index).width = 18
    summary.getColumn(index).numFmt = index === columns.length ? PESO : KG
  }

  branches.forEach((branch) => {
    const { weeks, items } = branch.matrix
    const dailyRows = branch.rows ?? []
    const kgOn = (productId, date) => dailyRows
      .filter((row) => row.product_id === productId && String(row.consumption_date).slice(0, 10) === date)
      .reduce((sum, row) => sum + (Number(row.quantity_kg) || 0), 0)
    const sheet = workbook.addWorksheet(sheetName(branch.branch_name), { views: [{ state: 'frozen', ySplit: 4, xSplit: 2 }] })
    const layout = []
    weeks.forEach((week) => {
      weekDates(week).forEach((date) => layout.push({ type: 'day', date, week }))
      layout.push({ type: 'week', week })
    })
    const header = ['Product', 'Price / kg', ...layout.map((col) => (col.type === 'day' ? shortDay(col.date) : `${col.week.label} total`)), 'Month kg', 'Amount']
    addTitle(sheet, `${branch.branch_name} · ${title}`, header.length)
    styleHeader(sheet.addRow(header))
    const cellsFor = (productId) => layout.map((col) => {
      if (col.type === 'day') return kgOn(productId, col.date) || null
      return weekDates(col.week).reduce((sum, date) => sum + kgOn(productId, date), 0) || null
    })
    items.forEach((item) => sheet.addRow([item.name, item.pricePerKg, ...cellsFor(item.productId), item.totalKg, peso(item.totalCents)]))
    const totalCells = layout.map((_, index) => items.reduce((sum, item) => sum + (cellsFor(item.productId)[index] ?? 0), 0))
    styleTotal(sheet.addRow(['Total', null, ...totalCells, branch.matrix.totalKg, peso(branch.matrix.totalCents)]))
    sheet.getColumn(1).width = 16
    sheet.getColumn(2).width = 12
    sheet.getColumn(2).numFmt = PESO
    layout.forEach((col, index) => {
      const column = sheet.getColumn(index + 3)
      column.width = col.type === 'day' ? 9 : 13
      column.numFmt = KG
      if (col.type === 'week') {
        column.eachCell((cell, rowNumber) => { if (rowNumber > 4) cell.font = { bold: true }; if (rowNumber > 4) cell.fill = TOTAL_FILL })
      }
    })
    sheet.getColumn(header.length - 1).width = 12
    sheet.getColumn(header.length - 1).numFmt = KG
    sheet.getColumn(header.length).width = 14
    sheet.getColumn(header.length).numFmt = PESO
  })

  await saveWorkbook(workbook, `tuna-consumption-${monthKey}`)
}

function writeBillingBlock(sheet, row) {
  const b = row.breakdown
  const start = sheet.rowCount + 2
  const put = (offset, label, value, options = {}) => {
    const r = sheet.getRow(start + offset)
    r.getCell(2).value = label
    r.getCell(3).value = value
    if (typeof value === 'number' && !options.plain) r.getCell(3).numFmt = PESO
    r.getCell(2).border = BOX
    r.getCell(3).border = BOX
    if (options.bold) { r.getCell(2).font = { bold: true }; r.getCell(3).font = { bold: true } }
    if (options.fill) { r.getCell(2).fill = BLOCK_FILL; r.getCell(3).fill = BLOCK_FILL }
    if (options.extra) options.extra.forEach((text, index) => { r.getCell(4 + index).value = text; r.getCell(4 + index).border = BOX })
  }

  sheet.mergeCells(start, 2, start, 7)
  const titleCell = sheet.getCell(start, 2)
  titleCell.value = `${monthLabel(row.monthKey)} · ${row.branch_name} Royalty Fee`
  titleCell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  titleCell.fill = HEADER_FILL

  put(1, 'Subtotal', peso(b.subtotal))
  put(2, 'Royalty rate', rateLabel(row.royalty_rate), { plain: true })
  put(3, 'Royalty fee', peso(b.royaltyFee), { bold: true, fill: true })
  const head = sheet.getRow(start + 4)
  ;['Portion', 'Amount', 'Check no.', 'Ref no.', 'Status', 'Remarks'].forEach((text, index) => {
    const cell = head.getCell(2 + index)
    cell.value = text
    cell.font = { bold: true }
    cell.fill = BLOCK_FILL
    cell.border = BOX
  })
  put(5, '20% Check', peso(b.check20), { extra: [row.check_no ?? '', row.check_ref_no ?? '', statusText(row.check_status), row.check_remarks ?? ''] })
  put(6, '80% Cash', peso(b.cash80), { extra: [row.cash_check_no ?? '', row.cash_ref_no ?? '', statusText(row.cash_status), row.cash_remarks ?? ''] })
  put(8, 'VAT computation (20% check)', null, { bold: true })
  put(9, 'Royalty fee (20%)', peso(b.check20))
  put(10, 'Less VAT (12/112)', peso(b.vat))
  put(11, 'Net of VAT', peso(b.netOfVat))
  put(12, 'Less 20% EWT (BIR remittance)', peso(b.ewt))
  put(13, 'Amount due', peso(b.amountDue))
  put(14, 'Add VAT', peso(b.vat))
  put(15, 'Total amount due (check issuance)', peso(b.totalAmountDue), { bold: true, fill: true })
  put(16, 'Add 80% cash', peso(b.cash80))
  put(17, 'GRAND TOTAL', peso(b.grandTotal), { bold: true, fill: true })
  if (row.notes) put(18, 'Notes', row.notes, { plain: true })
}

/** rows: billed rows with monthKey, branch_name, royalty_rate, payment fields and breakdown. */
export async function downloadRoyaltyFeeBilling({ year, rows }) {
  const workbook = await newWorkbook()
  const title = `Monthly Royalty Fee Billing · ${year}`
  const sorted = [...rows].sort((a, b) => a.monthKey.localeCompare(b.monthKey) || a.branch_name.localeCompare(b.branch_name))

  const summary = workbook.addWorksheet('Summary', { views: [{ state: 'frozen', ySplit: 4, xSplit: 2 }] })
  const columns = ['Month', 'Branch', 'Subtotal', 'Rate', 'Royalty fee', '20% check', '80% cash', 'VAT', 'Net of VAT', '20% EWT', 'Amount due', 'Total amount due', 'Grand total', 'Check no.', 'Check ref no.', 'Check status', 'Check remarks', 'Cash check no.', 'Cash ref no.', 'Cash status', 'Cash remarks', 'Notes']
  addTitle(summary, title, columns.length)
  styleHeader(summary.addRow(columns))
  const moneyKeys = ['subtotal', 'royaltyFee', 'check20', 'cash80', 'vat', 'netOfVat', 'ewt', 'amountDue', 'totalAmountDue', 'grandTotal']
  sorted.forEach((row) => {
    const b = row.breakdown
    summary.addRow([
      monthLabel(row.monthKey), row.branch_name, peso(b.subtotal), rateLabel(row.royalty_rate),
      ...moneyKeys.slice(1).map((key) => peso(b[key])),
      row.check_no ?? '', row.check_ref_no ?? '', statusText(row.check_status), row.check_remarks ?? '',
      row.cash_check_no ?? '', row.cash_ref_no ?? '', statusText(row.cash_status), row.cash_remarks ?? '', row.notes ?? ''
    ])
  })
  const total = (key) => peso(sorted.reduce((sum, row) => sum + row.breakdown[key], 0))
  styleTotal(summary.addRow(['Total', '', total('subtotal'), '', ...moneyKeys.slice(1).map(total)]))
  summary.getColumn(1).width = 16
  summary.getColumn(2).width = 24
  for (let index = 3; index <= 13; index += 1) {
    summary.getColumn(index).width = index === 4 ? 8 : 16
    if (index !== 4) summary.getColumn(index).numFmt = PESO
  }
  for (let index = 14; index <= columns.length; index += 1) summary.getColumn(index).width = 16

  const byBranch = new Map()
  sorted.forEach((row) => byBranch.set(row.branch_name, [...(byBranch.get(row.branch_name) ?? []), row]))
  byBranch.forEach((branchRows, branchName) => {
    const sheet = workbook.addWorksheet(sheetName(`RF ${branchName}`))
    sheet.getColumn(1).width = 3
    sheet.getColumn(2).width = 34
    sheet.getColumn(3).width = 18
    ;[4, 5, 6, 7].forEach((index) => { sheet.getColumn(index).width = 16 })
    sheet.getCell(1, 2).value = `${branchName} · ${title}`
    sheet.getCell(1, 2).font = { bold: true, size: 14, color: { argb: 'FF17363A' } }
    branchRows.forEach((row) => writeBillingBlock(sheet, row))
  })

  await saveWorkbook(workbook, `royalty-fee-billing-${year}`)
}
