import { FORM_APPROVER, branchFormLabel, branchShortName } from '../../lib/branchFormInfo'

// Printable Head Office Inventory Transfer Form (HOITF) as a PDF, in the same layout as the
// Branch Inventory Requisition PDF: company header, the branch's form label, BRANCH / NO. / DATE,
// one row per item (no blank rows) with a total, and the Released by / Received by signatories.
// Works for any branch. Letter, portrait. jsPDF loads only on download.

const MARGIN = 12
const ROW_HEIGHT = 5.6
const HEADER_HEIGHT = 10

const COLUMNS = [
	{ label: 'No.', width: 4.25, align: 'center' },
	{ label: 'Item Code', width: 9.63, align: 'left' },
	{ label: 'Description', width: 26, align: 'left' },
	{ label: 'Unit', width: 6.5, align: 'center' },
	{ label: 'Qty Release', width: 9, align: 'center' },
	{ label: 'Unit Cost', width: 10.5, align: 'right' },
	{ label: 'Amount', width: 12, align: 'right' }
]

const pesoFormatter = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const quantityFormatter = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 })
const dateFormatter = new Intl.DateTimeFormat('en-PH', {
	day: 'numeric',
	month: 'long',
	year: 'numeric',
	timeZone: 'Asia/Manila'
})

const toNumber = (value) => (value === null || value === undefined || value === '' ? null : Number(value))
const fileSafe = (value) => String(value).replace(/[<>:"/\\|?*]+/g, '-').replace(/[. ]+$/g, '').trim()

/**
 * @param {{stock_no: string, item_description: string, unit_of_measure: string, quantity: number, unit_price: number|null}[]} items
 * @param {string} branchName
 * @param {string} hoitfNumber
 * @param {string|Date} [date] defaults to today
 * @param {string} [receivedBy] the Branch Admin's name for the signatory (see lib/branchFormInfo)
 * @returns {Promise<string>} the file name
 */
export async function downloadTafiHoitfPdf(items, branchName, hoitfNumber, date, receivedBy = '') {
	const normalizedBranch = branchName?.trim()
	const normalizedNumber = hoitfNumber?.trim()
	if (!normalizedBranch) throw new Error('The branch name is unavailable for the HOITF.')
	if (!normalizedNumber) throw new Error('The HOITF No. is unavailable.')
	if (!items?.length) throw new Error('There are no items on this HOITF yet.')

	const parsedDate = date ? new Date(date) : new Date()
	const formDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate
	const dateText = dateFormatter.format(formDate)
	const branchLabel = branchFormLabel(normalizedBranch)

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
	const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })
	const pageWidth = doc.internal.pageSize.getWidth()
	const pageHeight = doc.internal.pageSize.getHeight()
	const tableWidth = pageWidth - MARGIN * 2
	const totalUnits = COLUMNS.reduce((sum, column) => sum + column.width, 0)
	const widths = COLUMNS.map((column) => (column.width / totalUnits) * tableWidth)
	const center = pageWidth / 2
	const bottom = pageHeight - MARGIN
	const signatureHeight = 28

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
		y += 4.5
		doc.text(branchLabel, center, y, { align: 'center' })
		y += 7
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(12)
		doc.text('HEAD OFFICE INVENTORY TRANSFER FORM', center, y, { align: 'center' })
		y += 7

		doc.setFontSize(9)
		const right = MARGIN + tableWidth * 0.62
		doc.setFont('helvetica', 'bold')
		doc.text('BRANCH:', MARGIN, y)
		doc.text('NO.:', right, y)
		doc.setFont('helvetica', 'normal')
		doc.text(normalizedBranch, MARGIN + 17, y)
		doc.text(normalizedNumber, right + 12, y)
		y += 5
		doc.setFont('helvetica', 'bold')
		doc.text('DATE:', right, y)
		doc.setFont('helvetica', 'normal')
		doc.text(dateText, right + 12, y)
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
			const text = doc.splitTextToSize(String(value ?? ''), width - 2)[0] ?? ''
			const align = COLUMNS[index].align
			const textX = align === 'center' ? x + width / 2 : align === 'right' ? x + width - 1 : x + 1
			doc.text(text, textX, y + ROW_HEIGHT / 2 + 1.1, { align })
			x += width
		})
		return y + ROW_HEIGHT
	}

	let y = drawTableHeader(drawPageHeader())
	rows.forEach((row) => {
		if (y + ROW_HEIGHT > bottom) {
			doc.addPage()
			y = drawTableHeader(drawPageHeader())
		}
		y = drawRow(y, row.values)
	})

	// Total row: the label across the first columns, the sum under Amount.
	if (y + ROW_HEIGHT > bottom) {
		doc.addPage()
		y = drawTableHeader(drawPageHeader())
	}
	const labelWidth = widths.slice(0, -1).reduce((sum, width) => sum + width, 0)
	doc.rect(MARGIN, y, labelWidth, ROW_HEIGHT)
	doc.rect(MARGIN + labelWidth, y, widths[widths.length - 1], ROW_HEIGHT)
	doc.setFont('helvetica', 'bold')
	doc.setFontSize(8)
	doc.text('TOTAL', MARGIN + labelWidth - 1, y + ROW_HEIGHT / 2 + 1.1, { align: 'right' })
	doc.text(pesoFormatter.format(totalCents / 100), MARGIN + tableWidth - 1, y + ROW_HEIGHT / 2 + 1.1, { align: 'right' })
	y += ROW_HEIGHT

	if (y + signatureHeight > bottom) {
		doc.addPage()
		y = drawPageHeader()
	}

	// Signatories, placed like the requisition form's.
	y += 9
	const half = tableWidth / 2
	const lineWidth = half - 16
	doc.setFontSize(9)
	doc.setFont('helvetica', 'normal')
	doc.text('Released by:', MARGIN, y)
	doc.text('Received by:', MARGIN + half, y)
	y += 10
	const leftCenter = MARGIN + 4 + lineWidth / 2
	const rightCenter = MARGIN + half + 4 + lineWidth / 2
	doc.setFont('helvetica', 'bold')
	doc.text(FORM_APPROVER.name, leftCenter, y, { align: 'center' })
	doc.text(receivedBy?.trim() ?? '', rightCenter, y, { align: 'center' })
	doc.line(MARGIN + 4, y + 1.2, MARGIN + 4 + lineWidth, y + 1.2)
	doc.line(MARGIN + half + 4, y + 1.2, MARGIN + half + 4 + lineWidth, y + 1.2)
	y += 5
	doc.setFont('helvetica', 'normal')
	doc.text(FORM_APPROVER.title, leftCenter, y, { align: 'center' })
	doc.text('Branch Admin', rightCenter, y, { align: 'center' })

	const fileDate = formDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
	const fileName = `HOITF-${fileSafe(branchShortName(normalizedBranch))}-${fileSafe(normalizedNumber)}-${fileDate}.pdf`
	doc.save(fileName)
	return fileName
}
