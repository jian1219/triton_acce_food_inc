import QRCode from 'qrcode'

// PDF of QR sign-in cards (Super Admin > QR sign-in > Download PDF): Letter paper, 3 x 3 cards per
// page with cut lines, the same content as the printed sheet in Login_QR_Codes.jsx.

const PAGE = { width: 215.9, height: 279.4 } // Letter, mm
const MARGIN = 10
const GAP = 4
const COLS = 3
const ROWS = 3

// The last step on a card, on paper and in the PDF. The Accountant app signs out after 12 hours.
export const nextTimeText = (role) => (role === 'accountant'
  ? 'Next time, open the app from its home screen icon. It signs out after 12 hours: tap “Scan QR code” and scan this card again.'
  : 'Next time, open the app from its home screen icon.')

// jsPDF's built-in fonts only know Latin-1 punctuation.
const plain = (text = '') => String(text).replace(/[\u202f\u00a0]/g, " ").replace(/→/g, ">").replace(/[“”]/g, '"').replace(/[‘’]/g, "'")

export async function downloadLoginQrPdf(cards, { appLabel, expiryText }) {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })
  const cardWidth = (PAGE.width - MARGIN * 2 - GAP * (COLS - 1)) / COLS
  const cardHeight = (PAGE.height - MARGIN * 2 - GAP * (ROWS - 1)) / ROWS

  for (let index = 0; index < cards.length; index += 1) {
    const card = cards[index]
    const slot = index % (COLS * ROWS)
    if (index > 0 && slot === 0) doc.addPage()
    const x = MARGIN + (slot % COLS) * (cardWidth + GAP)
    const y = MARGIN + Math.floor(slot / COLS) * (cardHeight + GAP)
    const cx = x + cardWidth / 2
    const inner = cardWidth - 8

    // Card outline (dashed: cut line)
    doc.setLineDashPattern([1.5, 1.2], 0)
    doc.setDrawColor(160, 170, 184)
    doc.setLineWidth(0.3)
    doc.roundedRect(x, y, cardWidth, cardHeight, 3, 3)
    doc.setLineDashPattern([], 0)

    let ty = y + 7
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(5.8)
    doc.setTextColor(100, 116, 139)
    doc.text(plain(`TRITON ACCE FOOD INC. · ${appLabel(card).toUpperCase()}`), cx, ty, { align: 'center', maxWidth: inner })

    ty += 5.5
    doc.setFontSize(10)
    doc.setTextColor(15, 23, 42)
    const nameLines = doc.splitTextToSize(plain(card.name), inner).slice(0, 2)
    doc.text(nameLines, cx, ty, { align: 'center' })
    ty += nameLines.length * 4

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(100, 116, 139)
    const sub = [card.employeeCode, card.branch].filter(Boolean).join(' · ')
    if (sub) doc.text(doc.splitTextToSize(plain(sub), inner).slice(0, 1), cx, ty, { align: 'center' })

    // Laid out from the bottom up: email, validity pill, steps; the QR takes the space left.
    const bottom = y + cardHeight

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.8)
    doc.setTextColor(15, 23, 42)
    const emailLines = doc.splitTextToSize(plain(`Email: ${card.email || '-'}`), inner).slice(0, 2)
    const emailY = bottom - 3.2 - (emailLines.length - 1) * 2.8
    doc.text(emailLines, cx, emailY, { align: 'center' })
    doc.setFont('helvetica', 'normal')

    const pill = plain(`Scan as many times as needed until ${expiryText(card)} · keep it private`)
    doc.setFontSize(5.6)
    const pillLines = doc.splitTextToSize(pill, inner - 4)
    const pillHeight = pillLines.length * 2.4 + 2.4
    const pillY = emailY - 3.6 - pillHeight
    doc.setFillColor(241, 245, 249)
    doc.roundedRect(x + 3, pillY, cardWidth - 6, pillHeight, 1.5, 1.5, 'F')
    doc.setTextColor(71, 85, 105)
    doc.text(pillLines, cx, pillY + 3.4, { align: 'center' })

    doc.setFontSize(6)
    const steps = [
      '1. Point the phone camera at this code and tap the link: you are signed in.',
      '2. Install the app. Android (Chrome): 3-dot menu > "Install app" or "Add to Home screen".',
      '   iPhone: Share > "Add to Home Screen".',
      `3. ${nextTimeText(card.role)}`,
    ].map((step) => doc.splitTextToSize(plain(step), inner))
    const stepsHeight = steps.reduce((sum, lines) => sum + lines.length * 2.5 + 0.5, 0)
    let sy = pillY - 1.5 - stepsHeight + 2
    for (const lines of steps) {
      doc.text(lines, x + 4, sy)
      sy += lines.length * 2.5 + 0.5
    }

    // QR (PNG, sharp at print size) in the space between the header and the steps
    const qrTop = y + 21
    const qrSize = Math.min(36, pillY - 1.5 - stepsHeight - 2 - qrTop)
    const png = await QRCode.toDataURL(card.url, { errorCorrectionLevel: 'M', margin: 1, width: 600 })
    doc.addImage(png, 'PNG', cx - qrSize / 2, qrTop, qrSize, qrSize, undefined, 'FAST')
  }

  const now = new Date()
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  doc.save(`QR_sign-in_codes_${stamp}_${cards.length}.pdf`)
}
