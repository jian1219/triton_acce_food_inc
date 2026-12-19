// Printable Branch Inventory Requisition PDF, laid out like the requisition workbook
// (xlsl_format/Branch_Inventory_Requisition-*.xlsx): company header, branch and date,
// the nine item columns and the Requested by / Approved by signatories. Letter, portrait.
// jsPDF loads only on download.

const MARGIN = 12
const MIN_ROWS = 35 // the workbook has 35 item rows
const ROW_HEIGHT = 5.6
const HEADER_HEIGHT = 10
const GRID = [0, 0, 0]

// Column widths follow the workbook's column widths, scaled to the paper.
const COLUMNS = [
	{ label: 'No.', width: 4.25, align: 'center' },
	{ label: 'Item Code', width: 9.63, align: 'left' },
	{ label: 'Description', width: 24.63, align: 'left' },
	{ label: 'Unit', width: 6, align: 'center' },
	{ label: 'Quantity Requested', width: 14.22, align: 'center' },
	{ label: 'Buffer', width: 7.56, align: 'center' },
	{ label: 'Total', width: 7.56, align: 'center' },
	{ label: 'Current Stock', width: 13.33, align: 'center' },
	{ label: 'Remarks', width: 10.13, align: 'left' }
]

const BRANCHES = {
	bancasi: { label: 'Tuna Republic - Bancasi Branch', fileLabel: 'Bancasi', requestedBy: 'CHERELYN A. OMAQUE' },
	gingoog: { label: 'Tuna Republic - Gingoog Branch', fileLabel: 'Gingoog', requestedBy: 'JISELLE P. PALARCA' }
}

const dateFormatter = new Intl.DateTimeFormat('en-PH', {
	day: 'numeric',
	month: 'long',
	year: 'numeric',
	timeZone: 'Asia/Manila'
})

const getBranch = (branchName) => {
	const name = branchName.trim().toLocaleLowerCase()
	if (name.includes('gingoog')) return BRANCHES.gingoog
	if (name.includes('bancasi') || name.includes('bansasi')) return BRANCHES.bancasi
	throw new Error(`No stock requisition form is configured for "${branchName}".`)
}

const cellText = (value) => (value === null || value === undefined ? '' : String(value))

