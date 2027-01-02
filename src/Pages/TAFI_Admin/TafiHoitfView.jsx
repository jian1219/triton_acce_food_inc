import { useMemo, useState } from 'react'
import { FileText, Plus, Printer, Trash2 } from 'lucide-react'
import FormModal from '../../components/FormModal'

const pesoFormatter = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const quantityFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })
const dateFormatter = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: '2-digit', day: '2-digit', year: 'numeric' })

const toNumber = (value) => (value === null || value === undefined || value === '' ? null : Number(value))

// On-screen copy of the Home Office Inventory Transfer Form (HOITF), laid out like the
// HOITF.xlsx workbook: header, branch / date / No., the item table and the total.
// With onAddItem, a delivered HOITF can take items that went out with the delivery but were not
// on the form (TAFI stock goes down, the branch's inventory goes up); onRemoveItem undoes one.
export default function TafiHoitfView({
	record, onClose, onDownloadPdf, isDownloading = false,
	onAddItem, onRemoveItem, onStartAdd, barcodeOptions = [], isLoadingBarcodes = false, isSavingItem = false, removingItemId = ''
}) {
	const [isAddOpen, setIsAddOpen] = useState(false)
	const [search, setSearch] = useState('')
	const [barcode, setBarcode] = useState('')
	const [quantity, setQuantity] = useState('1')
	const [note, setNote] = useState('')
	const [formError, setFormError] = useState('')

	const stockNosOnForm = useMemo(
		() => new Set((record?.items ?? []).map((item) => item.stock_no)),
		[record]
	)
	const availableOptions = useMemo(() => {
		const term = search.trim().toLowerCase()
		return barcodeOptions.filter((option) => (
			Number(option.scan_count) > 0
			&& !stockNosOnForm.has(option.stock_no)
			&& (!term || [option.stock_no, option.item_description, option.barcode]
				.some((value) => String(value ?? '').toLowerCase().includes(term)))
		))
	}, [barcodeOptions, search, stockNosOnForm])
	const selectedOption = barcodeOptions.find((option) => option.barcode === barcode) ?? null

	if (!record) return null
	const canEdit = record.status === 'delivered' && Boolean(onAddItem)

	const resetForm = () => {
		setIsAddOpen(false)
		setSearch('')
		setBarcode('')
		setQuantity('1')
		setNote('')
		setFormError('')
	}

	const handleAdd = async (event) => {
		event.preventDefault()
		setFormError('')
		const count = Number(quantity)
		if (!selectedOption) {
			setFormError('Choose the delivered item.')
			return
		}
		if (!Number.isInteger(count) || count <= 0) {
			setFormError('Enter a whole number greater than zero.')
			return
		}
		if (count > Number(selectedOption.scan_count)) {
			setFormError(`Only ${quantityFormatter.format(selectedOption.scan_count)} left at TAFI for this barcode.`)
			return
		}
		const error = await onAddItem({ barcode: selectedOption.barcode, quantity: count, note: note.trim(), option: selectedOption })
		if (error) {
			setFormError(error)
			return
		}
		resetForm()
	}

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
			subtitle={`${record.branchName} · ${record.status === 'delivered' ? 'Delivered' : 'In progress'}${record.withoutRequest ? ' · Made by TAFI, no branch request' : ''}`}
			icon={FileText}
			size="lg"
			onClose={onClose}
		>
			<div className="space-y-4">
				<div className="rounded-xl border border-slate-300 bg-white p-5 text-slate-900">
					<div className="text-center">
						<p className="text-lg font-bold tracking-wide">TRITON ACCE FOOD INC</p>
						<p className="text-xs text-slate-600">P-7 Brgy. Bancasi, Butuan City, Philippines</p>
						<p className="mt-3 text-base font-bold tracking-wide">HOME OFFICE INVENTORY TRANSFER FORM</p>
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
									{canEdit && <th className="border border-slate-300 px-2 py-1.5" aria-label="Actions" />}
								</tr>
							</thead>
							<tbody>
								{rows.length ? rows.map((row, index) => (
									<tr key={`${row.stock_no}-${index}`}>
										<td className="border border-slate-300 px-2 py-1">{index + 1}</td>
										<td className="border border-slate-300 px-2 py-1 whitespace-nowrap">{row.stock_no}</td>
										<td className="border border-slate-300 px-2 py-1">
											{row.item_description}
											{row.added_after_delivery_at && !record.withoutRequest && (
												<span
													className="ml-2 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800"
													title={row.added_note || 'Added to this HOITF after delivery'}
												>
													Added after delivery
												</span>
											)}
										</td>
										<td className="border border-slate-300 px-2 py-1">{row.unit_of_measure}</td>
										<td className="border border-slate-300 px-2 py-1 text-right">{quantityFormatter.format(row.quantity)}</td>
										<td className="border border-slate-300 px-2 py-1 text-right">{row.unitCost === null ? '—' : pesoFormatter.format(row.unitCost)}</td>
										<td className="border border-slate-300 px-2 py-1 text-right">{row.amount === null ? '—' : pesoFormatter.format(row.amount)}</td>
										{canEdit && (
											<td className="border border-slate-300 px-1 py-1 text-center">
												{row.added_after_delivery_at && onRemoveItem && (
													<button
														type="button"
														className="text-red-600 hover:text-red-800 disabled:opacity-50"
														title="Remove this added line (stock goes back to TAFI)"
														aria-label={`Remove ${row.stock_no} from this HOITF`}
														disabled={isSavingItem || Boolean(removingItemId)}
														onClick={() => onRemoveItem(row)}
													>
														{removingItemId === row.item_id ? '…' : <Trash2 size={15} aria-hidden="true" />}
													</button>
												)}
											</td>
										)}
									</tr>
								)) : (
									<tr>
										<td colSpan={canEdit ? 8 : 7} className="border border-slate-300 px-2 py-3 text-center text-slate-500">No items on this HOITF yet.</td>
									</tr>
								)}
							</tbody>
							<tfoot>
								<tr className="font-bold">
									<td colSpan={6} className="border border-slate-300 px-2 py-1.5 text-right">Total:</td>
									<td className="border border-slate-300 px-2 py-1.5 text-right">₱{pesoFormatter.format(totalCents / 100)}</td>
									{canEdit && <td className="border border-slate-300" />}
								</tr>
							</tfoot>
						</table>
					</div>
					<p className="mt-2 text-xs text-slate-500">
						{rows.length} item{rows.length === 1 ? '' : 's'}
						{missingCost ? ' · Items with “—” have no price yet; set the batch price under TAFI Stock Inventory, Batches (FIFO).' : ''}
					</p>
				</div>

				{record.withoutRequest && record.directNote && (
					<p className="text-sm text-slate-700"><span className="font-semibold">Note:</span> {record.directNote}</p>
				)}

				{canEdit && isAddOpen && (
					<form className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-slate-900" onSubmit={handleAdd}>
						<div>
							<p className="font-semibold">Add an item that was delivered but is not on this HOITF</p>
							<p className="text-xs text-slate-600">
								Saving takes the quantity out of TAFI stock (oldest batch first) and adds it to {record.branchName}&apos;s inventory as received.
							</p>
						</div>
						{formError && <p className="accountant-inventory-error" role="alert">{formError}</p>}
						<label className="block">
							<span className="mb-1 block text-xs font-semibold">Search item</span>
							<input
								type="search"
								className="w-full rounded border border-slate-300 px-2 py-1.5"
								placeholder="Stock no., description or barcode"
								value={search}
								onChange={(event) => setSearch(event.target.value)}
							/>
						</label>
						<label className="block">
							<span className="mb-1 block text-xs font-semibold">Delivered item (barcode)</span>
							<select
								className="w-full rounded border border-slate-300 px-2 py-1.5"
								value={barcode}
								onChange={(event) => setBarcode(event.target.value)}
								required
								disabled={isLoadingBarcodes}
							>
								<option value="">
									{isLoadingBarcodes ? 'Loading barcodes...' : availableOptions.length ? 'Choose an item' : 'No matching item with stock at TAFI'}
								</option>
								{availableOptions.map((option) => (
									<option key={option.barcode} value={option.barcode}>
										{option.stock_no} · {option.item_description} · {option.barcode} ({quantityFormatter.format(option.scan_count)} {option.unit_of_measure} left)
									</option>
								))}
							</select>
						</label>
						<div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
							<label className="block">
								<span className="mb-1 block text-xs font-semibold">Qty delivered{selectedOption ? ` (${selectedOption.unit_of_measure})` : ''}</span>
								<input
									type="number"
									min="1"
									step="1"
									max={selectedOption ? Number(selectedOption.scan_count) : undefined}
									className="w-full rounded border border-slate-300 px-2 py-1.5"
									value={quantity}
									onChange={(event) => setQuantity(event.target.value)}
									required
								/>
							</label>
							<label className="block">
								<span className="mb-1 block text-xs font-semibold">Note (optional)</span>
								<input
									type="text"
									className="w-full rounded border border-slate-300 px-2 py-1.5"
									placeholder="e.g. Sent with the delivery, missed on the form"
									value={note}
									maxLength={300}
									onChange={(event) => setNote(event.target.value)}
								/>
							</label>
						</div>
						<div className="flex flex-wrap justify-end gap-2">
							<button type="button" className="accountant-inventory-add-toggle" onClick={resetForm} disabled={isSavingItem}>
								Cancel
							</button>
							<button type="submit" className="accountant-inventory-submit" disabled={isSavingItem || !selectedOption}>
								{isSavingItem ? 'Adding...' : 'Add to HOITF'}
							</button>
						</div>
					</form>
				)}

				{(onDownloadPdf || canEdit) && (
					<div className="flex flex-wrap justify-end gap-2">
						{canEdit && !isAddOpen && (
							<button
								type="button"
								className="accountant-inventory-add-toggle"
								disabled={isSavingItem || Boolean(removingItemId)}
								onClick={() => {
									setIsAddOpen(true)
									onStartAdd?.()
								}}
							>
								<Plus size={15} aria-hidden="true" />
								Add delivered item
							</button>
						)}
						{onDownloadPdf && (
							<button
								type="button"
								className="accountant-inventory-add-toggle"
								disabled={!rows.length || isDownloading}
								onClick={onDownloadPdf}
							>
								<Printer size={15} aria-hidden="true" />
								{isDownloading ? 'Preparing PDF...' : 'Print PDF'}
							</button>
						)}
					</div>
				)}
			</div>
		</FormModal>
	)
}
