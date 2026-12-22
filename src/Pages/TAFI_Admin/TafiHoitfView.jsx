import { Download, FileText, Printer } from 'lucide-react'
import FormModal from '../../components/FormModal'

const pesoFormatter = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const quantityFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })
const dateFormatter = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: '2-digit', day: '2-digit', year: 'numeric' })

const toNumber = (value) => (value === null || value === undefined || value === '' ? null : Number(value))

// On-screen copy of the Head Office Inventory Transfer Form (HOITF), laid out like the
// HOITF.xlsx workbook: header, branch / date / No., the item table and the total.
export default function TafiHoitfView({ record, onClose, onDownload, onDownloadPdf, isDownloading = false }) {
	if (!record) return null

	const rows = record.items.map((item) => {
		const quantity = toNumber(item.quantity) ?? 0
		const unitCost = toNumber(item.unit_price)
		const amount = unitCost === null ? null : Math.round(unitCost * quantity * 100) / 100
		return { ...item, quantity, unitCost, amount }
	})
	const totalCents = rows.reduce((sum, row) => sum + (row.amount === null ? 0 : Math.round(row.amount * 100)), 0)
	const missingCost = rows.some((row) => row.unitCost === null)
	const assignedDate = record.assignedAt ? new Date(record.assignedAt) : null
	const dateText = assignedDate && !Number.isNaN(assignedDate.getTime()) ? dateFormatter.format(assignedDate) : '—'

	return (
		<FormModal
			title={`HOITF No. ${record.hoitfNumber}`}
			subtitle={`${record.branchName} · ${record.status === 'delivered' ? 'Delivered' : 'In progress'}`}
			icon={FileText}
			size="lg"
			onClose={onClose}
		>
			<div className="space-y-4">
				<div className="rounded-xl border border-slate-300 bg-white p-5 text-slate-900">
					<div className="text-center">
						<p className="text-lg font-bold tracking-wide">TRITON ACCE FOOD INC</p>
						<p className="text-xs text-slate-600">P-7 Brgy. Bancasi, Butuan City, Philippines</p>
						<p className="mt-3 text-base font-bold tracking-wide">HEAD OFFICE INVENTORY TRANSFER FORM</p>
					</div>

					<div className="mt-4 grid gap-1 text-sm sm:grid-cols-3">
						<p><span className="font-semibold">BRANCH:</span> {record.branchName}</p>
						<p className="sm:text-center"><span className="font-semibold">DATE:</span> {dateText}</p>
						<p className="sm:text-right"><span className="font-semibold">NO.:</span> {record.hoitfNumber}</p>
					</div>

					<div className="mt-3 overflow-x-auto">
						<table className="w-full border-collapse text-sm">
							<thead>
								<tr className="bg-slate-100 text-xs font-semibold">
									<th className="border border-slate-300 px-2 py-1.5 text-left">No.</th>
									<th className="border border-slate-300 px-2 py-1.5 text-left">Item Code</th>
									<th className="border border-slate-300 px-2 py-1.5 text-left">Description</th>
									<th className="border border-slate-300 px-2 py-1.5 text-left">Unit</th>
									<th className="border border-slate-300 px-2 py-1.5 text-right">Qty Release</th>
									<th className="border border-slate-300 px-2 py-1.5 text-right">Unit Cost</th>
									<th className="border border-slate-300 px-2 py-1.5 text-right">Amount</th>
								</tr>
							</thead>
							<tbody>
								{rows.length ? rows.map((row, index) => (
									<tr key={`${row.stock_no}-${index}`}>
										<td className="border border-slate-300 px-2 py-1">{index + 1}</td>
										<td className="border border-slate-300 px-2 py-1 whitespace-nowrap">{row.stock_no}</td>
										<td className="border border-slate-300 px-2 py-1">{row.item_description}</td>
										<td className="border border-slate-300 px-2 py-1">{row.unit_of_measure}</td>
										<td className="border border-slate-300 px-2 py-1 text-right">{quantityFormatter.format(row.quantity)}</td>
										<td className="border border-slate-300 px-2 py-1 text-right">{row.unitCost === null ? '—' : pesoFormatter.format(row.unitCost)}</td>
										<td className="border border-slate-300 px-2 py-1 text-right">{row.amount === null ? '—' : pesoFormatter.format(row.amount)}</td>
									</tr>
								)) : (
									<tr>
										<td colSpan={7} className="border border-slate-300 px-2 py-3 text-center text-slate-500">No items on this HOITF yet.</td>
									</tr>
								)}
							</tbody>
							<tfoot>
								<tr className="font-bold">
									<td colSpan={6} className="border border-slate-300 px-2 py-1.5 text-right">Total:</td>
									<td className="border border-slate-300 px-2 py-1.5 text-right">₱{pesoFormatter.format(totalCents / 100)}</td>
								</tr>
							</tfoot>
						</table>
					</div>
					<p className="mt-2 text-xs text-slate-500">
						{rows.length} item{rows.length === 1 ? '' : 's'}
						{missingCost ? ' · Items with “—” have no price yet; the Accountant sets batch prices.' : ''}
					</p>
				</div>

				{(onDownload || onDownloadPdf) && (
					<div className="flex flex-wrap justify-end gap-2">
						{onDownloadPdf && (
							<button
								type="button"
								className="accountant-inventory-add-toggle"
								disabled={!rows.length || isDownloading}
								onClick={onDownloadPdf}
							>
								<Printer size={15} aria-hidden="true" />
								Print PDF
							</button>
						)}
						{onDownload && <button
							type="button"
							className="accountant-inventory-add-toggle"
							disabled={!rows.length || isDownloading}
							onClick={onDownload}
						>
							<Download size={15} aria-hidden="true" />
							{isDownloading ? 'Preparing file...' : 'Download Excel file'}
						</button>}
					</div>
				)}
			</div>
		</FormModal>
	)
}
