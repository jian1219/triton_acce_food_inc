import { useShownTab } from '../../lib/hiddenSections'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, Eye, FilePlus2, Hash, Pencil, Plus, Printer, RefreshCw, Trash2, Undo2, X } from 'lucide-react'
import FormModal from '../../components/FormModal'
import { useConfirm } from '../../lib/ConfirmationContext'
import {
	addTafiAdminStockRequestPreparationItem,
	autoPrepareTafiAdminStockRequest,
	clearTafiAdminStockRequestPreparationItems,
	completeTafiAdminStockRequestPreparation,
	deleteTafiAdminStockRequestPreparationItem,
	deleteTafiAdminStockRequests,
	returnTafiAdminStockRequestsToReview,
	getOrAssignTafiAdminHoitfNumber,
	getTafiAdminNextHoitfNumber,
	listTafiAdminStockRequestPreparationItems,
	listTafiAdminHoitfNumbers,
	listTafiAdminStockRequests,
	lookupTafiAdminStockRequestBarcode,
	removeTafiAdminStockRequestPreparationItem,
	resolveTafiAdminStockDeliveryDiscrepancy,
	reviewTafiAdminStockRequests,
	saveTafiAdminStockRequestPreparationItem,
	setTafiAdminNextHoitfNumber,
	startTafiAdminStockRequestPreparation,
	updateTafiAdminStockRequestPreparationQuantity,
	listTafiAdminBranchAdminNames,
	listTafiAdminStockInScans,
	listTafiAdminStockInventory,
	listTafiAdminStockBatches,
	addTafiAdminHoitfDeliveredItem,
	removeTafiAdminHoitfAddedItem
} from '../../lib/supabase'
import { StatusBadge, formatQuantity, missingQuantity } from '../../lib/stockFlow'
import TafiHoitfView from './TafiHoitfView'
import TafiDirectHoitfForm from './TafiDirectHoitfForm'
import TafiDeliveryCalendar from './TafiDeliveryCalendar'
import { downloadTafiHoitfPdf } from './tafiHoitfPdf'
import { branchAdminFor } from '../../lib/branchFormInfo'
import { downloadTafiAdminStockRequestPdf } from './tafiAdminStockRequestPdfExport'
import { withoutHeadOffice } from '../../lib/branches'
import { olderStockThan, withStockAge } from '../../lib/stockFifo'
import { useViewOnly } from '../../lib/viewOnly'

const requestDateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
	timeZone: 'Asia/Manila',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
})
const requestDateLabelFormatter = new Intl.DateTimeFormat(undefined, {
	timeZone: 'Asia/Manila',
	dateStyle: 'full'
})
const preparationPriceFormatter = new Intl.NumberFormat('en-PH', {
	style: 'currency',
	currency: 'PHP'
})
const getRequestDateKey = (createdAt) => {
	const parts = requestDateKeyFormatter.formatToParts(new Date(createdAt))
	return ['year', 'month', 'day']
		.map((partType) => parts.find((part) => part.type === partType).value)
		.join('-')
}
const formatPreparationTotalPrice = (quantity, unitPrice) => {
	if (unitPrice === null || unitPrice === undefined || unitPrice === '') return '—'
	const totalPrice = Number(quantity) * Number(unitPrice)
	return Number.isFinite(totalPrice) ? preparationPriceFormatter.format(totalPrice) : '—'
}

// One branch + request date waiting for review. Every line goes to the preparation (quantity editable) unless it is rejected (reason).
// A line is red when it asks for more than TAFI has.
function ReviewBatchCard({ batch, saving, deleting, disabled, onSave, onDelete, downloadingFormat, downloadDisabled, onDownload }) {
	const [drafts, setDrafts] = useState(() => Object.fromEntries(batch.items.map((request) => [
		request.request_id,
		{ action: 'approve', quantity: String(Number(request.quantity_requested)), note: '' }
	])))
	const update = (requestId, patch) => setDrafts((current) => ({
		...current,
		[requestId]: { ...current[requestId], ...patch }
	}))
	const lines = batch.items.map((request) => {
		const draft = drafts[request.request_id]
		const quantity = Number(draft.quantity)
		const quantityValid = draft.action === 'reject' || (Number.isInteger(quantity) && quantity > 0)
		const noteValid = draft.action === 'approve' || draft.note.trim().length > 0
		const available = Number(request.current_available)
		const short = available <= 0 || quantity > available
		return { request, draft, quantity, available, short, valid: quantityValid && noteValid }
	})
	const shortCount = lines.filter((line) => line.draft.action === 'approve' && line.short).length
	const allValid = lines.every((line) => line.valid)
	const approvedCount = lines.filter((line) => line.draft.action === 'approve').length
	const rejectedCount = lines.length - approvedCount
	const changedCount = lines.filter((line) => (
		line.draft.action === 'approve' && line.quantity !== Number(line.request.quantity_requested)
	)).length

	return (
		<section className="accountant-inventory-panel tafi-stock-delivery-branch">
			<div className="accountant-inventory-list-heading">
				<div>
					<h3>Branch: {batch.branchName}</h3>
					<p>{batch.items.length} item line{batch.items.length === 1 ? '' : 's'} · sent {new Date(batch.createdAt).toLocaleString()}</p>
				</div>
				<div className="stock-flow-review-actions">
					<button type="button" className="stock-flow-review-toggle" onClick={() => onDownload(batch, 'pdf')} disabled={downloadDisabled}>
						<Download size={14} aria-hidden="true" />
						{downloadingFormat === 'pdf' ? 'Preparing PDF...' : 'Download PDF'}
					</button>
					<button data-write type="button" className="stock-flow-review-toggle delete" onClick={() => onDelete(batch)} disabled={disabled}>
						<Trash2 size={14} aria-hidden="true" />
						{deleting ? 'Deleting…' : 'Delete'}
					</button>
				</div>
			</div>
			{shortCount > 0 && (
				<p className="tafi-stock-preparation-short-note" role="status">
					{shortCount === 1
						? '1 item asks for more than TAFI has. It is red in the list below.'
						: `${shortCount} items ask for more than TAFI has. They are red in the list below.`}
				</p>
			)}
			<div className="accountant-inventory-table-wrap">
				<table className="accountant-inventory-table">
					<thead>
						<tr>
							<th scope="col">Stock no.</th>
							<th scope="col">Description</th>
							<th scope="col">Unit</th>
							<th scope="col">Branch asked for</th>
							<th scope="col">Branch current stock</th>
							<th scope="col">TAFI available</th>
							<th data-write scope="col">Decision</th>
							<th data-write scope="col">Approve qty</th>
							<th data-write scope="col">Note to branch</th>
						</tr>
					</thead>
					<tbody>
						{lines.map(({ request, draft, quantity, available, short, valid }) => {
							const rowClass = draft.action === 'reject' ? 'stock-flow-row-rejected'
								: short ? 'tafi-stock-preparation-row-short' : undefined
							return (
								<tr key={request.request_id} className={rowClass}>
									<td>{request.stock_no}</td>
									<td>{request.item_description}</td>
									<td>{request.unit_of_measure}</td>
									<td>
										{formatQuantity(request.quantity_requested)}
										{Number(request.quantity_buffer) > 0 && (
											<small className="stock-flow-sub">incl. {formatQuantity(request.quantity_buffer)} buffer</small>
										)}
									</td>
									<td>{formatQuantity(request.branch_current_stock)}</td>
									<td>
										{formatQuantity(request.current_available)}
										{available <= 0 ? <span className="tafi-stock-level-badge short">No stock</span>
											: draft.action === 'approve' && short ? <span className="tafi-stock-level-badge short">Not enough, short {formatQuantity(quantity - available)}</span> : null}
									</td>
									<td data-write>
										<div className="stock-flow-review-actions">
											{draft.action === 'reject' && <span className="stock-flow-review-rejected">Rejected</span>}
											<button
												type="button"
												className={`stock-flow-review-toggle${draft.action === 'reject' ? '' : ' delete'}`}
												aria-label={`${draft.action === 'reject' ? 'Keep' : 'Reject'} ${request.item_description}`}
												title={draft.action === 'reject' ? 'Put this item back in the request' : 'Leave this item out of the preparation'}
												disabled={disabled}
												onClick={() => update(request.request_id, { action: draft.action === 'reject' ? 'approve' : 'reject' })}
											>
												{draft.action === 'reject' ? 'Keep' : 'Reject'}
											</button>
										</div>
									</td>
									<td data-write>
										<input
											type="number"
											min="1"
											step="1"
											className="stock-flow-review-qty"
											aria-label={`Approved quantity for ${request.item_description}`}
											aria-invalid={(draft.action === 'approve' && !valid) || undefined}
											value={draft.quantity}
											disabled={disabled || draft.action === 'reject'}
											onChange={(event) => update(request.request_id, { quantity: event.target.value })}
										/>
									</td>
									<td data-write>
										<input
											type="text"
											className="stock-flow-note-input"
											aria-label={`Note to branch for ${request.item_description}`}
											aria-invalid={(draft.action === 'reject' && !valid) || undefined}
											placeholder={draft.action === 'reject' ? 'Reason (required)' : 'Optional'}
											value={draft.note}
											disabled={disabled}
											onChange={(event) => update(request.request_id, { note: event.target.value })}
										/>
									</td>
								</tr>
							)
						})}
					</tbody>
				</table>
			</div>
			<div data-write className="stock-flow-actions">
				<span>
					{approvedCount} for preparation{changedCount ? ` (${changedCount} with a changed quantity)` : ''}
					{rejectedCount ? ` · ${rejectedCount} rejected, not included` : ''}
					{!allValid && <span className="stock-flow-missing"> · Fix the highlighted lines (rejections need a reason).</span>}
				</span>
				<button
					type="button"
					className={`accountant-inventory-submit${approvedCount === 0 ? ' stock-flow-reject-button' : ''}`}
					disabled={disabled || !allValid}
					onClick={() => onSave(batch, lines.map(({ request, draft, quantity }) => ({
						request_id: request.request_id,
						action: draft.action,
						quantity: draft.action === 'approve' ? quantity : null,
						note: draft.note.trim()
					})), { approvedCount, rejectedCount })}
				>
					{saving ? 'Saving…' : approvedCount === 0 ? 'Reject request' : 'Save review'}
				</button>
			</div>
		</section>
	)
}