export async function downloadTafiAdminStockRequestPdf(requestItems, branchName, createdAt) {
	const normalizedBranchName = branchName?.trim()
	if (!normalizedBranchName) {
		throw new Error('The requesting branch name is unavailable for the requisition form.')
	}
	if (!requestItems.length) {
		throw new Error('There are no stock request items to export.')
	}
	const requestDateValue = new Date(createdAt)
	if (Number.isNaN(requestDateValue.getTime())) {
		throw new Error('The stock request date is invalid.')
	}
	const requestDate = dateFormatter.format(requestDateValue)
	const branch = getBranch(normalizedBranchName)

	const { jsPDF } = await import('jspdf')
	const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })
	const pageWidth = doc.internal.pageSize.getWidth()
	const pageHeight = doc.internal.pageSize.getHeight()
	const tableWidth = pageWidth - MARGIN * 2
	const totalUnits = COLUMNS.reduce((sum, column) => sum + column.width, 0)
	const widths = COLUMNS.map((column) => (column.width / totalUnits) * tableWidth)
	const center = pageWidth / 2

	doc.setTextColor(0, 0, 0)
	doc.setDrawColor(...GRID)
	doc.setLineWidth(0.2)

	const drawPageHeader = () => {
		let y = MARGIN + 4
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(15)
		doc.text('TRITON ACCE FOOD INC', center, y, { align: 'center' })
		y += 5
		doc.setFont('helvetica', 'normal')
		doc.setFontSize(9)
		doc.text('P-7 Brgy. Bancasi, Butuan City, Philippines', center, y, { align: 'center' })
		y += 4.5
		doc.text(branch.label, center, y, { align: 'center' })
		y += 7
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(12)
		doc.text('BRANCH INVENTORY REQUISITION', center, y, { align: 'center' })
		y += 7

		doc.setFontSize(9)
		const right = MARGIN + tableWidth * 0.62
		doc.setFont('helvetica', 'bold')
		doc.text('BRANCH:', MARGIN, y)
		doc.text('NO.:', right, y)
		doc.setFont('helvetica', 'normal')
		doc.text(normalizedBranchName, MARGIN + 17, y)
		y += 5
		doc.setFont('helvetica', 'bold')
		doc.text('DELIVERY DATE:', MARGIN, y)
		doc.text('DATE:', right, y)
		doc.setFont('helvetica', 'normal')
		doc.text(requestDate, right + 12, y)
		return y + 4
	}

	const drawTableHeader = (y) => {
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(8)
		let x = MARGIN
		COLUMNS.forEach((column, index) => {
			doc.rect(x, y, widths[index], HEADER_HEIGHT)
			const lines = doc.splitTextToSize(column.label, widths[index] - 2)
			const startY = y + HEADER_HEIGHT / 2 - ((lines.length - 1) * 3.2) / 2 + 1.1
			doc.text(lines, x + widths[index] / 2, startY, { align: 'center', lineHeightFactor: 1.15 })
			x += widths[index]
		})
		return y + HEADER_HEIGHT
	}

	const drawRow = (y, values) => {
		doc.setFont('helvetica', 'normal')
		doc.setFontSize(8)
		let x = MARGIN
		values.forEach((value, index) => {
			const width = widths[index]
			doc.rect(x, y, width, ROW_HEIGHT)
			const text = doc.splitTextToSize(cellText(value), width - 2)[0] ?? ''
			const align = COLUMNS[index].align
			const textX = align === 'center' ? x + width / 2 : x + 1
			doc.text(text, textX, y + ROW_HEIGHT / 2 + 1.1, { align })
			x += width
		})
		return y + ROW_HEIGHT
	}

	const signatureHeight = 28
	const rows = requestItems.map((item, index) => [
		index + 1,
		item.stockNo ?? '',
		item.description ?? '',
		item.unit ?? '',
		item.quantityRequested,
		item.quantityBuffer ?? 0,
		item.quantityTotal ?? Number(item.quantityRequested) + Number(item.quantityBuffer ?? 0),
		item.currentStock ?? '',
		item.remarks ?? ''
	])
	const bottom = pageHeight - MARGIN
	let y = drawTableHeader(drawPageHeader())
	rows.forEach((row) => {
		if (y + ROW_HEIGHT > bottom) {
			doc.addPage()
			y = drawTableHeader(drawPageHeader())
		}
		y = drawRow(y, row)
	})
	if (y + signatureHeight > bottom) {
		doc.addPage()
		y = drawTableHeader(drawPageHeader())
	}
	// Blank rows like the workbook's, as many as fit above the signatories.
	const blank = Array(COLUMNS.length).fill('')
	for (let count = rows.length; count < MIN_ROWS && y + ROW_HEIGHT + signatureHeight <= bottom; count += 1) {
		y = drawRow(y, blank)
	}

	// Signatories, as on the workbook footer.
	y += 9
	const half = tableWidth / 2
	const lineWidth = half - 16
	doc.setFontSize(9)
	doc.setFont('helvetica', 'normal')
	doc.text('Requested by:', MARGIN, y)
	doc.text('Approved by:', MARGIN + half, y)
	y += 10
	const leftCenter = MARGIN + 4 + lineWidth / 2
	const rightCenter = MARGIN + half + 4 + lineWidth / 2
	doc.setFont('helvetica', 'bold')
	doc.text(branch.requestedBy, leftCenter, y, { align: 'center' })
	doc.text('Relyn C. Bihag', rightCenter, y, { align: 'center' })
	doc.line(MARGIN + 4, y + 1.2, MARGIN + 4 + lineWidth, y + 1.2)
	doc.line(MARGIN + half + 4, y + 1.2, MARGIN + half + 4 + lineWidth, y + 1.2)
	y += 5
	doc.setFont('helvetica', 'normal')
	doc.text('Branch Admin', leftCenter, y, { align: 'center' })
	doc.text('Administrative Officer II', rightCenter, y, { align: 'center' })

	const fileDate = requestDateValue.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
	const fileName = `Branch_Inventory_Requisition-${branch.fileLabel}-${fileDate}.pdf`
	doc.save(fileName)
	return fileName
}
