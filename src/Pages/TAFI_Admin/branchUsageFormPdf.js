// Printable Branch Usage Log: a paper form the branch ticks by hand while there is no
// scanner for stock going out. One row per item, followed by a row of boxes; the crew
// ticks one box for every unit taken out of the branch inventory. A4, portrait.
// jsPDF loads only on download.

const MARGIN = 12
const BOX = 5.2
const BOX_GAP = 1.3
const ROW_PADDING = 1.6
const CATEGORY_ROW_HEIGHT = 6
const HEADER_ROW_HEIGHT = 7
const NO_WIDTH = 9
const ITEM_WIDTH = 64
const TOTAL_WIDTH = 15

const dateFormatter = new Intl.DateTimeFormat('en-PH', {
	day: 'numeric',
	month: 'long',
	year: 'numeric',
	timeZone: 'Asia/Manila'
})

const fileSafe = (value) => String(value).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')

/**
 * @param {object} options
 * @param {string} options.branchName
 * @param {{stockNo: string, description: string, unit: string, category: string}[]} options.items
 * @param {number} options.boxesPerItem
 * @param {string} [options.date] YYYY-MM-DD, or empty to leave a blank line
 */
export async function downloadBranchUsageFormPdf({ branchName, items, boxesPerItem, date }) {
	if (!items.length) throw new Error('Choose at least one item for the usage log.')
	const boxes = Math.max(1, Math.min(200, Math.round(Number(boxesPerItem) || 0)))

	const { jsPDF } = await import('jspdf')
	const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
	const pageWidth = doc.internal.pageSize.getWidth()
	const pageHeight = doc.internal.pageSize.getHeight()
	const tableWidth = pageWidth - MARGIN * 2
	const boxAreaWidth = tableWidth - NO_WIDTH - ITEM_WIDTH - TOTAL_WIDTH
	const boxesPerLine = Math.max(1, Math.floor((boxAreaWidth - BOX_GAP) / (BOX + BOX_GAP)))
	const boxLines = Math.ceil(boxes / boxesPerLine)
	const rowHeight = Math.max(11, boxLines * (BOX + BOX_GAP) + BOX_GAP + ROW_PADDING)
	const footerSpace = 26
	const center = pageWidth / 2
	const dateText = date ? dateFormatter.format(new Date(`${date}T12:00:00+08:00`)) : ''

	doc.setTextColor(15, 23, 42)
	doc.setLineWidth(0.2)

	const drawPageHeader = () => {
		let y = MARGIN + 3
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(13)
		doc.text('TRITON ACCE FOOD INC', center, y, { align: 'center' })
		y += 5
		doc.setFont('helvetica', 'normal')
		doc.setFontSize(9)
		doc.text(branchName, center, y, { align: 'center' })
		y += 7
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(14)
		doc.text('BRANCH USAGE LOG', center, y, { align: 'center' })
		y += 8

		doc.setFontSize(9)
		doc.setFont('helvetica', 'bold')
		doc.text('Date:', MARGIN, y)
		doc.setFont('helvetica', 'normal')
		if (dateText) doc.text(dateText, MARGIN + 11, y)
		else doc.line(MARGIN + 11, y + 0.8, MARGIN + 62, y + 0.8)
		const rightX = MARGIN + tableWidth * 0.5
		doc.setFont('helvetica', 'bold')
		doc.text('Prepared by:', rightX, y)
		doc.setFont('helvetica', 'normal')
		doc.line(rightX + 22, y + 0.8, MARGIN + tableWidth, y + 0.8)
		y += 5.5
		doc.setFontSize(8)
		doc.setTextColor(71, 85, 105)
		doc.text(
			'Put a check (/) in ONE box each time ONE unit of the item is taken out of the branch inventory. Write the total at the end of the day.',
			MARGIN,
			y,
			{ maxWidth: tableWidth }
		)
		doc.setTextColor(15, 23, 42)
		return y + 4
	}

	const drawTableHeader = (y) => {
		doc.setFillColor(226, 240, 237)
		doc.rect(MARGIN, y, tableWidth, HEADER_ROW_HEIGHT, 'FD')
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(8)
		const midY = y + HEADER_ROW_HEIGHT / 2 + 1.1
		let x = MARGIN
		doc.text('No.', x + NO_WIDTH / 2, midY, { align: 'center' })
		x += NO_WIDTH
		doc.line(x, y, x, y + HEADER_ROW_HEIGHT)
		doc.text('Item name', x + 1.5, midY)
		x += ITEM_WIDTH
		doc.line(x, y, x, y + HEADER_ROW_HEIGHT)
		doc.text(`Check one box per unit taken out (${boxes} boxes)`, x + boxAreaWidth / 2, midY, { align: 'center' })
		x += boxAreaWidth
		doc.line(x, y, x, y + HEADER_ROW_HEIGHT)
		doc.text('Total', x + TOTAL_WIDTH / 2, midY, { align: 'center' })
		return y + HEADER_ROW_HEIGHT
	}

	const drawCategoryRow = (y, category) => {
		doc.setFillColor(241, 245, 249)
		doc.rect(MARGIN, y, tableWidth, CATEGORY_ROW_HEIGHT, 'FD')
		doc.setFont('helvetica', 'bold')
		doc.setFontSize(8)
		doc.text(String(category || 'Other').toUpperCase(), MARGIN + 1.5, y + CATEGORY_ROW_HEIGHT / 2 + 1.1)
		return y + CATEGORY_ROW_HEIGHT
	}

	const drawItemRow = (y, item, number) => {
		doc.rect(MARGIN, y, tableWidth, rowHeight)
		let x = MARGIN
		doc.setFont('helvetica', 'normal')
		doc.setFontSize(8)
		doc.text(String(number), x + NO_WIDTH / 2, y + 4.6, { align: 'center' })
		x += NO_WIDTH
		doc.line(x, y, x, y + rowHeight)

		doc.setFont('helvetica', 'bold')
		doc.setFontSize(8.5)
		const nameLines = doc.splitTextToSize(item.description || item.stockNo, ITEM_WIDTH - 3).slice(0, 2)
		doc.text(nameLines, x + 1.5, y + 4.4, { lineHeightFactor: 1.1 })
		doc.setFont('helvetica', 'normal')
		doc.setFontSize(7)
		doc.setTextColor(100, 116, 139)
		const meta = [item.stockNo, item.unit ? `per ${item.unit}` : ''].filter(Boolean).join(' · ')
		doc.text(meta, x + 1.5, y + 4.4 + nameLines.length * 3.6)
		doc.setTextColor(15, 23, 42)
		x += ITEM_WIDTH
		doc.line(x, y, x, y + rowHeight)

		doc.setLineWidth(0.25)
		const top = y + (rowHeight - (boxLines * (BOX + BOX_GAP) - BOX_GAP)) / 2
		for (let index = 0; index < boxes; index += 1) {
			const line = Math.floor(index / boxesPerLine)
			const column = index % boxesPerLine
			doc.rect(x + BOX_GAP + column * (BOX + BOX_GAP), top + line * (BOX + BOX_GAP), BOX, BOX)
		}
		doc.setLineWidth(0.2)
		x += boxAreaWidth
		doc.line(x, y, x, y + rowHeight)
		return y + rowHeight
	}

	const drawFooter = (pageNumber, pageCount) => {
		const y = pageHeight - MARGIN - 12
		doc.setFont('helvetica', 'normal')
		doc.setFontSize(8.5)
		const columnWidth = tableWidth / 2
		;['Checked by (Branch Admin)', 'Received by (TAFI)'].forEach((label, index) => {
			const x = MARGIN + index * columnWidth
			doc.line(x, y, x + columnWidth - 12, y)
			doc.text(label, x, y + 4)
		})
		doc.setFontSize(7)
		doc.setTextColor(100, 116, 139)
		doc.text(`Page ${pageNumber} of ${pageCount}`, pageWidth - MARGIN, pageHeight - MARGIN + 2, { align: 'right' })
		doc.setTextColor(15, 23, 42)
	}

	const grouped = new Map()
	items.forEach((item) => {
		const key = item.category || 'Other'
		if (!grouped.has(key)) grouped.set(key, [])
		grouped.get(key).push(item)
	})

	let y = drawTableHeader(drawPageHeader())
	const bottom = pageHeight - MARGIN - footerSpace
	let number = 0
	const newPage = () => {
		doc.addPage()
		y = drawTableHeader(drawPageHeader())
	}

	grouped.forEach((categoryItems, category) => {
		if (y + CATEGORY_ROW_HEIGHT + rowHeight > bottom) newPage()
		y = drawCategoryRow(y, category)
		categoryItems.forEach((item) => {
			if (y + rowHeight > bottom) {
				newPage()
				y = drawCategoryRow(y, `${category} (continued)`)
			}
			number += 1
			y = drawItemRow(y, item, number)
		})
	})

	const pageCount = doc.getNumberOfPages()
	for (let page = 1; page <= pageCount; page += 1) {
		doc.setPage(page)
		drawFooter(page, pageCount)
	}

	doc.save(`Branch-Usage-Log-${fileSafe(branchName)}${date ? `-${date}` : ''}.pdf`)
}