// role: 'super_admin' in the Control Center.
export default function TafiRequestStockOrder({ sessionToken, role }) {
	const viewOnly = useViewOnly()
	const confirm = useConfirm()
	const [requests, setRequests] = useState([])
	const [branchFilter, setBranchFilter] = useState('')
	const [selectedMonth, setSelectedMonth] = useState('')
	const [activeTab, setActiveTab] = useShownTab('stock-requests', useState('calendar'))
	const [isLoading, setIsLoading] = useState(true)
	const [preparationId, setPreparationId] = useState('')
	const [preparationItems, setPreparationItems] = useState([])
	const [preparationHoitfNumber, setPreparationHoitfNumber] = useState('')
	const [hoitfNumberRows, setHoitfNumberRows] = useState([])
	const [nextHoitfNumber, setNextHoitfNumber] = useState('')
	const [hoitfNumberError, setHoitfNumberError] = useState('')
	const [isLoadingHoitfNumbers, setIsLoadingHoitfNumbers] = useState(true)
	const [isHoitfNumberFormOpen, setIsHoitfNumberFormOpen] = useState(false)
	const [nextHoitfNumberDraft, setNextHoitfNumberDraft] = useState('')
	const [isSavingHoitfNumber, setIsSavingHoitfNumber] = useState(false)
	const [downloadingHoitfRecordId, setDownloadingHoitfRecordId] = useState('')
	const [viewingHoitfNumber, setViewingHoitfNumber] = useState('')
	const [isDirectHoitfOpen, setIsDirectHoitfOpen] = useState(false)
	const [hoitfBarcodeOptions, setHoitfBarcodeOptions] = useState([])
	const [hoitfStockAgeUnknown, setHoitfStockAgeUnknown] = useState(false)
	// Pieces at TAFI per stock no. (all its barcodes) while preparing; null when not known.
	const [stockAtTafi, setStockAtTafi] = useState(null)
	const [isLoadingHoitfBarcodes, setIsLoadingHoitfBarcodes] = useState(false)
	const [isSavingHoitfItem, setIsSavingHoitfItem] = useState(false)
	const [removingHoitfItemId, setRemovingHoitfItemId] = useState('')
	const [isLoadingPreparationItems, setIsLoadingPreparationItems] = useState(false)
	const [isAddPreparationItemFormOpen, setIsAddPreparationItemFormOpen] = useState(false)
	const [isLoadingAddableStockItems, setIsLoadingAddableStockItems] = useState(false)
	const [addableStockItems, setAddableStockItems] = useState([])
	const [addPreparationStockSearch, setAddPreparationStockSearch] = useState('')
	const [addPreparationStockInventoryId, setAddPreparationStockInventoryId] = useState('')
	const [addPreparationQuantity, setAddPreparationQuantity] = useState('1')
	const [isAddingPreparationItem, setIsAddingPreparationItem] = useState(false)
	const [preparingBatchKey, setPreparingBatchKey] = useState('')
	const [isLookingUpBarcode, setIsLookingUpBarcode] = useState(false)
	const [isSavingPreparedItem, setIsSavingPreparedItem] = useState(false)
	const [editingRequestedStockInventoryId, setEditingRequestedStockInventoryId] = useState('')
	const [requestedQuantityDraft, setRequestedQuantityDraft] = useState('')
	const [isUpdatingRequestedQuantity, setIsUpdatingRequestedQuantity] = useState(false)
	const [isAutoPreparing, setIsAutoPreparing] = useState(false)
	const [isAutoPrepareDialogOpen, setIsAutoPrepareDialogOpen] = useState(false)
	const [autoPrepareExcludedStockIds, setAutoPrepareExcludedStockIds] = useState(() => new Set())
	const [autoPrepareSearch, setAutoPrepareSearch] = useState('')
	const [isResettingPreparation, setIsResettingPreparation] = useState(false)
	const [isCompletingPreparation, setIsCompletingPreparation] = useState(false)
	const [isDownloadingHoitf, setIsDownloadingHoitf] = useState(false)
	const [branchAdminRows, setBranchAdminRows] = useState([])
	const [downloadingRequest, setDownloadingRequest] = useState(null)
	const [removingRequestedStockInventoryId, setRemovingRequestedStockInventoryId] = useState('')
	const [removingPreparationItemId, setRemovingPreparationItemId] = useState('')
	const [barcodeInput, setBarcodeInput] = useState('')
	const [scannedBarcodeItem, setScannedBarcodeItem] = useState(null)
	const [preparedQuantity, setPreparedQuantity] = useState('1')
	const [unitPrice, setUnitPrice] = useState('')
	const barcodeInputRef = useRef(null)
	const [errorMessage, setErrorMessage] = useState('')
	const [notice, setNotice] = useState('')
	const [savingReviewKey, setSavingReviewKey] = useState('')
	const [deletingReviewKey, setDeletingReviewKey] = useState('')
	const [returningKey, setReturningKey] = useState('') // batch going back to review
	const [resolvingRequestId, setResolvingRequestId] = useState('')
	const [writeOffDraft, setWriteOffDraft] = useState({ requestId: '', note: '' })

	const loadRequests = async () => {
		setIsLoading(true)
		const { data, error } = await listTafiAdminStockRequests(sessionToken)
		setIsLoading(false)
		if (error) {
			setErrorMessage(error.message)
			return error
		}
		setRequests(withoutHeadOffice(data))
		setErrorMessage('')
		return null
	}

	useEffect(() => {
		let isCurrent = true

		const load = async () => {
			const requestResult = await listTafiAdminStockRequests(sessionToken)
			if (!isCurrent) return
			setIsLoading(false)
			if (requestResult.error) {
				setErrorMessage(requestResult.error.message)
			} else {
				setRequests(withoutHeadOffice(requestResult.data))
				setErrorMessage('')
			}
		}

		load()
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	useEffect(() => {
		let isCurrent = true

		const loadHoitfNumbers = async () => {
			const [nextNumberResult, recordsResult] = await Promise.all([
				getTafiAdminNextHoitfNumber(sessionToken),
				listTafiAdminHoitfNumbers(sessionToken)
			])
			if (!isCurrent) return
			setIsLoadingHoitfNumbers(false)
			const errors = [nextNumberResult.error, recordsResult.error].filter(Boolean)
			setHoitfNumberError(errors.map((error) => error.message).join(' '))
			if (!nextNumberResult.error) {
				setNextHoitfNumber(nextNumberResult.data ?? '')
			}
			if (!recordsResult.error) {
				setHoitfNumberRows(recordsResult.data ?? [])
			}
		}

		loadHoitfNumbers()
		// Branch Admin names for the signatories on the printed forms.
		listTafiAdminBranchAdminNames(sessionToken).then(({ data, error }) => {
			if (!error && isCurrent) setBranchAdminRows(data ?? [])
		})
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	const branches = useMemo(
		() => [...new Set(requests.map((request) => request.branch_name).filter(Boolean))]
			.sort((a, b) => a.localeCompare(b)),
		[requests]
	)

	const filteredRequests = useMemo(() => {
		return requests.filter((request) => {
			if (!branchFilter || request.branch_name !== branchFilter) return false
			if (selectedMonth && !getRequestDateKey(request.created_at).startsWith(selectedMonth)) return false
			return true
		})
	}, [branchFilter, requests, selectedMonth])

	const filteredRequestsByDate = useMemo(() => {
		const groups = new Map()
		filteredRequests.forEach((request) => {
			const dateKey = getRequestDateKey(request.created_at)
			if (!groups.has(dateKey)) groups.set(dateKey, [])
			groups.get(dateKey).push(request)
		})
		return [...groups.entries()]
			.sort(([firstDate], [secondDate]) => secondDate.localeCompare(firstDate))
			.map(([dateKey, items]) => ({ dateKey, items }))
	}, [filteredRequests])

	const filteredRequestGroups = useMemo(() => {
		const groups = new Map()
		filteredRequests.forEach((request) => {
			const groupId = request.request_group_id ?? request.request_id
			if (!groups.has(groupId)) groups.set(groupId, [])
			groups.get(groupId).push(request)
		})
		return [...groups.entries()].map(([groupId, items]) => ({ groupId, items }))
		}, [filteredRequests])

	const approvedRequests = requests.filter((request) => request.status === 'approved')
	const reviewBatches = useMemo(() => {
		const groups = new Map()
		requests.filter((request) => request.status === 'pending').forEach((request) => {
			const dateKey = getRequestDateKey(request.created_at)
			const batchKey = JSON.stringify([dateKey, request.branch_id ?? request.branch_name])
			if (!groups.has(batchKey)) {
				groups.set(batchKey, { key: batchKey, dateKey, branchName: request.branch_name, createdAt: request.created_at, items: [] })
			}
			groups.get(batchKey).items.push(request)
		})
		return [...groups.values()].sort((first, second) =>
			first.dateKey.localeCompare(second.dateKey) || first.branchName.localeCompare(second.branchName))
	}, [requests])
	const reviewLineCount = reviewBatches.reduce((total, batch) => total + batch.items.length, 0)
	const openDiscrepancies = useMemo(
		() => requests.filter((request) => request.discrepancy_status === 'reported'),
		[requests]
	)
	const resolvedDiscrepancies = useMemo(
		() => requests
			.filter((request) => request.discrepancy_status === 'redelivered' || request.discrepancy_status === 'written_off')
			.sort((first, second) => String(second.discrepancy_resolved_at).localeCompare(String(first.discrepancy_resolved_at))),
		[requests]
	)
	const pendingDeliveryBatches = useMemo(() => {
		const groups = new Map()
		requests.filter((request) => request.status === 'approved').forEach((request) => {
			const dateKey = getRequestDateKey(request.created_at)
			const branchKey = request.branch_id ?? request.branch_name
			const batchKey = JSON.stringify([dateKey, branchKey])
			if (!groups.has(batchKey)) {
				groups.set(batchKey, {
					key: batchKey,
					dateKey,
					branchName: request.branch_name,
					createdAt: request.created_at,
					items: []
				})
			}
			groups.get(batchKey).items.push(request)
		})
		return [...groups.values()].sort((first, second) =>
			second.dateKey.localeCompare(first.dateKey)
			|| first.branchName.localeCompare(second.branchName)
		)
	}, [requests])
	const preparingDeliveryBatches = useMemo(() => {
		const groups = new Map()
		requests.filter((request) => request.status === 'preparing').forEach((request) => {
			const dateKey = getRequestDateKey(request.created_at)
			const groupId = request.preparation_id ?? JSON.stringify([
				dateKey,
				request.branch_id ?? request.branch_name
			])
			if (!groups.has(groupId)) {
				groups.set(groupId, {
					key: groupId,
					preparationId: request.preparation_id ?? '',
					dateKey,
					branchName: request.branch_name,
					createdAt: request.created_at,
					items: []
				})
			}
			groups.get(groupId).items.push(request)
		})
		return [...groups.values()].sort((first, second) =>
			second.dateKey.localeCompare(first.dateKey)
			|| first.branchName.localeCompare(second.branchName)
		)
	}, [requests])
	const hoitfRecords = useMemo(() => {
		const records = new Map()
		hoitfNumberRows.forEach((item) => {
			let record = records.get(item.preparation_id)
			if (!record) {
				record = {
					preparationId: item.preparation_id,
					hoitfNumber: item.hoitf_number,
					branchName: item.branch_name,
					requestDate: item.request_date,
					status: item.status,
					assignedAt: item.assigned_at,
					withoutRequest: Boolean(item.created_without_request),
					directNote: item.direct_note ?? '',
					items: []
				}
				records.set(item.preparation_id, record)
			}
			if (item.stock_no !== null && item.stock_no !== undefined) {
				record.items.push(item)
			}
		})
		const activeRecord = records.get(preparationId)
		if (activeRecord) activeRecord.items = preparationItems
		// Latest HOITF on top.
		return [...records.values()].sort(
			(first, second) => new Date(second.assignedAt).getTime() - new Date(first.assignedAt).getTime()
		)
	}, [hoitfNumberRows, preparationId, preparationItems])
	const viewingHoitfRecord = viewingHoitfNumber
		? hoitfRecords.find((record) => record.hoitfNumber === viewingHoitfNumber) ?? null
		: null
	// TAFI barcodes with stock, for adding delivered items to a delivered HOITF.
	const loadHoitfBarcodeOptions = useCallback(async () => {
		setIsLoadingHoitfBarcodes(true)
		const [{ data, error }, batches] = await Promise.all([
			listTafiAdminStockInScans(sessionToken),
			listTafiAdminStockBatches(sessionToken, false)
		])
		setIsLoadingHoitfBarcodes(false)
		setHoitfStockAgeUnknown(Boolean(batches.error))
		if (!error) setHoitfBarcodeOptions(withStockAge(data ?? [], batches.data ?? []))
		return error ?? null
	}, [sessionToken])
	const hoitfNumberSet = useMemo(() => new Set(hoitfRecords.map((record) => record.hoitfNumber)), [hoitfRecords])
	const renderHoitfLink = (hoitfNumber, className) => (
		hoitfNumber && hoitfNumberSet.has(hoitfNumber) ? (
			<button
				type="button"
				className={`tafi-hoitf-link${className ? ` ${className}` : ''}`}
				title={`View HOITF ${hoitfNumber}`}
				onClick={() => setViewingHoitfNumber(hoitfNumber)}
			>
				HOITF {hoitfNumber}
			</button>
		) : hoitfNumber ? <small className={className}>HOITF {hoitfNumber}</small> : null
	)
	const pendingDeliveryDates = useMemo(() => {
		const groups = new Map()
		pendingDeliveryBatches.forEach((batch) => {
			if (!groups.has(batch.dateKey)) {
				groups.set(batch.dateKey, {
					dateKey: batch.dateKey,
					createdAt: batch.createdAt,
					batches: []
				})
			}
			groups.get(batch.dateKey).batches.push(batch)
		})
		return [...groups.values()]
	}, [pendingDeliveryBatches])

	const activePreparationRequests = useMemo(
		() => requests.filter((request) => (
			request.status === 'preparing' && request.preparation_id === preparationId
		)),
		[preparationId, requests]
	)
	const requiredPreparationByStock = useMemo(() => {
		const grouped = new Map()
		activePreparationRequests.forEach((request) => {
			const current = grouped.get(request.stock_inventory_id) ?? {
				stockInventoryId: request.stock_inventory_id,
				stockNo: request.stock_no,
				description: request.item_description,
				unit: request.unit_of_measure,
				requested: 0,
				requestCount: 0,
				buffer: 0,
				prepared: 0
			}
			current.requested += Number(request.quantity_requested)
			current.requestCount += 1
			current.buffer += Number(request.quantity_buffer ?? 0)
			grouped.set(request.stock_inventory_id, current)
		})
		preparationItems.forEach((item) => {
			const current = grouped.get(item.stock_inventory_id)
			if (current) current.prepared += Number(item.quantity)
		})
		return [...grouped.values()]
			.map((item) => {
				// Prepared items are still counted at TAFI: stock goes down only at Mark Delivered.
				const atTafi = stockAtTafi ? stockAtTafi.get(item.stockNo) ?? 0 : null
				return {
					...item,
					minimumRequested: item.requestCount + item.buffer,
					atTafi,
					short: atTafi === null ? 0 : Math.max(item.requested - atTafi, 0)
				}
			})
			.sort((first, second) => first.stockNo.localeCompare(second.stockNo))
	}, [activePreparationRequests, preparationItems, stockAtTafi])
	const shortItemCount = requiredPreparationByStock.filter((item) => item.short > 0).length
	const requestedStockInventoryIds = useMemo(
		() => new Set(activePreparationRequests.map((request) => request.stock_inventory_id)),
		[activePreparationRequests]
	)
	const addablePreparationStockItems = useMemo(
		() => {
			const query = addPreparationStockSearch.trim().toLocaleLowerCase()
			return addableStockItems.filter((item) => (
				!requestedStockInventoryIds.has(item.stock_inventory_id)
				&& (!query || `${item.stock_no} ${item.item_description} ${item.unit_of_measure} ${item.category ?? ''}`
					.toLocaleLowerCase().includes(query))
			))
		},
		[addableStockItems, addPreparationStockSearch, requestedStockInventoryIds]
	)
	const autoPrepareCandidates = useMemo(
		() => requiredPreparationByStock.filter((item) => item.requested > item.prepared),
		[requiredPreparationByStock]
	)
	const filteredAutoPrepareCandidates = useMemo(() => {
		const query = autoPrepareSearch.trim().toLocaleLowerCase()
		if (!query) return autoPrepareCandidates
		return autoPrepareCandidates.filter((item) => (
			`${item.stockNo} ${item.description} ${item.unit}`.toLocaleLowerCase().includes(query)
		))
	}, [autoPrepareCandidates, autoPrepareSearch])
	const preparationTotals = useMemo(() => {
		let quantity = 0
		let totalPrice = 0
		let hasUnpricedItem = false

		preparationItems.forEach((item) => {
			quantity += Number(item.quantity)
			if (item.unit_price === null || item.unit_price === undefined || item.unit_price === '') {
				hasUnpricedItem = true
				return
			}

			const lineTotal = Number(item.quantity) * Number(item.unit_price)
			if (Number.isFinite(lineTotal)) totalPrice += lineTotal
			else hasUnpricedItem = true
		})

		return { quantity, totalPrice: hasUnpricedItem ? null : totalPrice }
	}, [preparationItems])
	const isPreparationComplete = activePreparationRequests.length > 0
		&& requiredPreparationByStock.every((item) => item.prepared === item.requested)

	const loadPreparationItems = useCallback(async (nextPreparationId) => {
		if (!nextPreparationId) {
			setPreparationItems([])
			return null
		}
		setIsLoadingPreparationItems(true)
		const [{ data, error }, stock] = await Promise.all([
			listTafiAdminStockRequestPreparationItems(sessionToken, nextPreparationId),
			listTafiAdminStockInScans(sessionToken)
		])
		setIsLoadingPreparationItems(false)
		if (stock.error) {
			setStockAtTafi(null)
		} else {
			const counts = new Map()
			for (const scan of stock.data ?? []) {
				counts.set(scan.stock_no, (counts.get(scan.stock_no) ?? 0) + Number(scan.scan_count))
			}
			setStockAtTafi(counts)
		}
		if (error) {
			setErrorMessage(error.message)
			return error
		}
		setPreparationItems(data ?? [])
		return null
	}, [sessionToken])

	const refreshHoitfNumbering = useCallback(async () => {
		const [nextNumberResult, recordsResult] = await Promise.all([
			getTafiAdminNextHoitfNumber(sessionToken),
			listTafiAdminHoitfNumbers(sessionToken)
		])
		const errors = [nextNumberResult.error, recordsResult.error].filter(Boolean)
		setHoitfNumberError(errors.map((error) => error.message).join(' '))
		if (!nextNumberResult.error) setNextHoitfNumber(nextNumberResult.data ?? '')
		if (!recordsResult.error) setHoitfNumberRows(recordsResult.data ?? [])
		return errors[0] ?? null
	}, [sessionToken])

	const ensurePreparationHoitfNumber = async (nextPreparationId) => {
		const { data, error } = await getOrAssignTafiAdminHoitfNumber(
			sessionToken,
			nextPreparationId
		)
		if (error) {
			setHoitfNumberError(error.message)
			return null
		}
		if (typeof data !== 'string' || !data.trim()) {
			setHoitfNumberError('The HOITF No. was not returned. Refresh the Inventory Transfer Form to verify it.')
			return null
		}
		setPreparationHoitfNumber(data)
		setHoitfNumberError('')
		void refreshHoitfNumbering()
		return data
	}

	const handleSetNextHoitfNumber = async (event) => {
		event.preventDefault()
		setHoitfNumberError('')
		setNotice('')

		const match = nextHoitfNumberDraft.trim().match(/^(\d{4})-(\d+)$/)
		const year = match ? Number(match[1]) : NaN
		const sequence = match ? Number(match[2]) : NaN
		if (!Number.isSafeInteger(year) || year < 1000 || year > 9999
			|| !Number.isSafeInteger(sequence) || sequence < 1) {
			setHoitfNumberError('Enter the next HOITF No. in the format YYYY-number, such as 2026-40.')
			return
		}

		setIsSavingHoitfNumber(true)
		const { data, error } = await setTafiAdminNextHoitfNumber(sessionToken, year, sequence)
		setIsSavingHoitfNumber(false)
		if (error) {
			setHoitfNumberError(error.message)
			return
		}
		if (typeof data !== 'string' || !data.trim()) {
			setHoitfNumberError('The next HOITF No. was not confirmed after saving.')
			return
		}

		setNextHoitfNumber(data)
		setNextHoitfNumberDraft('')
		setIsHoitfNumberFormOpen(false)
		setNotice(`The next HOITF No. is set to ${data}.`)
		await refreshHoitfNumbering()
	}

	const openPreparation = (nextPreparationId) => {
		setErrorMessage('')
		setNotice('')
		setIsAddPreparationItemFormOpen(false)
		setAddPreparationStockSearch('')
		setAddPreparationStockInventoryId('')
		setAddPreparationQuantity('1')
		setScannedBarcodeItem(null)
		setBarcodeInput('')
		setPreparationItems([])
		setPreparationHoitfNumber('')
		setPreparationId(nextPreparationId)
		setActiveTab('transform')
		loadPreparationItems(nextPreparationId)
		void ensurePreparationHoitfNumber(nextPreparationId)
	}

	const handleSaveReview = async (batch, decisions, { approvedCount, rejectedCount }) => {
		if (!await confirm({
			title: approvedCount ? 'Save this review?' : 'Reject this request?',
			message: `${batch.branchName}: ${approvedCount} item${approvedCount === 1 ? '' : 's'} approved${rejectedCount ? `, ${rejectedCount} rejected` : ''}. The branch sees the decision and any notes.`,
			confirmLabel: approvedCount ? 'Save review' : 'Reject request'
		})) return
		setSavingReviewKey(batch.key)
		setErrorMessage('')
		setNotice('')
		const { error } = await reviewTafiAdminStockRequests(sessionToken, decisions)
		if (error) {
			setSavingReviewKey('')
			setErrorMessage(error.message)
			return
		}
		const refreshError = await loadRequests()
		setSavingReviewKey('')
		setNotice(refreshError
			? 'Review saved, but the list could not be refreshed.'
			: approvedCount
				? `Review saved for ${batch.branchName}. The approved items are ready in the Purchase Order Request Form tab.`
				: `Request from ${batch.branchName} rejected. The branch can see the reason.`)
	}

	// Asks first, so a wrong click deletes nothing. The database keeps a copy in the audit log.
	const handleDeleteRequest = async (batch) => {
		if (!await confirm({
			title: `Are you sure you want to delete the request from ${batch.branchName}?`,
			message: `All ${batch.items.length} item${batch.items.length === 1 ? '' : 's'} requested on ${requestDateLabelFormatter.format(new Date(`${batch.dateKey}T12:00:00+08:00`))} will be deleted. The branch must send a new request if it still needs them.`,
			confirmLabel: 'Yes, delete',
			cancelLabel: 'No, keep it'
		})) return
		setDeletingReviewKey(batch.key)
		setErrorMessage('')
		setNotice('')
		const { error } = await deleteTafiAdminStockRequests(sessionToken, batch.items.map((request) => request.request_id))
		if (error) {
			setDeletingReviewKey('')
			setErrorMessage(error.message)
			return
		}
		const refreshError = await loadRequests()
		setDeletingReviewKey('')
		setNotice(refreshError
			? 'Request deleted, but the list could not be refreshed.'
			: `Request from ${batch.branchName} deleted.`)
	}

	// Cancel: the lines wait in Review Requests again. batch.preparationId is set when it was being prepared.
	const handleBackToReview = async (batch) => {
		const isPreparing = Boolean(batch.preparationId)
		if (!await confirm({
			title: `Send ${batch.branchName} back to review?`,
			message: `${isPreparing ? 'This cancels the preparation and removes the items already scanned. ' : ''}All ${batch.items.length} item${batch.items.length === 1 ? '' : 's'} go back to Review Requests with their current quantities. TAFI stock does not change.`,
			confirmLabel: 'Back to review',
			cancelLabel: 'Keep it'
		})) return
		setReturningKey(batch.key)
		setErrorMessage('')
		setNotice('')
		const { data, error } = await returnTafiAdminStockRequestsToReview(sessionToken, isPreparing
			? { preparationId: batch.preparationId }
			: { requestIds: batch.items.map((request) => request.request_id) })
		if (error) {
			setReturningKey('')
			setErrorMessage(error.message)
			return
		}
		if (isPreparing && batch.preparationId === preparationId) {
			setPreparationId('')
			setPreparationHoitfNumber('')
			setPreparationItems([])
			setScannedBarcodeItem(null)
			setEditingRequestedStockInventoryId('')
			setRequestedQuantityDraft('')
			setIsAddPreparationItemFormOpen(false)
		}
		const refreshError = await loadRequests()
		if (isPreparing) await refreshHoitfNumbering()
		setReturningKey('')
		const moved = Array.isArray(data) ? data[0] : data
		if (Number(moved?.to_review)) setActiveTab('review')
		setNotice(refreshError
			? 'Sent back to review, but the list could not be refreshed.'
			: [
				Number(moved?.to_review) ? `The request from ${batch.branchName} is back in review.` : '',
				Number(moved?.to_approved) ? `${moved.to_approved} re-delivered item${Number(moved.to_approved) === 1 ? ' is' : 's are'} back in the approved orders.` : ''
			].filter(Boolean).join(' '))
	}

	const handleResolveDiscrepancy = async (request, action, note = '') => {
		const missing = formatQuantity(missingQuantity(request))
		if (action === 'redeliver' && !await confirm({
			title: 'Re-deliver the missing items?',
			message: `${missing} ${request.unit_of_measure} of ${request.item_description} will be added to ${request.branch_name}'s approved orders. Prepare and deliver it like any other order.`,
			confirmLabel: 'Re-deliver'
		})) return
		setResolvingRequestId(request.request_id)
		setErrorMessage('')
		setNotice('')
		const { error } = await resolveTafiAdminStockDeliveryDiscrepancy(sessionToken, request.request_id, action, note)
		if (error) {
			setResolvingRequestId('')
			setErrorMessage(error.message)
			return
		}
		setWriteOffDraft({ requestId: '', note: '' })
		const refreshError = await loadRequests()
		setResolvingRequestId('')
		setNotice(refreshError
			? 'Decision saved, but the list could not be refreshed.'
			: action === 'redeliver'
				? `${missing} ${request.item_description} added to ${request.branch_name}'s approved orders for re-delivery.`
				: `${missing} ${request.item_description} written off. The branch can see the reason.`)
	}

	const handleStartPreparation = async (batch) => {
		setPreparingBatchKey(batch.key)
		setErrorMessage('')
		setNotice('')

		const requestIds = batch.items.map((request) => request.request_id)
		const { data, error } = await startTafiAdminStockRequestPreparation(sessionToken, requestIds)
		if (error) {
			setPreparingBatchKey('')
			setErrorMessage(error.message)
			return
		}
		const nextPreparationId = Array.isArray(data) ? data[0] : data
		if (!nextPreparationId) {
			setPreparingBatchKey('')
			setErrorMessage('Preparation started without returning an ID. Refresh the request list before continuing.')
			return
		}
		const { data: hoitfNumber, error: hoitfNumberError } = await getOrAssignTafiAdminHoitfNumber(
			sessionToken,
			nextPreparationId
		)
		const requestIdSet = new Set(requestIds)
		setRequests((current) => current.map((request) => requestIdSet.has(request.request_id)
			? {
				...request,
				status: 'preparing',
				preparation_id: nextPreparationId
			}
			: request))
		setPreparationId(nextPreparationId)
		setPreparationHoitfNumber(typeof hoitfNumber === 'string' ? hoitfNumber : '')
		setPreparationItems([])
		setActiveTab('transform')
		const refreshError = await loadRequests()
		await loadPreparationItems(nextPreparationId)
		await refreshHoitfNumbering()
		setPreparingBatchKey('')
		if (refreshError) {
			setNotice('Preparation started, but the request list could not be refreshed.')
			return
		}
		if (hoitfNumberError || !hoitfNumber) {
			setHoitfNumberError(hoitfNumberError?.message
				?? 'Preparation started, but the HOITF No. was not returned. Refresh to verify it.')
			return
		}
		setNotice('Preparation started. Scan and record the requested quantities before delivery.')
	}

	const handleEditRequestedQuantity = (item) => {
		if (item.prepared > 0 || scannedBarcodeItem?.stock_inventory_id === item.stockInventoryId
			|| isLoadingPreparationItems || isUpdatingRequestedQuantity || isAutoPreparing
			|| isSavingPreparedItem || isLookingUpBarcode || isCompletingPreparation
			|| isResettingPreparation || removingPreparationItemId
			|| isAddPreparationItemFormOpen || isAddingPreparationItem) return
		setErrorMessage('')
		setNotice('')
		setEditingRequestedStockInventoryId(item.stockInventoryId)
		setRequestedQuantityDraft(String(item.requested))
	}

	const handleSaveRequestedQuantity = async (event, item) => {
		event.preventDefault()
		if (!preparationId || item.prepared > 0
			|| scannedBarcodeItem?.stock_inventory_id === item.stockInventoryId
			|| isLoadingPreparationItems || isUpdatingRequestedQuantity
			|| isAutoPreparing || isSavingPreparedItem || isLookingUpBarcode
			|| isCompletingPreparation || isResettingPreparation || removingPreparationItemId) return

		const requestedQuantity = Number(requestedQuantityDraft)
		if (!Number.isSafeInteger(requestedQuantity)
			|| requestedQuantity < item.minimumRequested
			|| requestedQuantity > 99999999999) {
			setErrorMessage(
				`Enter a whole-number requested quantity from ${item.minimumRequested} to 99,999,999,999.`
			)
			return
		}

		setIsUpdatingRequestedQuantity(true)
		setErrorMessage('')
		setNotice('')
		const { data, error } = await updateTafiAdminStockRequestPreparationQuantity(
			sessionToken,
			preparationId,
			item.stockInventoryId,
			requestedQuantity
		)
		setIsUpdatingRequestedQuantity(false)
		if (error) {
			setErrorMessage(error.message)
			return
		}

		const updatedRequestRows = Array.isArray(data) ? data : []
		if (updatedRequestRows.length !== item.requestCount) {
			setErrorMessage('The requested quantity update could not be confirmed. Refresh the request list before continuing.')
			return
		}

		const updatedRequestsById = new Map(
			updatedRequestRows.map((request) => [request.request_id, request])
		)
		setRequests((current) => current.map((request) => {
			const updatedRequest = updatedRequestsById.get(request.request_id)
			return updatedRequest
				? {
					...request,
					quantity_requested_base: updatedRequest.quantity_requested_base,
					quantity_buffer: updatedRequest.quantity_buffer,
					quantity_requested: updatedRequest.quantity_requested
				}
				: request
		}))
		setEditingRequestedStockInventoryId('')
		setRequestedQuantityDraft('')
		setNotice(`Requested quantity updated to ${requestedQuantity} for ${item.stockNo}.`)
	}

	const handleRemoveRequestedStock = async (item) => {
		if (!preparationId || item.prepared > 0
			|| scannedBarcodeItem?.stock_inventory_id === item.stockInventoryId
			|| isLoading || isLoadingPreparationItems || isUpdatingRequestedQuantity || isAutoPreparing
			|| isSavingPreparedItem || isLookingUpBarcode || isCompletingPreparation
			|| isResettingPreparation || removingPreparationItemId
			|| isAddPreparationItemFormOpen || isAddingPreparationItem) return

		const accepted = await confirm({
			title: `Remove ${item.stockNo} from requested quantities?`,
			message: 'This removes all request rows for this stock item from the active branch request. You can only remove it before a barcode is scanned.',
			confirmLabel: 'Remove item'
		})
		if (!accepted) return

		setRemovingRequestedStockInventoryId(item.stockInventoryId)
		setIsUpdatingRequestedQuantity(true)
		setErrorMessage('')
		setNotice('')
		const { data, error } = await removeTafiAdminStockRequestPreparationItem(
			sessionToken,
			preparationId,
			item.stockInventoryId
		)
		if (error) {
			setIsUpdatingRequestedQuantity(false)
			setRemovingRequestedStockInventoryId('')
			setErrorMessage(error.message)
			return
		}

		const result = Array.isArray(data) ? data[0] : null
		const removedRequestCount = Number(result?.removed_request_count)
		if (!Number.isInteger(removedRequestCount) || removedRequestCount < 1
			|| typeof result?.preparation_closed !== 'boolean') {
			await loadRequests()
			setIsUpdatingRequestedQuantity(false)
			setRemovingRequestedStockInventoryId('')
			setErrorMessage('The requested item removal could not be confirmed. Refresh the request list before continuing.')
			return
		}

		const removedRequestIds = new Set(activePreparationRequests
			.filter((request) => request.stock_inventory_id === item.stockInventoryId)
			.map((request) => request.request_id))
		setRequests((current) => current.filter((request) => !removedRequestIds.has(request.request_id)))
		if (result.preparation_closed) {
			setPreparationId('')
			setPreparationHoitfNumber('')
			setPreparationItems([])
			setScannedBarcodeItem(null)
			setIsAddPreparationItemFormOpen(false)
			setActiveTab('requests')
		}
		const refreshError = await loadRequests()
		if (result.preparation_closed) await refreshHoitfNumbering()
		setIsUpdatingRequestedQuantity(false)
		setRemovingRequestedStockInventoryId('')
		if (refreshError) {
			setErrorMessage(`The item was removed, but the request list could not be refreshed: ${refreshError.message}`)
		}
		setNotice(`Removed ${item.stockNo} from requested quantities.${
			result.preparation_closed ? ' The empty preparation was closed.' : ''
		}`)
	}

	const handleOpenAddPreparationItemForm = async () => {
		if (!preparationId || isAddPreparationItemFormOpen || isLoadingPreparationItems
			|| isLoadingAddableStockItems || isAddingPreparationItem || isAutoPreparing
			|| isUpdatingRequestedQuantity || editingRequestedStockInventoryId
			|| isLookingUpBarcode || isSavingPreparedItem || isCompletingPreparation
			|| isResettingPreparation || removingPreparationItemId || scannedBarcodeItem) return

		setIsAddPreparationItemFormOpen(true)
		setIsLoadingAddableStockItems(true)
		setAddableStockItems([])
		setAddPreparationStockSearch('')
		setErrorMessage('')
		const { data, error } = await listTafiAdminStockInventory(sessionToken)
		setIsLoadingAddableStockItems(false)
		if (error) {
			setErrorMessage(error.message)
			return
		}
		const stockItems = Array.isArray(data) ? data : []
		setAddableStockItems(stockItems)
		const availableStockItems = stockItems.filter(
			(item) => !requestedStockInventoryIds.has(item.stock_inventory_id)
		)
		setAddPreparationStockInventoryId(availableStockItems[0]?.stock_inventory_id ?? '')
	}

	const handleAddPreparationStockSearch = (event) => {
		const search = event.target.value
		const query = search.trim().toLocaleLowerCase()
		const matchingItems = addableStockItems.filter((item) => (
			!requestedStockInventoryIds.has(item.stock_inventory_id)
			&& (!query || `${item.stock_no} ${item.item_description} ${item.unit_of_measure} ${item.category ?? ''}`
				.toLocaleLowerCase().includes(query))
		))
		setAddPreparationStockSearch(search)
		setAddPreparationStockInventoryId((current) => (
			matchingItems.some((item) => item.stock_inventory_id === current)
				? current
				: matchingItems[0]?.stock_inventory_id ?? ''
		))
	}

	const handleAddPreparationItem = async (event) => {
		event.preventDefault()
		if (!preparationId || !addPreparationStockInventoryId || isAddingPreparationItem
			|| isLoadingPreparationItems || isLoadingAddableStockItems || isAutoPreparing
			|| isUpdatingRequestedQuantity || editingRequestedStockInventoryId
			|| isLookingUpBarcode || isSavingPreparedItem || isCompletingPreparation
			|| isResettingPreparation || removingPreparationItemId) return

		const requestedQuantity = Number(addPreparationQuantity)
		if (!Number.isSafeInteger(requestedQuantity)
			|| requestedQuantity < 1
			|| requestedQuantity > 99999999999) {
			setErrorMessage('Enter a whole-number requested quantity from 1 to 99,999,999,999.')
			return
		}

		setIsAddingPreparationItem(true)
		setErrorMessage('')
		setNotice('')
		const { data, error } = await addTafiAdminStockRequestPreparationItem(
			sessionToken,
			preparationId,
			addPreparationStockInventoryId,
			requestedQuantity
		)
		setIsAddingPreparationItem(false)
		if (error) {
			setErrorMessage(error.message)
			return
		}

		const addedRequest = Array.isArray(data) ? data[0] : null
		if (!addedRequest?.request_id) {
			setErrorMessage('The new request item could not be confirmed. Refresh the request list before continuing.')
			return
		}
		setRequests((current) => current.some((request) => request.request_id === addedRequest.request_id)
			? current
			: [...current, addedRequest])
		setIsAddPreparationItemFormOpen(false)
		setAddPreparationStockSearch('')
		setAddPreparationStockInventoryId('')
		setAddPreparationQuantity('1')
		setNotice(`Added ${addedRequest.stock_no} to the branch request and delivery preparation.`)
	}

	const handleLookupBarcode = async (event) => {
		event.preventDefault()
		if (!barcodeInput.trim() || !preparationId || isResettingPreparation
			|| isUpdatingRequestedQuantity || editingRequestedStockInventoryId
			|| isAddPreparationItemFormOpen || isAddingPreparationItem) return

		setIsLookingUpBarcode(true)
		setErrorMessage('')
		setScannedBarcodeItem(null)
		const [{ data, error }, batches] = await Promise.all([
			lookupTafiAdminStockRequestBarcode(sessionToken, preparationId, barcodeInput.trim()),
			listTafiAdminStockBatches(sessionToken, false)
		])
		setIsLookingUpBarcode(false)
		if (error) {
			setErrorMessage(error.message)
			return
		}
		const item = Array.isArray(data) ? data[0] : data
		if (!item) {
			setErrorMessage('No matching barcode item was returned.')
			return
		}
		// First in, first out: warn (without blocking) when older stock of this item has another barcode.
		setScannedBarcodeItem({
			...item,
			olderStock: batches.error ? null : olderStockThan(item.barcode, batches.data ?? [], preparationItems),
			olderStockUnknown: Boolean(batches.error)
		})
		setPreparedQuantity('1')
		setUnitPrice(item.price === null || item.price === undefined ? '' : String(item.price))
		setBarcodeInput('')
	}

	const handleSavePreparedItem = async (event) => {
		event.preventDefault()
		if (!scannedBarcodeItem || !preparationId || isResettingPreparation
			|| isUpdatingRequestedQuantity || editingRequestedStockInventoryId
			|| isAddPreparationItemFormOpen || isAddingPreparationItem) return
		if (!Number.isInteger(Number(preparedQuantity)) || Number(preparedQuantity) <= 0) {
			setErrorMessage('Enter a whole-number quantity greater than zero.')
			return
		}
		if (unitPrice !== '' && (
			!Number.isFinite(Number(unitPrice))
			|| Number(unitPrice) < 0
			|| Math.round(Number(unitPrice) * 100) !== Number(unitPrice) * 100
		)) {
			setErrorMessage('Enter a nonnegative unit price with no more than two decimal places, or leave it blank.')
			return
		}

		setIsSavingPreparedItem(true)
		setErrorMessage('')
		const { error } = await saveTafiAdminStockRequestPreparationItem(
			sessionToken,
			preparationId,
			scannedBarcodeItem.barcode,
			Number(preparedQuantity),
			unitPrice === '' ? null : Number(unitPrice)
		)
		setIsSavingPreparedItem(false)
		if (error) {
			setErrorMessage(error.message)
			return
		}
		setScannedBarcodeItem(null)
		setPreparedQuantity('1')
		setUnitPrice('')
		const refreshError = await loadPreparationItems(preparationId)
		if (!refreshError) {
			barcodeInputRef.current?.focus()
		}
	}

	const handleRemovePreparedItem = async (item) => {
		if (isResettingPreparation || isUpdatingRequestedQuantity
			|| isAddPreparationItemFormOpen || isAddingPreparationItem) return
		setRemovingPreparationItemId(item.item_id)
		setErrorMessage('')
		const { error } = await deleteTafiAdminStockRequestPreparationItem(
			sessionToken,
			preparationId,
			item.item_id
		)
		setRemovingPreparationItemId('')
		if (error) {
			setErrorMessage(error.message)
			return
		}
		setPreparationItems((current) => current.filter((entry) => entry.item_id !== item.item_id))
	}

	const handleResetPreparation = async () => {
		if (!preparationId || !preparationItems.length || isResettingPreparation
			|| isLoadingPreparationItems || isAutoPreparing || isSavingPreparedItem
			|| isUpdatingRequestedQuantity || editingRequestedStockInventoryId
			|| isLookingUpBarcode || isCompletingPreparation || isDownloadingHoitf
			|| removingPreparationItemId || isAddPreparationItemFormOpen || isAddingPreparationItem) return

		const accepted = await confirm({
			title: 'Clear all prepared items and start over?',
			message: 'This removes every prepared line, including manually scanned items. Barcode inventory will not be deducted. You can scan items or run Auto-prepare again afterward.',
			confirmLabel: 'Clear all items'
		})
		if (!accepted) return

		setIsResettingPreparation(true)
		setErrorMessage('')
		setNotice('')
		const { data, error } = await clearTafiAdminStockRequestPreparationItems(
			sessionToken,
			preparationId
		)
		if (error) {
			setIsResettingPreparation(false)
			setErrorMessage(error.message)
			return
		}

		const clearedCount = Number(data)
		if (!Number.isInteger(clearedCount) || clearedCount < 0) {
			setIsResettingPreparation(false)
			setErrorMessage('Supabase returned an invalid reset result. Refresh the prepared items before continuing.')
			return
		}

		setScannedBarcodeItem(null)
		setBarcodeInput('')
		setPreparedQuantity('1')
		setUnitPrice('')
		const refreshError = await loadPreparationItems(preparationId)
		setIsResettingPreparation(false)
		if (refreshError) return
		setNotice(
			`Cleared ${clearedCount} prepared ${clearedCount === 1 ? 'item' : 'items'}. Barcode inventory was not deducted; you can start scanning or auto-prepare again.`
		)
	}

	const openAutoPrepareDialog = () => {
		if (!preparationId || activePreparationRequests.length === 0 || isAutoPreparing
			|| isSavingPreparedItem || isUpdatingRequestedQuantity || editingRequestedStockInventoryId
			|| isCompletingPreparation || isResettingPreparation
			|| removingPreparationItemId || isAddPreparationItemFormOpen || isAddingPreparationItem) return
		setAutoPrepareExcludedStockIds(new Set())
		setAutoPrepareSearch('')
		setIsAutoPrepareDialogOpen(true)
	}

	const handleAutoPrepare = async () => {
		if (!preparationId || activePreparationRequests.length === 0 || isAutoPreparing
			|| isSavingPreparedItem || isUpdatingRequestedQuantity || editingRequestedStockInventoryId
			|| isCompletingPreparation || isResettingPreparation
			|| removingPreparationItemId || isAddPreparationItemFormOpen || isAddingPreparationItem) return
		const excludedStockIds = [...autoPrepareExcludedStockIds]
		setIsAutoPrepareDialogOpen(false)
		setIsAutoPreparing(true)
		setErrorMessage('')
		setNotice('')
		const { data, error } = await autoPrepareTafiAdminStockRequest(
			sessionToken,
			preparationId,
			excludedStockIds
		)
		if (error) {
			setIsAutoPreparing(false)
			setErrorMessage(error.message)
			return
		}

		const refreshError = await loadPreparationItems(preparationId)
		setIsAutoPreparing(false)
		if (refreshError) return

		const barcodeLines = Number(data)
		const skippedMessage = excludedStockIds.length > 0
			? ` Skipped ${excludedStockIds.length} requested ${excludedStockIds.length === 1 ? 'item' : 'items'} as selected; add those manually before marking delivered.`
			: ''
		const priceRefreshMessage = ' Existing prepared line prices were refreshed from current barcode prices where available.'
		setNotice(barcodeLines > 0
			? `Auto-prepared the remaining requested quantities across ${barcodeLines} barcode ${barcodeLines === 1 ? 'entry' : 'entries'}.${priceRefreshMessage}${skippedMessage} Review the form, then click Mark Delivered to deduct barcode stock.`
			: excludedStockIds.length > 0
				? `No additional barcode items were added.${priceRefreshMessage}${skippedMessage}`
				: `All requested quantities are already prepared.${priceRefreshMessage} Review the form, then click Mark Delivered to deduct barcode stock.`)
	}

	const handleCompletePreparation = async () => {
		if (!preparationId || !isPreparationComplete || isResettingPreparation
			|| isUpdatingRequestedQuantity || editingRequestedStockInventoryId
			|| isAddPreparationItemFormOpen || isAddingPreparationItem) return
		const deliveredRequestIds = new Set(
			activePreparationRequests.map((request) => request.request_id)
		)
		setIsCompletingPreparation(true)
		setErrorMessage('')
		setNotice('')
		const hoitfNumber = await ensurePreparationHoitfNumber(preparationId)
		if (!hoitfNumber) {
			setIsCompletingPreparation(false)
			return
		}
		const { error } = await completeTafiAdminStockRequestPreparation(
			sessionToken,
			preparationId
		)
		if (error) {
			setIsCompletingPreparation(false)
			setErrorMessage(error.message)
			return
		}

		let hoitfFileName = ''
		let hoitfDownloadError = null
		try {
			const branchName = activePreparationRequests[0]?.branch_name
			hoitfFileName = await downloadTafiHoitfPdf(
				preparationItems,
				branchName,
				hoitfNumber,
				undefined,
				branchAdminFor(branchAdminRows, branchName)
			)
		} catch (downloadError) {
			hoitfDownloadError = downloadError instanceof Error
				? downloadError.message
				: 'Unable to prepare the HOITF PDF.'
		}

		setIsCompletingPreparation(false)
		setPreparationId('')
		setPreparationHoitfNumber('')
		setPreparationItems([])
		setRequests((current) => current.map((request) => deliveredRequestIds.has(request.request_id)
			? {
				...request,
				status: 'delivered',
				quantity_delivered: request.quantity_requested
			}
			: request))
		const refreshError = await loadRequests()
		const hoitfRefreshError = await refreshHoitfNumbering()
		setActiveTab('deliver')
		const followUpErrors = [
			refreshError && `The request list could not be refreshed: ${refreshError.message}`,
			hoitfRefreshError && `The HOITF number list could not be refreshed: ${hoitfRefreshError.message}`,
			hoitfDownloadError && `The HOITF PDF could not be downloaded: ${hoitfDownloadError}`
		].filter(Boolean)
		setErrorMessage(followUpErrors.join(' '))
		setNotice(
			`Prepared quantities were deducted from TAFI barcode stock and marked delivered. ${
				hoitfFileName ? `Downloaded ${hoitfFileName}.` : ''
			}`
		)
	}

	const handleDownloadPreparedHoitf = async () => {
		if (!preparationId || !activePreparationRequests.length || !preparationItems.length
			|| isDownloadingHoitf || isLoadingPreparationItems || isCompletingPreparation
			|| isResettingPreparation) return

		setIsDownloadingHoitf(true)
		setErrorMessage('')
		setNotice('')
		try {
			const hoitfNumber = preparationHoitfNumber
				|| await ensurePreparationHoitfNumber(preparationId)
			if (!hoitfNumber) return
			const branchName = activePreparationRequests[0]?.branch_name
			const fileName = await downloadTafiHoitfPdf(
				preparationItems,
				branchName,
				hoitfNumber,
				undefined,
				branchAdminFor(branchAdminRows, branchName)
			)
			setNotice(isPreparationComplete
				? `Downloaded ${fileName}. This file is a preview; click Mark Delivered separately to deduct barcode stock.`
				: `Downloaded ${fileName} as a partial preview. It includes only prepared items; unprepared requests are not included. Prepare all requested quantities before marking delivered.`)
		} catch (downloadError) {
			setErrorMessage(downloadError instanceof Error
				? downloadError.message
				: 'Unable to prepare the HOITF PDF.')
		} finally {
			setIsDownloadingHoitf(false)
		}
	}

	const refreshAfterHoitfEdit = async () => {
		await Promise.all([refreshHoitfNumbering(), loadRequests(), loadHoitfBarcodeOptions()])
	}

	const openDirectHoitf = () => {
		setIsDirectHoitfOpen(true)
		setNotice('')
		void loadHoitfBarcodeOptions()
	}
	const handleDirectHoitfSaved = async ({ hoitfNumber, branchName, itemCount }) => {
		await refreshAfterHoitfEdit()
		setIsDirectHoitfOpen(false)
		setNotice(`HOITF ${hoitfNumber} saved for ${branchName} with ${itemCount}. TAFI stock and the branch's inventory are updated.`)
		setActiveTab('transform')
		setViewingHoitfNumber(hoitfNumber)
	}
	const directHoitfButton = (
		<button data-write type="button" className="accountant-inventory-add-toggle" onClick={openDirectHoitf}>
			<FilePlus2 size={15} aria-hidden="true" />
			HOITF without request
		</button>
	)

	// Returns an error message for the form, or null when added.
	const handleAddHoitfDeliveredItem = async (record, { barcode, quantity, note, option }) => {
		const accepted = await confirm({
			title: `Add to HOITF ${record.hoitfNumber}?`,
			message: `${quantity} ${option.unit_of_measure} of ${option.stock_no} · ${option.item_description} will be taken out of TAFI stock and added to ${record.branchName}'s inventory as received.`,
			confirmLabel: 'Add to HOITF'
		})
		if (!accepted) return null
		setIsSavingHoitfItem(true)
		setErrorMessage('')
		setNotice('')
		const { error } = await addTafiAdminHoitfDeliveredItem(sessionToken, {
			preparationId: record.preparationId, barcode, quantity, note
		})
		if (error) {
			setIsSavingHoitfItem(false)
			return error.message
		}
		await refreshAfterHoitfEdit()
		setIsSavingHoitfItem(false)
		setNotice(`${option.stock_no} added to HOITF ${record.hoitfNumber}. TAFI stock and ${record.branchName}'s inventory are updated.`)
		return null
	}

	const handleRemoveHoitfAddedItem = async (record, item) => {
		const accepted = await confirm({
			title: `Remove ${item.stock_no} from HOITF ${record.hoitfNumber}?`,
			message: `${formatQuantity(item.quantity)} ${item.unit_of_measure} go back to TAFI stock and come off ${record.branchName}'s inventory.`,
			confirmLabel: 'Remove line'
		})
		if (!accepted) return
		setRemovingHoitfItemId(item.item_id)
		setErrorMessage('')
		setNotice('')
		const { error } = await removeTafiAdminHoitfAddedItem(sessionToken, item.item_id)
		if (error) {
			setRemovingHoitfItemId('')
			setErrorMessage(error.message)
			return
		}
		await refreshAfterHoitfEdit()
		setRemovingHoitfItemId('')
		setNotice(`${item.stock_no} removed from HOITF ${record.hoitfNumber}.`)
	}

	const handleDownloadHoitfRecord = async (record) => {
		if (!record.items.length || downloadingHoitfRecordId) return

		setDownloadingHoitfRecordId(record.preparationId)
		setErrorMessage('')
		setNotice('')
		try {
			const fileName = await downloadTafiHoitfPdf(
				record.items,
				record.branchName,
				record.hoitfNumber,
				record.assignedAt,
				branchAdminFor(branchAdminRows, record.branchName)
			)
			setNotice(`Downloaded ${fileName}.`)
		} catch (downloadError) {
			setErrorMessage(downloadError instanceof Error
				? downloadError.message
				: 'Unable to prepare the HOITF PDF.')
		} finally {
			setDownloadingHoitfRecordId('')
		}
	}

	const handleDownloadRequest = async (batch, format) => {
		if (downloadingRequest) return
		setDownloadingRequest({ key: batch.key, format })
		setErrorMessage('')
		setNotice('')

		try {
			const fileName = await downloadTafiAdminStockRequestPdf(
				batch.items.map((request) => ({
					stockNo: request.stock_no,
					description: request.item_description,
					unit: request.unit_of_measure,
					quantityRequested: Number(request.quantity_requested_base ?? request.quantity_requested),
					quantityBuffer: Number(request.quantity_buffer ?? 0),
					quantityTotal: Number(request.quantity_requested),
					currentStock: request.branch_current_stock
				})),
				batch.branchName,
				batch.createdAt,
				branchAdminFor(branchAdminRows, batch.branchName)
			)
			setNotice(`Downloaded ${fileName}.`)
		} catch (error) {
			setErrorMessage(
				error instanceof Error ? error.message : 'Unable to prepare the requisition form.'
			)
		} finally {
			setDownloadingRequest(null)
		}
	}

	return (
		<section className="accountant-inventory-section">
			{isDirectHoitfOpen && (
				<TafiDirectHoitfForm
					sessionToken={sessionToken}
					barcodeOptions={hoitfBarcodeOptions}
					stockAgeUnknown={hoitfStockAgeUnknown}
					isLoadingBarcodes={isLoadingHoitfBarcodes}
					requests={requests}
					nextNumber={nextHoitfNumber}
					onClose={() => setIsDirectHoitfOpen(false)}
					onSaved={handleDirectHoitfSaved}
				/>
			)}
			<div className="accountant-inventory-tabs" role="tablist" aria-label="Stock orders">
				<button
					data-part="stock-requests#calendar"
					type="button"
					id="tafi-stock-calendar-tab"
					className={`accountant-inventory-tab${activeTab === 'calendar' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'calendar'}
					aria-controls="tafi-stock-calendar-panel"
					onClick={() => setActiveTab('calendar')}
				>
					Overview
				</button>
				<button
					data-part="stock-requests#requests"
					type="button"
					id="tafi-stock-requests-tab"
					className={`accountant-inventory-tab${activeTab === 'requests' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'requests'}
					aria-controls="tafi-stock-requests-panel"
					onClick={() => setActiveTab('requests')}
				>
					Stock Requests
				</button>
				<button
					data-part="stock-requests#review"
					type="button"
					id="tafi-stock-review-tab"
					className={`accountant-inventory-tab${activeTab === 'review' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'review'}
					aria-controls="tafi-stock-review-panel"
					onClick={() => setActiveTab('review')}
				>
					Review Requests ({reviewLineCount})
				</button>
				<button
					data-part="stock-requests#deliver"
					type="button"
					id="tafi-stock-deliver-tab"
					className={`accountant-inventory-tab${activeTab === 'deliver' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'deliver'}
					aria-controls="tafi-stock-deliver-panel"
					onClick={() => setActiveTab('deliver')}
				>
					Purchase Order Request Form ({approvedRequests.length})
				</button>
				<button
					data-part="stock-requests#transform"
					type="button"
					id="tafi-stock-transform-tab"
					className={`accountant-inventory-tab${activeTab === 'transform' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'transform'}
					aria-controls="tafi-stock-transform-panel"
					onClick={() => setActiveTab('transform')}
				>
					Inventory Transfer Form
				</button>
				<button
					data-part="stock-requests#missing"
					type="button"
					id="tafi-stock-missing-tab"
					className={`accountant-inventory-tab${activeTab === 'missing' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'missing'}
					aria-controls="tafi-stock-missing-panel"
					onClick={() => setActiveTab('missing')}
				>
					Missing Items ({openDiscrepancies.length})
				</button>
			</div>

			<div
				id="tafi-stock-requests-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-requests-tab"
				hidden={activeTab !== 'requests'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Branch stock requests</h2>
						<p>{filteredRequestGroups.length} orders · {filteredRequests.length} items</p>
					</div>
					<div className="flex flex-wrap gap-2">
						{directHoitfButton}
						<button
							type="button"
							className="accountant-inventory-add-toggle"
							onClick={loadRequests}
							disabled={isLoading}
						>
							<RefreshCw size={16} aria-hidden="true" />
							{isLoading ? 'Refreshing...' : 'Refresh'}
						</button>
					</div>
				</div>
				{errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}
				{notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}
				{!isLoading && requests.length > 0 && (
					<div className="tafi-stock-inventory-filters">
						<label>
							<span>Branch</span>
							<select value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}>
								<option value="" disabled>Select a branch</option>
								{branches.map((branch) => (
									<option key={branch} value={branch}>{branch}</option>
								))}
							</select>
						</label>
						<label className="tafi-stock-request-month-filter">
							<span>Filter by month</span>
							<input
								type="month"
								value={selectedMonth}
								onChange={(event) => setSelectedMonth(event.target.value)}
							/>
						</label>
					</div>
				)}
				{isLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading stock requests...</p>
				) : filteredRequests.length ? (
					<div className="tafi-stock-delivery-orders">
						{filteredRequestsByDate.map((dateGroup) => (
							<section className="tafi-stock-delivery-date-group" key={dateGroup.dateKey}>
								<h3 className="tafi-stock-delivery-date-heading">
									Request date: {requestDateLabelFormatter.format(
										new Date(`${dateGroup.dateKey}T12:00:00+08:00`)
									)}
								</h3>
								<div className="accountant-inventory-table-wrap">
									<table className="accountant-inventory-table">
										<thead>
											<tr>
												<th scope="col">Stock no.</th>
												<th scope="col">Description</th>
												<th scope="col">Unit</th>
												<th scope="col">Branch asked for</th>
												<th scope="col">Approved</th>
												<th scope="col">Branch current stock</th>
												<th scope="col">Quantity delivered</th>
												<th scope="col">Quantity received</th>
												<th scope="col">Status</th>
												<th scope="col">Notes</th>
											</tr>
										</thead>
										<tbody>
											{dateGroup.items.map((request) => {
												const approved = ['pending', 'rejected'].includes(request.status) ? null : request.quantity_requested
												return (
													<tr key={request.request_id}>
														<td>{request.stock_no}</td>
														<td>{request.item_description}</td>
														<td>{request.unit_of_measure}</td>
														<td>{formatQuantity(request.quantity_branch_requested ?? request.quantity_requested)}</td>
														<td className={approved !== null && Number(approved) !== Number(request.quantity_branch_requested) ? 'stock-flow-changed' : undefined}>
															{formatQuantity(approved)}
														</td>
														<td>{request.branch_current_stock ?? '—'}</td>
														<td>{request.quantity_delivered ?? '—'}</td>
														<td>{request.quantity_received ?? '—'}</td>
														<td>
															<StatusBadge row={request} />
															{renderHoitfLink(request.hoitf_number, 'stock-flow-sub')}
														</td>
														<td className="stock-flow-notes">
															{request.review_note && <span><b>Review:</b> {request.review_note}</span>}
															{request.receipt_note && <span><b>Branch:</b> {request.receipt_note}</span>}
															{request.discrepancy_resolution_note && <span><b>Decision:</b> {request.discrepancy_resolution_note}</span>}
															{!request.review_note && !request.receipt_note && !request.discrepancy_resolution_note && '—'}
														</td>
													</tr>
												)
											})}
										</tbody>
									</table>
								</div>
							</section>
						))}
					</div>
				) : errorMessage ? null : (
					<p className="accountant-inventory-empty">
						{requests.length
							? branchFilter
								? 'No stock requests match those filters.'
								: 'Select a branch to view stock requests.'
							: 'No branch stock requests have been submitted yet.'}
					</p>
				)}
			</div>

			<div
				id="tafi-stock-review-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-review-tab"
				hidden={activeTab !== 'review'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Review branch requests</h2>
						<p>All items go to the preparation (Purchase Order Request Form) when you save. Change the quantity if needed. Click Reject on an item, with a reason for the branch, to leave it out.</p>
					</div>
					<button type="button" className="accountant-inventory-add-toggle" onClick={loadRequests} disabled={isLoading}>
						<RefreshCw size={16} aria-hidden="true" />
						{isLoading ? 'Refreshing...' : 'Refresh'}
					</button>
				</div>
				{errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}
				{notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}
				{isLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading requests...</p>
				) : reviewBatches.length ? (
					reviewBatches.map((batch) => (
						<section className="tafi-stock-delivery-date-group" key={batch.key}>
							<h3 className="tafi-stock-delivery-date-heading">
								Request date: {requestDateLabelFormatter.format(new Date(`${batch.dateKey}T12:00:00+08:00`))}
							</h3>
							<ReviewBatchCard
								batch={batch}
								saving={savingReviewKey === batch.key}
								deleting={deletingReviewKey === batch.key}
								disabled={Boolean(savingReviewKey || deletingReviewKey)}
								onSave={handleSaveReview}
								onDelete={handleDeleteRequest}
								downloadingFormat={downloadingRequest?.key === batch.key ? downloadingRequest.format : ''}
								downloadDisabled={Boolean(downloadingRequest)}
								onDownload={handleDownloadRequest}
							/>
						</section>
					))
				) : (
					<p className="accountant-inventory-empty">No branch requests are waiting for review.</p>
				)}
			</div>

			<div
				id="tafi-stock-calendar-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-calendar-tab"
				hidden={activeTab !== 'calendar'}
			>
				{activeTab === 'calendar' && (
					<>
						<div className="accountant-inventory-list-heading">
							<div>
								<h2>Overview</h2>
								<p>What is waiting now, and what was delivered to each branch by day.</p>
							</div>
							{directHoitfButton}
						</div>
						{errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}
						<div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
							{[
								['review', 'Items to review', reviewLineCount],
								['deliver', 'Approved items to prepare', approvedRequests.length],
								['deliver', 'Orders being prepared', preparingDeliveryBatches.length],
								['missing', 'Missing items reported', openDiscrepancies.length]
							].map(([tab, label, count]) => (
								<button
									key={label}
									type="button"
									onClick={() => setActiveTab(tab)}
									className={`rounded-xl p-4 text-left ring-1 transition ${count > 0 && !isLoading ? 'bg-gold-50 ring-gold-300 hover:bg-gold-100' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}
								>
									<span className="block text-2xl font-semibold tabular-nums text-slate-900">{isLoading ? '…' : count}</span>
									<span className="mt-0.5 block text-sm text-slate-600">{label}</span>
								</button>
							))}
						</div>
						<TafiDeliveryCalendar sessionToken={sessionToken} canEditDate={role === 'super_admin'} />
					</>
				)}
			</div>

			<div
				id="tafi-stock-missing-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-missing-tab"
				hidden={activeTab !== 'missing'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Missing items reported by branches</h2>
						<p>The branch counted fewer than the HOITF says. Re-deliver the missing quantity, or write it off with a reason.</p>
					</div>
					<button type="button" className="accountant-inventory-add-toggle" onClick={loadRequests} disabled={isLoading}>
						<RefreshCw size={16} aria-hidden="true" />
						{isLoading ? 'Refreshing...' : 'Refresh'}
					</button>
				</div>
				{errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}
				{notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}
				{isLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading reports...</p>
				) : openDiscrepancies.length ? (
					<div className="accountant-inventory-table-wrap">
						<table className="accountant-inventory-table">
							<thead>
								<tr>
									<th scope="col">Branch</th>
									<th scope="col">HOITF No.</th>
									<th scope="col">Item</th>
									<th scope="col">Delivered</th>
									<th scope="col">Received</th>
									<th scope="col">Missing</th>
									<th scope="col">Branch note</th>
									<th scope="col">Reported</th>
									<th data-write scope="col">Decision</th>
								</tr>
							</thead>
							<tbody>
								{openDiscrepancies.map((request) => {
									const isWritingOff = writeOffDraft.requestId === request.request_id
									const isBusy = resolvingRequestId === request.request_id
									return (
										<tr key={request.request_id} className="stock-flow-row-short">
											<td>{request.branch_name}</td>
											<td>{renderHoitfLink(request.hoitf_number) ?? '—'}</td>
											<td>
												{request.item_description}
												<small className="stock-flow-sub">{request.stock_no} · {request.unit_of_measure}</small>
											</td>
											<td>{formatQuantity(request.quantity_delivered)}</td>
											<td>{formatQuantity(request.quantity_received)}</td>
											<td><strong className="stock-flow-missing">{formatQuantity(missingQuantity(request))}</strong></td>
											<td>{request.receipt_note || '—'}</td>
											<td>{request.received_at ? new Date(request.received_at).toLocaleString() : '—'}</td>
											<td data-write>
												{isWritingOff ? (
													<form
														className="stock-flow-review-actions"
														onSubmit={(event) => {
															event.preventDefault()
															handleResolveDiscrepancy(request, 'write_off', writeOffDraft.note)
														}}
													>
														<input
															type="text"
															className="stock-flow-note-input"
															placeholder="Reason (required)"
															aria-label={`Reason for writing off ${request.item_description}`}
															autoFocus
															value={writeOffDraft.note}
															disabled={isBusy}
															onChange={(event) => setWriteOffDraft({ requestId: request.request_id, note: event.target.value })}
														/>
														<button type="submit" className="stock-flow-review-toggle reject" aria-pressed="true" disabled={isBusy || !writeOffDraft.note.trim()}>
															{isBusy ? 'Saving…' : 'Write off'}
														</button>
														<button type="button" className="stock-flow-review-toggle" disabled={isBusy} onClick={() => setWriteOffDraft({ requestId: '', note: '' })}>
															Cancel
														</button>
													</form>
												) : (
													<div className="stock-flow-review-actions">
														<button
															type="button"
															className="stock-flow-review-toggle approve"
															aria-pressed="true"
															disabled={Boolean(resolvingRequestId)}
															onClick={() => handleResolveDiscrepancy(request, 'redeliver')}
														>
															{isBusy ? 'Saving…' : 'Re-deliver'}
														</button>
														<button
															type="button"
															className="stock-flow-review-toggle"
															disabled={Boolean(resolvingRequestId)}
															onClick={() => setWriteOffDraft({ requestId: request.request_id, note: '' })}
														>
															Write off
														</button>
													</div>
												)}
											</td>
										</tr>
									)
								})}
							</tbody>
						</table>
					</div>
				) : (
					<p className="accountant-inventory-empty">No open missing-item reports.</p>
				)}

				{resolvedDiscrepancies.length > 0 && (
					<>
						<h3>Decided</h3>
						<div className="accountant-inventory-table-wrap">
							<table className="accountant-inventory-table">
								<thead>
									<tr>
										<th scope="col">Branch</th>
										<th scope="col">HOITF No.</th>
										<th scope="col">Item</th>
										<th scope="col">Missing</th>
										<th scope="col">Decision</th>
										<th scope="col">Note</th>
										<th scope="col">Decided on</th>
									</tr>
								</thead>
								<tbody>
									{resolvedDiscrepancies.map((request) => (
										<tr key={request.request_id}>
											<td>{request.branch_name}</td>
											<td>{renderHoitfLink(request.hoitf_number) ?? '—'}</td>
											<td>{request.item_description}</td>
											<td>{formatQuantity(missingQuantity(request))}</td>
											<td><StatusBadge row={request} /></td>
											<td>{request.discrepancy_resolution_note || '—'}</td>
											<td>{new Date(request.discrepancy_resolved_at).toLocaleString()}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</>
				)}
			</div>

			<div
				id="tafi-stock-deliver-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-deliver-tab"
				hidden={activeTab !== 'deliver'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Approved orders ready for preparation</h2>
						<p>Scan out the approved TAFI items for each branch and date, then mark them delivered. New requests must be reviewed first.</p>
					</div>
					<button
						type="button"
						className="accountant-inventory-add-toggle"
						onClick={loadRequests}
						disabled={isLoading}
					>
						<RefreshCw size={16} aria-hidden="true" />
						{isLoading ? 'Refreshing...' : 'Refresh'}
					</button>
				</div>
				{errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}
				{notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}
				{isLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading delivery orders...</p>
				) : (
					<>
						{pendingDeliveryDates.map((dateGroup) => (
							<section className="tafi-stock-delivery-date-group" key={dateGroup.dateKey}>
								<h3 className="tafi-stock-delivery-date-heading">
									Request date: {requestDateLabelFormatter.format(
										new Date(`${dateGroup.dateKey}T12:00:00+08:00`)
									)}
								</h3>
								{dateGroup.batches.map((batch) => (
									<section
										className="accountant-inventory-panel tafi-stock-delivery-branch"
										key={batch.key}
									>
										<div className="accountant-inventory-list-heading">
											<div>
												<h3>Branch: {batch.branchName}</h3>
												<p>{batch.items.length} requested item lines</p>
											</div>
										</div>
										<div className="accountant-inventory-table-wrap">
											<table className="accountant-inventory-table">
												<thead>
													<tr>
														<th scope="col">Stock no.</th>
														<th scope="col">Description</th>
														<th scope="col">Unit</th>
														<th scope="col">Requested</th>
														<th scope="col">Buffer</th>
														<th scope="col">Total</th>
														<th scope="col">Branch current stock</th>
														<th scope="col">TAFI available</th>
													</tr>
												</thead>
												<tbody>
													{batch.items.map((request) => (
														<tr key={request.request_id}>
															<td>{request.stock_no}</td>
															<td>{request.item_description}</td>
															<td>{request.unit_of_measure}</td>
															<td>{request.quantity_requested_base ?? request.quantity_requested}</td>
															<td>{request.quantity_buffer ?? 0}</td>
															<td>{request.quantity_requested}</td>
															<td>{request.branch_current_stock ?? '—'}</td>
															<td>{request.current_available}</td>
														</tr>
													))}
												</tbody>
											</table>
										</div>
										<div className="tafi-stock-inventory-actions">
											<button
												type="button"
												className="accountant-inventory-add-toggle"
												disabled={Boolean(downloadingRequest)}
												onClick={() => handleDownloadRequest(batch, 'pdf')}
											>
												<Download size={16} aria-hidden="true" />
												{downloadingRequest?.key === batch.key && downloadingRequest.format === 'pdf' ? 'Preparing PDF...' : 'Download PDF'}
											</button>
											<button data-write
												type="button"
												className="accountant-inventory-add-toggle"
												disabled={Boolean(preparingBatchKey || returningKey)}
												onClick={() => handleBackToReview(batch)}
											>
												<Undo2 size={16} aria-hidden="true" />
												{returningKey === batch.key ? 'Sending back...' : 'Back to review'}
											</button>
											<button data-write
												type="button"
												className="accountant-inventory-submit"
												disabled={Boolean(preparingBatchKey || returningKey)}
												onClick={() => handleStartPreparation(batch)}
											>
												{preparingBatchKey === batch.key ? 'Starting preparation...' : 'Preparing'}
											</button>
										</div>
									</section>
								))}
							</section>
						))}

						{preparingDeliveryBatches.length > 0 && (
							<section className="tafi-stock-preparing-orders">
								<h3>Preparation in progress</h3>
								{preparingDeliveryBatches.map((batch) => (
									<section
										className="accountant-inventory-panel tafi-stock-delivery-branch"
										key={batch.key}
									>
										<div className="accountant-inventory-list-heading">
											<div>
												<h3>Branch: {batch.branchName}</h3>
												<p>
													Request date: {requestDateLabelFormatter.format(
														new Date(`${batch.dateKey}T12:00:00+08:00`)
													)}
												</p>
											</div>
										</div>
										<div className="tafi-stock-inventory-actions">
											<button data-write
												type="button"
												className="accountant-inventory-add-toggle"
												onClick={() => handleBackToReview(batch)}
												disabled={!batch.preparationId || Boolean(returningKey)}
											>
												<Undo2 size={16} aria-hidden="true" />
												{returningKey === batch.key ? 'Sending back...' : 'Cancel, back to review'}
											</button>
											<button data-write
												type="button"
												className="accountant-inventory-submit"
												onClick={() => openPreparation(batch.preparationId)}
												disabled={!batch.preparationId || Boolean(returningKey)}
											>
												Continue preparing
											</button>
										</div>
									</section>
								))}
							</section>
						)}

						{!pendingDeliveryDates.length && !preparingDeliveryBatches.length && (
							<p className="accountant-inventory-empty">
								No approved orders are waiting for preparation.
							</p>
						)}
					</>
				)}
			</div>

			<div
				id="tafi-stock-transform-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-transform-tab"
				hidden={activeTab !== 'transform'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Inventory Transform Form</h2>
						<p>Scan the requested barcode items, enter prepared quantities, and confirm unit prices if needed.</p>
					</div>
					{directHoitfButton}
				</div>
				<section className="tafi-stock-hoitf-number-section">
					<div className="accountant-inventory-list-heading">
						<div>
							<h3>HOITF No.</h3>
							<p>
								Next No.: {isLoadingHoitfNumbers
									? 'Loading...'
									: nextHoitfNumber || 'Not set'}
							</p>
							<p>New preparations receive this number automatically.</p>
						</div>
						<button data-write
							type="button"
							className={`accountant-inventory-add-toggle${isHoitfNumberFormOpen ? ' open' : ''}`}
							onClick={() => {
								setIsHoitfNumberFormOpen(true)
								setNextHoitfNumberDraft(nextHoitfNumber)
								setHoitfNumberError('')
							}}
							aria-expanded={isHoitfNumberFormOpen}
							aria-controls="tafi-hoitf-number-form"
							disabled={isSavingHoitfNumber || isLoadingHoitfNumbers}
						>
							Set Next No.
						</button>
					</div>
					{isHoitfNumberFormOpen && (
						<FormModal
							title="Set the next HOITF No."
							subtitle="The next Inventory Transfer Form gets this number, in the format year-number (e.g. 2026-40)."
							icon={Hash}
							size="sm"
							busy={isSavingHoitfNumber}
							onClose={() => setIsHoitfNumberFormOpen(false)}
						>
						<form
							id="tafi-hoitf-number-form"
							className="tafi-stock-hoitf-number-form"
							onSubmit={handleSetNextHoitfNumber}
						>
							{hoitfNumberError && <p className="accountant-inventory-error" role="alert">{hoitfNumberError}</p>}
							<label htmlFor="tafi-next-hoitf-number">
								<span>Next HOITF No.</span>
								<input
									id="tafi-next-hoitf-number"
									type="text"
									inputMode="numeric"
									pattern="[0-9]{4}-[0-9]+"
									placeholder="2026-40"
									value={nextHoitfNumberDraft}
									onChange={(event) => setNextHoitfNumberDraft(event.target.value)}
									required
								/>
							</label>
							<div className="fm-actions">
								<button type="button" onClick={() => setIsHoitfNumberFormOpen(false)} disabled={isSavingHoitfNumber}>Cancel</button>
								<button
									type="submit"
									className="accountant-inventory-submit"
									disabled={isSavingHoitfNumber}
								>
									{isSavingHoitfNumber ? 'Saving...' : 'Save next No.'}
								</button>
							</div>
						</form>
						</FormModal>
					)}
					{viewingHoitfRecord && (
						<TafiHoitfView
							record={viewingHoitfRecord}
							onClose={() => setViewingHoitfNumber('')}
							onDownloadPdf={() => handleDownloadHoitfRecord(viewingHoitfRecord)}
							isDownloading={downloadingHoitfRecordId === viewingHoitfRecord.preparationId}
							onAddItem={viewOnly ? undefined : (values) => handleAddHoitfDeliveredItem(viewingHoitfRecord, values)}
							onRemoveItem={(item) => handleRemoveHoitfAddedItem(viewingHoitfRecord, item)}
							onStartAdd={loadHoitfBarcodeOptions}
							barcodeOptions={hoitfBarcodeOptions}
							isLoadingBarcodes={isLoadingHoitfBarcodes}
							isSavingItem={isSavingHoitfItem}
							removingItemId={removingHoitfItemId}
						/>
					)}
					{hoitfNumberError && !isHoitfNumberFormOpen && (
						<p className="accountant-inventory-error" role="alert">{hoitfNumberError}</p>
					)}
					{isLoadingHoitfNumbers ? (
						<p className="accountant-inventory-empty" role="status">Loading HOITF numbers...</p>
					) : hoitfRecords.length ? (
						<div className="accountant-inventory-table-wrap">
							<table className="accountant-inventory-table">
								<thead>
									<tr>
										<th scope="col">HOITF No.</th>
										<th scope="col">Date</th>
										<th scope="col">Branch</th>
										<th scope="col">Status</th>
										<th scope="col">File</th>
									</tr>
								</thead>
								<tbody>
									{hoitfRecords.map((record) => {
										const assignedDate = new Date(record.assignedAt)
										const assignedDateLabel = Number.isNaN(assignedDate.getTime())
											? 'Date unavailable'
											: requestDateLabelFormatter.format(assignedDate)
										return (
											<tr key={record.preparationId}>
												<td>{record.hoitfNumber.replace('-', ' - ')}</td>
												<td>{assignedDateLabel}</td>
												<td>{record.branchName}</td>
												<td>
													{record.status === 'delivered' ? 'Delivered' : 'In progress'}
													{record.withoutRequest && <small className="block">No branch request</small>}
												</td>
												<td className="tafi-hoitf-actions">
													<button
														type="button"
														className="accountant-inventory-add-toggle"
														onClick={() => setViewingHoitfNumber(record.hoitfNumber)}
													>
														<Eye size={15} aria-hidden="true" />
														View
													</button>
													<button
														type="button"
														className="accountant-inventory-add-toggle"
														onClick={() => handleDownloadHoitfRecord(record)}
														disabled={!record.items.length || Boolean(downloadingHoitfRecordId)}
													>
														<Printer size={15} aria-hidden="true" />
														{downloadingHoitfRecordId === record.preparationId
															? 'Preparing PDF...'
															: 'Print PDF'}
													</button>
												</td>
											</tr>
										)
									})}
								</tbody>
							</table>
						</div>
					) : (
						<p className="accountant-inventory-empty">No HOITF numbers have been assigned yet.</p>
					)}
				</section>
				{errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}
				{notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}

				{!preparationId ? null : activePreparationRequests.length ? (
					<>
						<div className="accountant-inventory-panel tafi-stock-preparation-card">
							<div className="accountant-inventory-list-heading">
								<div>
									<h3>Preparing for {activePreparationRequests[0].branch_name}</h3>
									<p>
										Request date: {requestDateLabelFormatter.format(
											new Date(`${getRequestDateKey(activePreparationRequests[0].created_at)}T12:00:00+08:00`)
										)}
									</p>
									<p>HOITF No.: {preparationHoitfNumber || 'Loading...'}</p>
								</div>
								<button
									type="button"
									className="accountant-inventory-add-toggle"
									onClick={() => {
										setEditingRequestedStockInventoryId('')
										setRequestedQuantityDraft('')
										setIsAddPreparationItemFormOpen(false)
										setPreparationId('')
										setPreparationHoitfNumber('')
									}}
									disabled={isLoadingAddableStockItems || isAddingPreparationItem
										|| isUpdatingRequestedQuantity}
								>
									Close
								</button>
							</div>

							<div className="accountant-inventory-list-heading">
								<h3>Requested quantities</h3>
								<div className="tafi-stock-preparation-header-actions">
									<button
										type="button"
										className="accountant-inventory-add-toggle"
										onClick={isAddPreparationItemFormOpen
											? () => setIsAddPreparationItemFormOpen(false)
											: handleOpenAddPreparationItemForm}
										disabled={isLoadingPreparationItems || isAddingPreparationItem
											|| isAutoPreparing || isUpdatingRequestedQuantity
											|| Boolean(editingRequestedStockInventoryId)
											|| isLookingUpBarcode || isSavingPreparedItem
											|| isCompletingPreparation || isResettingPreparation
											|| Boolean(removingPreparationItemId) || Boolean(scannedBarcodeItem)}
									>
										<Plus size={16} aria-hidden="true" />
										{isAddPreparationItemFormOpen ? 'Cancel' : 'Add item'}
									</button>
									<button
										type="button"
										className="accountant-inventory-submit"
										onClick={openAutoPrepareDialog}
										disabled={isAutoPreparing || isLoadingPreparationItems || isSavingPreparedItem
											|| isUpdatingRequestedQuantity || Boolean(editingRequestedStockInventoryId)
											|| isLookingUpBarcode || isCompletingPreparation || isResettingPreparation
											|| Boolean(removingPreparationItemId) || isAddPreparationItemFormOpen
											|| !activePreparationRequests.length}
									>
										{isAutoPreparing ? 'Auto-preparing...' : 'Auto-prepare from barcode inventory'}
									</button>
								</div>
							</div>
							<p className="accountant-inventory-field-note">
								Automatically fill the remaining requested quantities using available barcode stock and its saved unit prices. This does not deduct stock until you click Mark Delivered.
							</p>
							<p className="accountant-inventory-field-note">
								Requested quantities can be edited before a barcode is scanned for that item. After scanning, the quantity is locked.
							</p>
							{isAddPreparationItemFormOpen && (
								<div className="tafi-stock-preparation-add-item">
									<h4>Add an item to this branch request</h4>
									<p className="accountant-inventory-field-note">
										The new item will be included in this preparation and its delivery records.
									</p>
									{isLoadingAddableStockItems ? (
										<p className="accountant-inventory-empty" role="status">Loading TAFI stock items...</p>
									) : addableStockItems.length ? (
										<>
											<label className="tafi-stock-preparation-item-search">
												<span>Search stock items</span>
												<input
													type="search"
													value={addPreparationStockSearch}
													onChange={handleAddPreparationStockSearch}
													placeholder="Stock no., description, unit, or category"
													disabled={isAddingPreparationItem}
												/>
											</label>
											{addablePreparationStockItems.length ? (
												<form
													className="accountant-inventory-form tafi-stock-preparation-item-form fm-theme fm-card"
													onSubmit={handleAddPreparationItem}
												>
													<label>
														<span>Stock item</span>
														<select
															value={addPreparationStockInventoryId}
															onChange={(event) => setAddPreparationStockInventoryId(event.target.value)}
															disabled={isAddingPreparationItem}
															required
														>
															{addablePreparationStockItems.map((item) => (
																<option
																	key={item.stock_inventory_id}
																	value={item.stock_inventory_id}
																>
																	{item.stock_no} · {item.item_description} · Available: {item.available}
																</option>
															))}
														</select>
													</label>
													<label>
														<span>Requested quantity</span>
														<input
															type="number"
															min="1"
															max="99999999999"
															step="1"
															value={addPreparationQuantity}
															onChange={(event) => setAddPreparationQuantity(event.target.value)}
															disabled={isAddingPreparationItem}
															required
														/>
													</label>
													<button
														type="submit"
														className="accountant-inventory-submit"
														disabled={isAddingPreparationItem || !addPreparationStockInventoryId}
													>
														{isAddingPreparationItem ? 'Adding item...' : 'Add to request'}
													</button>
												</form>
											) : (
												<p className="accountant-inventory-empty">
													{addPreparationStockSearch.trim()
														? 'No stock items match your search.'
														: 'All TAFI stock items are already in this preparation.'}
												</p>
											)}
										</>
									) : (
										<p className="accountant-inventory-empty">
											{addableStockItems.length
												? 'All TAFI stock items are already in this preparation.'
												: 'No TAFI stock items are available to add.'}
										</p>
									)}
								</div>
							)}
							{shortItemCount > 0 && (
								<p className="tafi-stock-preparation-short-note" role="status">
									{shortItemCount === 1
										? '1 item does not have enough stock at TAFI. It is red in the list below.'
										: `${shortItemCount} items do not have enough stock at TAFI. They are red in the list below.`}
								</p>
							)}
							<div className="accountant-inventory-table-wrap">
								<table className="accountant-inventory-table">
									<thead>
										<tr>
											<th scope="col">Stock no.</th>
											<th scope="col">Description</th>
											<th scope="col">Unit</th>
											<th scope="col">Requested</th>
											<th scope="col">Stock at TAFI</th>
											<th scope="col">Prepared</th>
											<th scope="col">Remaining</th>
										</tr>
									</thead>
									<tbody>
										{requiredPreparationByStock.map((item) => {
											const canEditRequestedQuantity = item.prepared === 0
												&& scannedBarcodeItem?.stock_inventory_id !== item.stockInventoryId
												&& !isLoadingPreparationItems
												&& !isLoading
												&& !isUpdatingRequestedQuantity
												&& (!editingRequestedStockInventoryId
													|| editingRequestedStockInventoryId === item.stockInventoryId)
												&& !isAutoPreparing
												&& !isSavingPreparedItem
												&& !isLookingUpBarcode
												&& !isCompletingPreparation
												&& !isResettingPreparation
												&& !removingPreparationItemId
												&& !isAddPreparationItemFormOpen
												&& !isAddingPreparationItem
											return (
											<tr
												key={item.stockInventoryId}
												className={item.short > 0
													? 'tafi-stock-preparation-row-short'
													: canEditRequestedQuantity
														? 'tafi-stock-preparation-row-editable'
														: undefined}
											>
												<td>{item.stockNo}</td>
												<td>{item.description}</td>
												<td>{item.unit}</td>
												<td>
													{editingRequestedStockInventoryId === item.stockInventoryId ? (
														<form
															className="tafi-stock-preparation-quantity-editor"
															onSubmit={(event) => handleSaveRequestedQuantity(event, item)}
														>
															<input
																type="number"
																min={item.minimumRequested}
																max="99999999999"
																step="1"
																value={requestedQuantityDraft}
																onChange={(event) => setRequestedQuantityDraft(event.target.value)}
																aria-label={`Requested quantity for ${item.stockNo}`}
																disabled={isUpdatingRequestedQuantity}
																autoFocus
																required
															/>
															<button
																type="submit"
																className="tafi-barcode-price-action"
																aria-label={`Save requested quantity for ${item.stockNo}`}
																title="Save requested quantity"
																disabled={isUpdatingRequestedQuantity}
															>
																<Check size={16} aria-hidden="true" />
															</button>
															<button
																type="button"
																className="tafi-barcode-price-action"
																aria-label={`Cancel requested quantity edit for ${item.stockNo}`}
																title="Cancel"
																onClick={() => {
																	setEditingRequestedStockInventoryId('')
																	setRequestedQuantityDraft('')
																}}
																disabled={isUpdatingRequestedQuantity}
															>
																<X size={16} aria-hidden="true" />
															</button>
														</form>
													) : (
														<div className="tafi-stock-preparation-quantity-display">
															<span>{item.requested}</span>
															{canEditRequestedQuantity && (
																<span className="tafi-stock-preparation-editable-badge">Editable</span>
															)}
															<button
																type="button"
																className="tafi-barcode-price-action"
																aria-label={`Edit requested quantity for ${item.stockNo}`}
																title={item.prepared > 0
																	? 'Cannot edit after this item has been scanned.'
																	: scannedBarcodeItem?.stock_inventory_id === item.stockInventoryId
																		? 'Finish or clear the scanned item before editing.'
																		: 'Edit requested quantity'}
																onClick={() => handleEditRequestedQuantity(item)}
																disabled={!canEditRequestedQuantity}
															>
																<Pencil size={15} aria-hidden="true" />
															</button>
															<button
																type="button"
																className="tafi-barcode-price-action"
																aria-label={`Remove ${item.stockNo} from requested quantities`}
																title={removingRequestedStockInventoryId === item.stockInventoryId
																	? 'Removing requested item...'
																	: item.prepared > 0
																		? 'Cannot remove after a barcode is scanned.'
																		: scannedBarcodeItem?.stock_inventory_id === item.stockInventoryId
																			? 'Finish or clear the scanned item before removing it.'
																			: 'Remove from requested quantities'}
																onClick={() => handleRemoveRequestedStock(item)}
																disabled={!canEditRequestedQuantity}
															>
																<Trash2 size={15} aria-hidden="true" />
															</button>
														</div>
													)}
												</td>
												<td>
													{item.atTafi ?? '—'}
													{item.short > 0 && (
														<span className="tafi-stock-level-badge short">
															{item.atTafi === 0 ? 'No stock' : `Not enough, short ${item.short}`}
														</span>
													)}
												</td>
												<td>{item.prepared}</td>
												<td>{item.requested - item.prepared}</td>
											</tr>
											)
										})}
									</tbody>
								</table>
							</div>

							<h3>Scan item barcode</h3>
							<p className="accountant-inventory-field-note">
								Scan with the handheld scanner, then enter the quantity prepared. A barcode must match an item in this request.
							</p>
							<form className="tafi-stock-preparation-scan-form" onSubmit={handleLookupBarcode}>
								<label>
									<span>Barcode</span>
									<input
										ref={barcodeInputRef}
										type="text"
										autoComplete="off"
										value={barcodeInput}
										onChange={(event) => setBarcodeInput(event.target.value)}
										placeholder="Scan barcode and press Enter"
										disabled={isLookingUpBarcode || isSavingPreparedItem || isAutoPreparing
											|| isCompletingPreparation || isResettingPreparation
											|| isUpdatingRequestedQuantity || Boolean(editingRequestedStockInventoryId)
											|| isAddPreparationItemFormOpen || isAddingPreparationItem}
									/>
								</label>
								<button
									type="submit"
									className="accountant-inventory-add-toggle"
									disabled={!barcodeInput.trim() || isLookingUpBarcode || isAutoPreparing
										|| isResettingPreparation || isUpdatingRequestedQuantity
										|| Boolean(editingRequestedStockInventoryId)
										|| isAddPreparationItemFormOpen || isAddingPreparationItem}
								>
									{isLookingUpBarcode ? 'Looking up...' : 'Find item'}
								</button>
							</form>

							{scannedBarcodeItem && (
								<div className="tafi-stock-preparation-scanned">
									<p>
										<strong>{scannedBarcodeItem.stock_no}</strong>
										{' · '}{scannedBarcodeItem.category || 'Uncategorized'}
										{' · '}{scannedBarcodeItem.item_description}
										{' · '}{scannedBarcodeItem.unit_of_measure}
										{' · '}Barcode balance: {scannedBarcodeItem.barcode_available}
									</p>
									{scannedBarcodeItem.olderStock && (
										<p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
											<strong>Older stock goes out first.</strong> Use barcode{' '}
											<strong className="font-mono">{scannedBarcodeItem.olderStock.barcode}</strong> first:{' '}
											{scannedBarcodeItem.olderStock.left.toLocaleString('en-PH')} left, received{' '}
											{new Date(scannedBarcodeItem.olderStock.receivedAt).toLocaleDateString('en-PH', {
												timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric'
											})}. You can still add this one if the older stock cannot be used.
										</p>
									)}
									{scannedBarcodeItem.olderStockUnknown && (
										<p className="mb-3 text-sm text-amber-800" role="status">
											Could not check if there is older stock of this item. See Batches (FIFO).
										</p>
									)}
									<form className="accountant-inventory-form tafi-stock-preparation-item-form fm-theme fm-card" onSubmit={handleSavePreparedItem}>
										<label>
											<span>Quantity to prepare</span>
											<input
												type="number"
												min="1"
												step="1"
												value={preparedQuantity}
												onChange={(event) => setPreparedQuantity(event.target.value)}
												disabled={isUpdatingRequestedQuantity || Boolean(editingRequestedStockInventoryId)}
												required
											/>
										</label>
										<label>
											<span>Unit price (optional)</span>
											<input
												type="number"
												min="0"
												step="0.01"
												value={unitPrice}
												onChange={(event) => setUnitPrice(event.target.value)}
												placeholder="Optional"
												disabled={isUpdatingRequestedQuantity || Boolean(editingRequestedStockInventoryId)}
											/>
										</label>
										<button
											type="submit"
											className="accountant-inventory-submit"
											disabled={isSavingPreparedItem || isAutoPreparing || isResettingPreparation
												|| isUpdatingRequestedQuantity || Boolean(editingRequestedStockInventoryId)
												|| isAddPreparationItemFormOpen || isAddingPreparationItem}
										>
											{isSavingPreparedItem ? 'Adding item...' : 'Add to preparation'}
										</button>
									</form>
								</div>
							)}

							<h3>Inventory Transform Form items</h3>
							{isLoadingPreparationItems ? (
								<p className="accountant-inventory-empty" role="status">Loading prepared items...</p>
							) : preparationItems.length ? (
								<div className="accountant-inventory-table-wrap">
									<table className="accountant-inventory-table tafi-stock-preparation-items-table">
										<thead>
											<tr>
												<th scope="col">Stock no.</th>
												<th scope="col">Category</th>
												<th scope="col">Item description</th>
												<th scope="col">Unit of measure</th>
												<th scope="col">Quantity</th>
												<th scope="col">Unit price</th>
												<th scope="col">Total price</th>
												<th scope="col">Barcode</th>
												<th scope="col">Action</th>
											</tr>
										</thead>
										<tbody>
											{preparationItems.map((item) => (
												<tr key={item.item_id}>
													<td>{item.stock_no}</td>
													<td>{item.category || '—'}</td>
													<td>{item.item_description}</td>
													<td>{item.unit_of_measure}</td>
													<td>{item.quantity}</td>
													<td>{item.unit_price ?? '—'}</td>
													<td>{formatPreparationTotalPrice(item.quantity, item.unit_price)}</td>
													<td>{item.barcode}</td>
													<td>
														<button
															type="button"
															className="accountant-inventory-add-toggle"
															onClick={() => handleRemovePreparedItem(item)}
															disabled={Boolean(removingPreparationItemId) || isAutoPreparing
																|| isCompletingPreparation || isResettingPreparation
																|| isUpdatingRequestedQuantity
																|| isAddPreparationItemFormOpen || isAddingPreparationItem}
															aria-label={`Remove prepared barcode ${item.barcode}`}
														>
															<Trash2 size={16} aria-hidden="true" />
															{removingPreparationItemId === item.item_id ? 'Removing...' : 'Remove'}
														</button>
													</td>
												</tr>
											))}
										</tbody>
										<tfoot>
											<tr>
												<td colSpan="6"></td>
												<td>
													{preparationTotals.totalPrice === null
														? '—'
														: preparationPriceFormatter.format(preparationTotals.totalPrice)}
												</td>
												<td></td>
												<td></td>
											</tr>
										</tfoot>
									</table>
								</div>
							) : (
								<p className="accountant-inventory-empty">No barcode items have been prepared yet.</p>
							)}

							<div className="tafi-stock-preparation-actions">
								<button
									type="button"
									className="accountant-inventory-add-toggle"
									onClick={() => handleDownloadPreparedHoitf()}
									disabled={!activePreparationRequests.length || !preparationItems.length || isDownloadingHoitf
										|| isCompletingPreparation || isLoadingPreparationItems || isResettingPreparation}
								>
									<Printer size={15} aria-hidden="true" />
									{isDownloadingHoitf ? 'Preparing HOITF PDF...' : 'Print HOITF PDF'}
								</button>
								<button
									type="button"
									className="accountant-inventory-add-toggle"
									onClick={handleResetPreparation}
									disabled={!preparationItems.length || isResettingPreparation || isLoadingPreparationItems
										|| isAutoPreparing || isSavingPreparedItem || isLookingUpBarcode
										|| isUpdatingRequestedQuantity || Boolean(editingRequestedStockInventoryId)
										|| isCompletingPreparation || isDownloadingHoitf || Boolean(removingPreparationItemId)
										|| isAddPreparationItemFormOpen || isAddingPreparationItem}
								>
									<Trash2 size={16} aria-hidden="true" />
									{isResettingPreparation ? 'Clearing prepared items...' : 'Clear all and start over'}
								</button>
								{isPreparationComplete ? (
									<button
										type="button"
										className="accountant-inventory-submit"
										onClick={handleCompletePreparation}
										disabled={isCompletingPreparation || isLoadingPreparationItems
											|| isDownloadingHoitf || isResettingPreparation
											|| isUpdatingRequestedQuantity || Boolean(editingRequestedStockInventoryId)
											|| isAddPreparationItemFormOpen || isAddingPreparationItem}
									>
										{isCompletingPreparation ? 'Marking delivered...' : 'Mark Delivered'}
									</button>
								) : (
									<p className="accountant-inventory-empty">
										Download is available as a partial preview once at least one item is prepared. Complete every requested quantity to enable Mark Delivered.
									</p>
								)}
							</div>
						</div>
					</>
				) : (
					<p className="accountant-inventory-empty">
						This preparation is no longer active. Refresh the Purchase Order Request Form.
					</p>
				)}
			</div>
			{isAutoPrepareDialogOpen && (
				<div className="tafi-stock-auto-prepare-backdrop">
					<div
						className="tafi-stock-auto-prepare-dialog"
						role="dialog"
						aria-modal="true"
						aria-labelledby="tafi-stock-auto-prepare-title"
					>
						<div className="accountant-inventory-list-heading">
							<div>
								<h3 id="tafi-stock-auto-prepare-title">
									{autoPrepareCandidates.length ? 'Choose items to skip' : 'Refresh prepared prices'}
								</h3>
								<p>
									{autoPrepareCandidates.length
										? 'Checked items will not be added by Auto-prepare.'
										: 'All requested quantities are prepared. Run Auto-prepare to refresh existing line prices from current barcode prices.'}
								</p>
							</div>
						</div>
						<p className="tafi-stock-auto-prepare-note">
							{autoPrepareCandidates.length
								? 'Skipped items remain unprepared. You can scan them manually later, and all requested quantities must be prepared before you can mark the request delivered.'
								: 'Prices are refreshed only when the barcode inventory has a saved price; existing prices are kept if the barcode price is blank.'}
						</p>
						{autoPrepareCandidates.length > 0 && (
							<>
								<label className="tafi-stock-auto-prepare-search">
									<span>Search requested items</span>
									<input
										type="search"
										value={autoPrepareSearch}
										onChange={(event) => setAutoPrepareSearch(event.target.value)}
										placeholder="Search stock no., description, or unit"
									/>
								</label>
								<div className="tafi-stock-auto-prepare-list">
									{filteredAutoPrepareCandidates.length ? filteredAutoPrepareCandidates.map((item) => (
										<label className="tafi-stock-auto-prepare-item" key={item.stockInventoryId}>
											<input
												type="checkbox"
												checked={autoPrepareExcludedStockIds.has(item.stockInventoryId)}
												onChange={() => setAutoPrepareExcludedStockIds((current) => {
													const next = new Set(current)
													if (next.has(item.stockInventoryId)) {
														next.delete(item.stockInventoryId)
													} else {
														next.add(item.stockInventoryId)
													}
													return next
												})}
											/>
											<span>
												<strong>{item.stockNo}</strong>
												{' · '}{item.description}
												<small>{item.requested - item.prepared} remaining · {item.unit}</small>
											</span>
										</label>
									)) : (
										<p className="accountant-inventory-empty">No requested items match that search.</p>
									)}
								</div>
							</>
						)}
						<div className="tafi-stock-auto-prepare-actions">
							<button
								type="button"
								className="accountant-inventory-add-toggle"
								onClick={() => setIsAutoPrepareDialogOpen(false)}
							>
								Cancel
							</button>
							<button
								type="button"
								className="accountant-inventory-submit"
								onClick={handleAutoPrepare}
								disabled={!autoPrepareCandidates.length && !preparationItems.length}
							>
								{autoPrepareCandidates.length ? 'Auto-prepare remaining items' : 'Refresh prepared prices'}
							</button>
						</div>
					</div>
				</div>
			)}
		</section>
	)
}