// Printable Head Office Inventory Transfer Form (HOITF) as a PDF, laid out like HOITF.xlsx:
// company header, BRANCH / DATE / NO., the item table with its total, and signatures.
// A4, portrait. jsPDF loads only on download.

const MARGIN = 12
const ROW_HEIGHT = 6.4
const HEADER_HEIGHT = 8
const MIN_ROWS = 20

const COLUMNS = [
	{ label: 'No.', width: 10, align: 'center' },
	{ label: 'Item Code', width: 24, align: 'left' },
	{ label: 'Description', width: 64, align: 'left' },
	{ label: 'Unit', width: 18, align: 'left' },
	{ label: 'Qty Release', width: 22, align: 'right' },
	{ label: 'Unit Cost', width: 24, align: 'right' },
	{ label: 'Amount', width: 24, align: 'right' }
]

const pesoFormatter = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const quantityFormatter = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 })
const dateFormatter = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: '2-digit', day: '2-digit', year: 'numeric' })

const toNumber = (value) => (value === null || value === undefined || value === '' ? null : Number(value))
const fileSafe = (value) => String(value).replace(/[<>:"/\\|?*]+/g, '-').replace(/[. ]+$/g, '').trim()

/**
 * @param {{stock_no: string, item_description: string, unit_of_measure: string, quantity: number, unit_price: number|null}[]} items
 * @param {string} branchName
 * @param {string} hoitfNumber
 * @param {string|Date} [date] defaults to today
 * @returns {Promise<string>} the file name
 */
export async function downloadTafiHoitfPdf(items, branchName, hoitfNumber, date) {
	const normalizedBranch = branchName?.trim()
	const normalizedNumber = hoitfNumber?.trim()
	if (!normalizedBranch) throw new Error('The branch name is unavailable for the HOITF.')
	if (!normalizedNumber) throw new Error('The HOITF No. is unavailable.')
	if (!items?.length) throw new Error('There are no items on this HOITF yet.')

	const formDate = date ? new Date(date) : new Date()
	const dateText = Number.isNaN(formDate.getTime()) ? dateFormatter.format(new Date()) : dateFormatter.format(formDate)

	const rows = items.map((item, index) => {
		const quantity = toNumber(item.quantity) ?? 0
		const unitCost = toNumber(item.unit_price)
		const amount = unitCost === null ? null : Math.round(unitCost * quantity * 100) / 100
		return {
			values: [
				String(index + 1),
				item.stock_no ?? '',
				item.item_description ?? '',
				item.unit_of_measure ?? '',
				quantityFormatter.format(quantity),
				unitCost === null ? '' : pesoFormatter.format(unitCost),
				amount === null ? '' : pesoFormatter.format(amount)
			],
			amount
		}
	})
	const totalCents = rows.reduce((sum, row) => sum + (row.amount === null ? 0 : Math.round(row.amount * 100)), 0)

	const { jsPDF } = await import('jspdf')
	const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
	const pageWidth = doc.internal.pageSize.getWidth()
	const pageHeight = doc.internal.pageSize.getHeight()
	const tableWidth = pageWidth - MARGIN * 2
	const totalUnits = COLUMNS.reduce((sum, column) => sum + column.width, 0)
	const widths = COLUMNS.map((column) => (column.width / totalUnits) * tableWidth)
	const center = pageWidth / 2
	const signatureSpace = 34

	doc.setTextColor(0, 0, 0)
	doc.setDrawColor(0, 0, 0)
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
		y += 8
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(12)
		doc.text('HEAD OFFICE INVENTORY TRANSFER FORM', center, y, { align: 'center' })
		y += 9

		doc.setFontSize(9.5)
		const field = (label, value, x, align = 'left') => {
			doc.setFont('helvetica', 'bold')
			const labelWidth = doc.getTextWidth(`${label} `)
			if (align === 'right') {
				doc.setFont('helvetica', 'normal')
				const valueWidth = doc.getTextWidth(value)
				doc.text(value, x, y, { align: 'right' })
				doc.setFont('helvetica', 'bold')
				doc.text(label, x - valueWidth - 1.5, y, { align: 'right' })
				return
			}
			doc.text(label, x, y)
			doc.setFont('helvetica', 'normal')
			doc.text(value, x + labelWidth, y)
		}
		field('BRANCH:', normalizedBranch, MARGIN)
		field('DATE:', dateText, center - 15)
		field('NO.:', normalizedNumber, MARGIN + tableWidth, 'right')
		return y + 4
	}

	const drawTableHeader = (y) => {
		doc.setFillColor(237, 242, 247)
		doc.rect(MARGIN, y, tableWidth, HEADER_HEIGHT, 'F')
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(8.5)
		let x = MARGIN
		COLUMNS.forEach((column, index) => {
			doc.rect(x, y, widths[index], HEADER_HEIGHT)
			const textX = column.align === 'center' ? x + widths[index] / 2 : column.align === 'right' ? x + widths[index] - 1.5 : x + 1.5
			doc.text(column.label, textX, y + HEADER_HEIGHT / 2 + 1.2, { align: column.align })
			x += widths[index]
		})
		return y + HEADER_HEIGHT
	}

	const drawRow = (y, values, { bold = false } = {}) => {
		doc.setFont('helvetica', bold ? 'bold' : 'normal')
		doc.setFontSize(8.5)
		let x = MARGIN
		values.forEach((value, index) => {
			const width = widths[index]
			doc.rect(x, y, width, ROW_HEIGHT)
			const column = COLUMNS[index]
			const text = doc.splitTextToSize(String(value ?? ''), width - 3)[0] ?? ''
			const textX = column.align === 'center' ? x + width / 2 : column.align === 'right' ? x + width - 1.5 : x + 1.5
			doc.text(text, textX, y + ROW_HEIGHT / 2 + 1.2, { align: column.align })
			x += width
		})
		return y + ROW_HEIGHT
	}

	const drawTotalRow = (y) => {
		const labelWidth = widths.slice(0, 6).reduce((sum, width) => sum + width, 0)
		doc.rect(MARGIN, y, labelWidth, ROW_HEIGHT)
		doc.rect(MARGIN + labelWidth, y, widths[6], ROW_HEIGHT)
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(9)
		doc.text('Total:', MARGIN + labelWidth - 1.5, y + ROW_HEIGHT / 2 + 1.2, { align: 'right' })
		doc.text(`PHP ${pesoFormatter.format(totalCents / 100)}`, MARGIN + tableWidth - 1.5, y + ROW_HEIGHT / 2 + 1.2, { align: 'right' })
		return y + ROW_HEIGHT
	}

	const drawSignatures = (y) => {
		const labels = ['Prepared by:', 'Released by:', 'Received by:']
		const columnWidth = tableWidth / labels.length
		doc.setFontSize(9)
		labels.forEach((label, index) => {
			const x = MARGIN + index * columnWidth
			doc.setFont('helvetica', 'bold')
			doc.text(label, x, y + 6)
			doc.setFont('helvetica', 'normal')
			doc.line(x, y + 20, x + columnWidth - 8, y + 20)
			doc.setFontSize(7.5)
			doc.text('Signature over printed name / date', x, y + 24)
			doc.setFontSize(9)
		})
	}

	let y = drawTableHeader(drawPageHeader())
	const lastRowBottom = pageHeight - MARGIN - 6
	const paddedRows = [
		...rows.map((row) => row.values),
		...Array.from({ length: Math.max(0, MIN_ROWS - rows.length) }, () => ['', '', '', '', '', '', ''])
	]
	paddedRows.forEach((values) => {
		if (y + ROW_HEIGHT > lastRowBottom) {
			doc.addPage()
			y = drawTableHeader(drawPageHeader())
		}
		y = drawRow(y, values)
	})
	if (y + ROW_HEIGHT + signatureSpace > pageHeight - MARGIN) {
		doc.addPage()
		y = drawTableHeader(drawPageHeader())
	}
	y = drawTotalRow(y)
	drawSignatures(y + 4)

	const pageCount = doc.getNumberOfPages()
	for (let page = 1; page <= pageCount; page += 1) {
		doc.setPage(page)
		doc.setFont('helvetica', 'normal')
		doc.setFontSize(7)
		doc.setTextColor(100, 100, 100)
		doc.text(`HOITF No. ${normalizedNumber} · Page ${page} of ${pageCount}`, pageWidth - MARGIN, pageHeight - 6, { align: 'right' })
		doc.setTextColor(0, 0, 0)
	}

	const fileName = `HOITF ${fileSafe(normalizedNumber)} - ${fileSafe(normalizedBranch)}.pdf`
	doc.save(fileName)
	return fileName
}
