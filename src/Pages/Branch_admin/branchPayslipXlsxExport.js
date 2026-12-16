import payslipTemplateUrl from './xlsl_format_Branch/PaySlip.xlsx?url'

const excelMimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const roundPeso = (amount) => (
  Math.sign(amount) * Math.floor(Math.abs(amount) + 0.5)
)

const cellAmount = (amount) => amount === 0 ? '-' : amount

const sanitizeFilePart = (value) => String(value ?? '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-zA-Z0-9-]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .toLowerCase()

const restoreTemplateDrawings = async (templateBuffer, workbookBuffer) => {
  const { unzipSync, zipSync } = await import('fflate')
  const templateFiles = unzipSync(new Uint8Array(templateBuffer))
  const workbookFiles = unzipSync(new Uint8Array(workbookBuffer))
  const preservedPaths = Object.keys(templateFiles).filter((path) => (
    path.startsWith('xl/drawings/')
    || path.startsWith('xl/media/')
    || path === 'xl/worksheets/_rels/sheet1.xml.rels'
  ))

  if (!preservedPaths.includes('xl/drawings/drawing1.xml')
    || !preservedPaths.includes('xl/worksheets/_rels/sheet1.xml.rels')) {
    throw new Error('The payslip template drawing files are missing.')
  }
  preservedPaths.forEach((path) => {
    workbookFiles[path] = templateFiles[path]
  })
  return zipSync(workbookFiles)
}

const downloadWorkbook = (fileName, workbookData) => {
  const downloadUrl = URL.createObjectURL(new Blob([workbookData], { type: excelMimeType }))
  const link = document.createElement('a')
  link.href = downloadUrl
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(downloadUrl)
}

// Everything a payslip shows, in whole pesos (shared by the Excel and PDF payslips).
export function payslipFigures(payslip) {
  const employee = payslip.employee
  const employeeName = typeof employee.name === 'string' && employee.name.trim()
    ? employee.name.trim()
    : 'Employee'
  const [year, monthNumber] = payslip.monthKey.split('-').map(Number)
  const monthStart = new Date(year, monthNumber - 1, 1)
  const daysInMonth = new Date(year, monthNumber, 0).getDate()
  const monthLabel = monthStart.toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
  const monthName = monthStart.toLocaleDateString('en-PH', { month: 'long' })
  const periodLabel = `${monthName} 1 - ${daysInMonth}, ${year}`
  const earnings = {
    basicSalary: roundPeso(payslip.basicSalary),
    overtimePay: roundPeso(payslip.overtimePay),
    holidayPay: roundPeso(payslip.holidayPay),
    sickLeavePay: 0,
    vacationLeavePay: 0,
    allowance: 0,
    meals: 0,
    transportation: 0
  }
  const deductions = {
    lateAndUndertime: roundPeso(payslip.lateAndUndertime),
    sss: roundPeso(payslip.sss),
    philhealth: roundPeso(payslip.philhealth),
    pagibig: roundPeso(payslip.pagibig),
    pagibigLoan: roundPeso(payslip.hdmfLoan),
    sssLoan: roundPeso(payslip.sssLoan),
    cashAdvance: roundPeso(payslip.cashAdvance),
    others: roundPeso(payslip.otherDeductions)
  }
  const totalEarnings = Object.values(earnings).reduce((total, amount) => total + amount, 0)
  const totalDeductions = Object.values(deductions).reduce((total, amount) => total + amount, 0)
  return {
    employee,
    employeeName,
    monthLabel,
    periodLabel,
    earnings,
    deductions,
    totalEarnings,
    totalDeductions,
    netPay: totalEarnings - totalDeductions,
    fileStem: `PaySlip-${sanitizeFilePart(employee.id) || 'employee'}-${sanitizeFilePart(employeeName)}-${payslip.monthKey}`
  }
}

export async function downloadBranchPayslipWorkbook(payslip, branchName) {
  const response = await fetch(payslipTemplateUrl)
  if (!response.ok) {
    throw new Error(`Could not load the payslip template (HTTP ${response.status}).`)
  }
  const templateBuffer = await response.arrayBuffer()
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(templateBuffer)
  const worksheet = workbook.worksheets[0]
  if (!worksheet) throw new Error('The payslip template does not contain a worksheet.')

  const {
    employee, employeeName, monthLabel, periodLabel, earnings, deductions,
    totalEarnings, totalDeductions, netPay, fileStem
  } = payslipFigures(payslip)

  worksheet.getCell('B5').value = employeeName.toLocaleUpperCase('en-PH')
  worksheet.getCell('D5').value = employee.position || '—'
  worksheet.getCell('B6').value = employee.address || 'Address not provided'
  worksheet.getCell('B7').value = employee.phone ? `Phone: ${employee.phone}` : 'Phone: Not provided'
  worksheet.getCell('B8').value = employee.email ? `Email: ${employee.email}` : 'Email: Not provided'
  worksheet.getCell('F5').value = monthLabel
  worksheet.getCell('G5').value = 'Monthly'
  worksheet.getCell('H5').value = periodLabel
  worksheet.getCell('F6').value = 'EMPLOYEE ID'
  worksheet.getCell('G6').value = 'EMPLOYMENT STATUS'
  worksheet.getCell('H6').value = 'PAYMENT METHOD'
  worksheet.getCell('F7').value = employee.id
  worksheet.getCell('G7').value = employee.employmentClassification || '—'
  worksheet.getCell('H7').value = 'Not specified'

  worksheet.getCell('C10').value = cellAmount(totalEarnings)
  worksheet.getCell('G10').value = cellAmount(netPay)
  worksheet.getCell('C11').value = cellAmount(payslip.paidDays)
  worksheet.getCell('F11').value = 'Absences'
  worksheet.getCell('G11').value = cellAmount(payslip.absenceDays)
  worksheet.getCell('C12').value = new Date()
  worksheet.getCell('G12').value = cellAmount(payslip.leaveDays)
  worksheet.getCell('B27').value = 'DEDUCTIONS'

  const earningRows = [
    ['G17', earnings.basicSalary],
    ['G18', earnings.overtimePay],
    ['G19', earnings.holidayPay],
    ['G20', earnings.sickLeavePay],
    ['G21', earnings.vacationLeavePay],
    ['G22', earnings.allowance],
    ['G23', earnings.meals],
    ['G24', earnings.transportation],
    ['G25', totalEarnings]
  ]
  const deductionRows = [
    ['G30', deductions.lateAndUndertime],
    ['G31', deductions.sss],
    ['G32', deductions.philhealth],
    ['G33', deductions.pagibig],
    ['G34', deductions.pagibigLoan],
    ['G35', deductions.sssLoan],
    ['G36', deductions.cashAdvance],
    ['G37', deductions.others],
    ['G38', totalDeductions],
    ['G40', netPay]
  ]
  earningRows.concat(deductionRows).forEach(([cell, amount]) => {
    worksheet.getCell(cell).value = cellAmount(amount)
  })

  workbook.creator = 'TAFI System'
  workbook.title = `${employeeName} payslip - ${monthLabel}`
  workbook.subject = `Monthly payslip for ${employeeName} at ${branchName}`
  const fileName = `${fileStem}.xlsx`
  const workbookBuffer = await workbook.xlsx.writeBuffer()
  const completeWorkbook = await restoreTemplateDrawings(templateBuffer, workbookBuffer)
  downloadWorkbook(fileName, completeWorkbook)
  return fileName
}
