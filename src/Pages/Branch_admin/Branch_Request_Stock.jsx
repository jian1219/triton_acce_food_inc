import { useShownTab } from '../../lib/hiddenSections'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useConfirm } from '../../lib/ConfirmationContext'
import { ChevronDown, Download, Plus, Trash2 } from 'lucide-react'
import {
	confirmBranchStockDelivery,
	createBranchStockRequestBatch,
	listBranchStockDeliveries,
	listBranchStockRequests,
	listBranchTafiStockItems
} from '../../lib/supabase'
import {
	StatusBadge,
	StockFlowProgress,
	autoReceiveAt,
	deliveryRecordStatus,
	downloadDeliveryRecordHoitf,
	formatPeso,
	formatQuantity,
	groupDeliveryRecords
} from '../../lib/stockFlow'
import { formatSignatoryName } from '../../lib/branchFormInfo'
import { downloadTafiAdminStockRequestPdf } from '../TAFI_Admin/tafiAdminStockRequestPdfExport'

let nextRequestLineId = 0

const createRequestLine = () => ({
	lineId: ++nextRequestLineId,
	stockInventoryId: '',
	quantityRequested: '',
	quantityBuffer: '0'
})

const getRequestDraftStorageKey = (branchId) => (
	branchId ? `tafi-branch-stock-request-draft:${branchId}` : null
)

const readRequestDraft = (storageKey) => {
	const emptyDraft = () => [createRequestLine()]
	if (!storageKey) {
		return {
			requestLines: emptyDraft(),
			error: 'This branch could not be identified, so draft saving is unavailable.'
		}
	}

	try {
		const serializedDraft = window.localStorage.getItem(storageKey)
		if (!serializedDraft) return { requestLines: emptyDraft(), error: '' }

		const parsedDraft = JSON.parse(serializedDraft)
		if (!Array.isArray(parsedDraft)) throw new Error('Saved request draft must be a list.')
		if (parsedDraft.length === 0) return { requestLines: emptyDraft(), error: '' }

		const requestLines = parsedDraft.map((line) => {
			if (
				!line
				|| !Number.isInteger(line.lineId)
				|| line.lineId < 1
				|| typeof line.stockInventoryId !== 'string'
				|| typeof line.quantityRequested !== 'string'
				|| typeof line.quantityBuffer !== 'string'
			) {
				throw new Error('Saved request draft contains an invalid item.')
			}
			return line
		})
		if (new Set(requestLines.map((line) => line.lineId)).size !== requestLines.length) {
			throw new Error('Saved request draft contains duplicate item IDs.')
		}

		nextRequestLineId = Math.max(nextRequestLineId, ...requestLines.map((line) => line.lineId))
		return { requestLines, error: '' }
	} catch (error) {
		console.error('Unable to load the saved Branch Admin stock request draft.', error)
		return {
			requestLines: emptyDraft(),
			error: 'The saved request draft could not be loaded. Use Clear all draft items to reset it.'
		}
	}
}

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
const getRequestDateKey = (createdAt) => {
	const parts = requestDateKeyFormatter.formatToParts(new Date(createdAt))
	return ['year', 'month', 'day']
		.map((partType) => parts.find((part) => part.type === partType).value)
		.join('-')
}

function SearchableStockItemSelect({ items, value, onChange, lineId, lineNumber }) {
	const [isOpen, setIsOpen] = useState(false)
	const [searchTerm, setSearchTerm] = useState('')
	const selectRef = useRef(null)
	const listboxId = `branch-stock-request-items-${lineId}`
	const selectedItem = items.find((item) => item.stock_inventory_id === value)
	const query = searchTerm.trim().toLocaleLowerCase()
	const filteredItems = items.filter((item) => (
		!query
		|| [item.stock_no, item.item_description, item.unit_of_measure]
			.some((text) => text?.toLocaleLowerCase().includes(query))
	))

	useEffect(() => {
		if (!isOpen) return undefined

		const closeOnOutsideClick = (event) => {
			if (!selectRef.current?.contains(event.target)) {
				setIsOpen(false)
				setSearchTerm('')
			}
		}

		document.addEventListener('mousedown', closeOnOutsideClick)
		return () => document.removeEventListener('mousedown', closeOnOutsideClick)
	}, [isOpen])

	const chooseItem = (item) => {
		onChange(item.stock_inventory_id)
		setIsOpen(false)
		setSearchTerm('')
	}

	return (
		<div className="branch-stock-request-item-select" ref={selectRef}>
			<button
				type="button"
				className="branch-stock-request-item-select-trigger"
				aria-label={`Select an item for request line ${lineNumber}`}
				aria-haspopup="listbox"
				aria-expanded={isOpen}
				aria-controls={listboxId}
				onClick={() => {
					setIsOpen((open) => !open)
					setSearchTerm('')
				}}
			>
				<span>{selectedItem?.item_description ?? 'Select an item'}</span>
				<ChevronDown size={16} aria-hidden="true" />
			</button>
			{isOpen && (
				<div className="branch-stock-request-item-select-menu">
					<input
						type="search"
						className="branch-stock-request-item-select-search"
						autoFocus
						aria-label={`Search items for request line ${lineNumber}`}
						aria-controls={listboxId}
						placeholder="Search stock no., description, or unit"
						value={searchTerm}
						onChange={(event) => setSearchTerm(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === 'Escape') {
								event.preventDefault()
								setIsOpen(false)
								setSearchTerm('')
							} else if (event.key === 'Enter') {
								event.preventDefault()
								if (filteredItems[0]) chooseItem(filteredItems[0])
							}
						}}
					/>
					<div id={listboxId} role="listbox" aria-label="Stock items">
						{filteredItems.length ? filteredItems.map((item) => (
							<button
								type="button"
								role="option"
								aria-selected={item.stock_inventory_id === value}
								className="branch-stock-request-item-select-option"
								key={item.stock_inventory_id}
								onClick={() => chooseItem(item)}
							>
								<span>{item.item_description}</span>
								<small>{item.stock_no} · {item.unit_of_measure}</small>
							</button>
						)) : (
							<p className="branch-stock-request-item-select-empty">No matching stock items.</p>
						)}
					</div>
				</div>
			)}
		</div>
	)
}

const loadRequestData = async (sessionToken) => {
	const [stockResult, requestResult, deliveryResult] = await Promise.all([
		listBranchTafiStockItems(sessionToken),
		listBranchStockRequests(sessionToken),
		listBranchStockDeliveries(sessionToken)
	])
	return {
		// TAFI chooses which items can be ordered (TAFI Inventory -> "Branches can request").
		stockItems: (stockResult.data ?? []).filter((item) => item.is_requestable !== false),
		requests: requestResult.data ?? [],
		deliveries: deliveryResult.data ?? [],
		error: stockResult.error ?? requestResult.error ?? deliveryResult.error
	}
}

const autoReceiveLabel = new Intl.DateTimeFormat('en-PH', {
	timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
})

// Counted quantities for one delivery card, keyed by request id. Defaults to the delivered quantity.
const initialCounts = (items) => Object.fromEntries(items.map((item) => [
	item.request_id,
	{ quantity: String(Number(item.quantity_delivered)), note: '' }
]))

function DeliveryCountCard({ record, isConfirming, disabled, onConfirm }) {
	const [counts, setCounts] = useState(() => initialCounts(record.items))
	const rows = record.items.map((item) => {
		const entry = counts[item.request_id] ?? { quantity: '', note: '' }
		const counted = entry.quantity === '' ? NaN : Number(entry.quantity)
		const valid = Number.isInteger(counted) && counted >= 0 && counted <= Number(item.quantity_delivered)
		const missing = valid ? Number(item.quantity_delivered) - counted : 0
		const amount = valid && item.unit_price !== null && item.unit_price !== undefined
			? Math.round(Number(item.unit_price) * counted * 100) / 100
			: null
		return { item, entry, counted, valid, missing, amount }
	})
	const allValid = rows.every((row) => row.valid)
	const shortRows = rows.filter((row) => row.valid && row.missing > 0)
	const totalReceived = rows.every((row) => row.amount !== null)
		? rows.reduce((total, row) => total + row.amount, 0)
		: null

	const update = (requestId, patch) => setCounts((current) => ({
		...current,
		[requestId]: { ...current[requestId], ...patch }
	}))

	return (
		<section className="branch-stock-receipt-date-group stock-flow-delivery-card">
			<div className="branch-stock-receipt-date-heading">
				<div>
					<strong>HOITF No. {record.hoitfNumber ?? '—'}</strong>
					<span>
						Requested {record.requestDate} · delivered {new Date(record.deliveredAt).toLocaleString()} · {record.items.length} item{record.items.length === 1 ? '' : 's'}
					</span>
				</div>
				<StatusBadge status={deliveryRecordStatus(record)} />
			</div>
			<p className="accountant-inventory-field-note">
				Count each item when it arrives. If an item is short, enter the number you actually counted and say what happened. TAFI Admin is told about anything missing.
			</p>
			<p className="accountant-inventory-field-note">
				<strong>Count it before {autoReceiveLabel.format(autoReceiveAt(record.deliveredAt))}.</strong> After that it is received automatically as complete, and missing items can no longer be reported here.
			</p>
			<div className="accountant-inventory-table-wrap">
				<table className="accountant-inventory-table">
					<thead>
						<tr>
							<th scope="col">Stock no.</th>
							<th scope="col">Description</th>
							<th scope="col">Unit</th>
							<th scope="col">Delivered</th>
							<th scope="col">Unit cost</th>
							<th scope="col">Counted</th>
							<th scope="col">Missing</th>
							<th scope="col">Amount received</th>
							<th scope="col">Note (if short)</th>
						</tr>
					</thead>
					<tbody>
						{rows.map(({ item, entry, valid, missing, amount }) => (
							<tr key={item.request_id} className={missing > 0 ? 'stock-flow-row-short' : undefined}>
								<td>{item.stock_no}</td>
								<td>{item.item_description}</td>
								<td>{item.unit_of_measure}</td>
								<td>{formatQuantity(item.quantity_delivered)}</td>
								<td>{formatPeso(item.unit_price)}</td>
								<td>
									<input
										type="number"
										min="0"
										max={Number(item.quantity_delivered)}
										step="1"
										className="stock-flow-count-input"
										aria-label={`Counted quantity of ${item.item_description}`}
										aria-invalid={!valid || undefined}
										value={entry.quantity}
										disabled={disabled}
										onChange={(event) => update(item.request_id, { quantity: event.target.value })}
									/>
								</td>
								<td>{missing > 0 ? <strong className="stock-flow-missing">{formatQuantity(missing)}</strong> : '—'}</td>
								<td>{formatPeso(amount)}</td>
								<td>
									<input
										type="text"
										className="stock-flow-note-input"
										placeholder={missing > 0 ? 'e.g. 2 packs torn' : ''}
										aria-label={`Note for ${item.item_description}`}
										value={entry.note}
										disabled={disabled || missing === 0}
										onChange={(event) => update(item.request_id, { note: event.target.value })}
									/>
								</td>
							</tr>
						))}
					</tbody>
					<tfoot>
						<tr>
							<th scope="row" colSpan={7}>Total received</th>
							<td colSpan={2}><strong>{formatPeso(totalReceived)}</strong></td>
						</tr>
					</tfoot>
				</table>
			</div>
			{!allValid && (
				<p className="accountant-inventory-error" role="alert">
					Each count must be a whole number from 0 up to the delivered quantity.
				</p>
			)}
			<div className="stock-flow-actions">
				<span className={shortRows.length ? 'stock-flow-missing' : 'stock-flow-ok'}>
					{shortRows.length
						? `${shortRows.length} item${shortRows.length === 1 ? ' is' : 's are'} short. Confirming reports ${shortRows.length === 1 ? 'it' : 'them'} to TAFI Admin.`
						: 'Everything delivered is accounted for.'}
				</span>
				<button
					type="button"
					className="accountant-inventory-submit"
					disabled={disabled || !allValid}
					onClick={() => onConfirm(record, rows.map(({ item, counted, entry, missing }) => ({
						request_id: item.request_id,
						quantity_received: counted,
						note: missing > 0 ? entry.note.trim() : ''
					})), { shortCount: shortRows.length, totalReceived })}
				>
					{isConfirming ? 'Confirming…' : shortRows.length ? 'Confirm delivery & report missing' : 'Confirm complete delivery'}
				</button>
			</div>
		</section>
	)
}

export default function BranchRequestStock({ branchName = 'Branch', branchAdmin }) {
	const confirm = useConfirm()
	const sessionToken = branchAdmin?.session_token
	const requestDraftStorageKey = getRequestDraftStorageKey(branchAdmin?.branch_id)
	const [initialDraft] = useState(() => readRequestDraft(requestDraftStorageKey))
	const [stockItems, setStockItems] = useState([])
	const [requests, setRequests] = useState([])
	const [deliveries, setDeliveries] = useState([])
	const [requestLines, setRequestLines] = useState(() => initialDraft.requestLines)
	const requestLinesRef = useRef(requestLines)
	const [draftLoadError, setDraftLoadError] = useState(initialDraft.error)
	const [draftSaveError, setDraftSaveError] = useState('')
	const [isReviewingRequest, setIsReviewingRequest] = useState(false)
	const [showRequestValidation, setShowRequestValidation] = useState(false)
	const [activeTab, setActiveTab] = useShownTab('request-stock', useState('request'))
	const [selectedRequestMonth, setSelectedRequestMonth] = useState('')
	const [isLoading, setIsLoading] = useState(Boolean(sessionToken))
	const [isSubmitting, setIsSubmitting] = useState(false)
	const [confirmingPreparationId, setConfirmingPreparationId] = useState('')
	const [recordMonth, setRecordMonth] = useState('')
	const [expandedRecordId, setExpandedRecordId] = useState('')
	const [downloadingRecordId, setDownloadingRecordId] = useState('')
	const [errorMessage, setErrorMessage] = useState('')
	const [notice, setNotice] = useState('')
	const [pendingRequestExport, setPendingRequestExport] = useState(null)
	const [requestExportFormat, setRequestExportFormat] = useState('')
	const [requestExportError, setRequestExportError] = useState('')
	const [receiptError, setReceiptError] = useState('')
	const [receiptNotice, setReceiptNotice] = useState('')

	const saveRequestDraft = (lines) => {
		if (!requestDraftStorageKey || draftLoadError) return
		try {
			const hasDraftContent = lines.length > 1 || lines.some((line) => (
				line.stockInventoryId
				|| line.quantityRequested
				|| line.quantityBuffer !== '0'
			))
			if (hasDraftContent) {
				window.localStorage.setItem(requestDraftStorageKey, JSON.stringify(lines))
			} else {
				window.localStorage.removeItem(requestDraftStorageKey)
			}
			setDraftSaveError('')
		} catch (error) {
			console.error('Unable to save the Branch Admin stock request draft.', error)
			setDraftSaveError('Your draft could not be saved on this device. Keep this page open until you submit it.')
		}
	}

	const updateRequestLines = (update) => {
		const currentLines = requestLinesRef.current
		const nextLines = typeof update === 'function' ? update(currentLines) : update
		requestLinesRef.current = nextLines
		setRequestLines(nextLines)
		saveRequestDraft(nextLines)
	}

	useEffect(() => {
		let isCurrent = true

		const load = async () => {
			const result = await loadRequestData(sessionToken)
			if (!isCurrent) return
			setIsLoading(false)
			if (result.error) {
				setErrorMessage(result.error.message)
				return
			}
			setStockItems(result.stockItems)
			setRequests(result.requests)
			setDeliveries(result.deliveries)
			setErrorMessage('')
		}

		if (sessionToken) load()
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	const availableItemsByLine = useMemo(() => requestLines.map((line) => {
		const selectedElsewhere = new Set(requestLines
			.filter((otherLine) => otherLine.lineId !== line.lineId)
			.map((otherLine) => otherLine.stockInventoryId)
			.filter(Boolean))

		return stockItems.filter((item) => (
			!selectedElsewhere.has(item.stock_inventory_id)
			|| item.stock_inventory_id === line.stockInventoryId
		))
	}), [requestLines, stockItems])

	const deliveryRecords = useMemo(() => groupDeliveryRecords(deliveries), [deliveries])
	const deliveriesToCount = useMemo(
		() => deliveryRecords.filter((record) => !record.isReceived),
		[deliveryRecords]
	)
	const receivedRecords = useMemo(
		() => deliveryRecords
			.filter((record) => record.isReceived)
			.filter((record) => !recordMonth || getRequestDateKey(record.receivedAt).startsWith(recordMonth)),
		[deliveryRecords, recordMonth]
	)
	const receivedRecordsTotal = receivedRecords.every((record) => record.amountReceived !== null)
		? receivedRecords.reduce((total, record) => total + record.amountReceived, 0)
		: null
	const requestGroups = useMemo(() => {
		const groups = new Map()
		requests.forEach((request) => {
			const groupId = request.request_group_id ?? request.request_id
			if (!groups.has(groupId)) groups.set(groupId, [])
			groups.get(groupId).push(request)
		})
		return [...groups.entries()].map(([groupId, items]) => ({ groupId, items }))
	}, [requests])
	const filteredRequestGroups = useMemo(() => requestGroups.filter((group) => (
		!selectedRequestMonth
		|| getRequestDateKey(group.items[0].created_at).startsWith(selectedRequestMonth)
	)), [requestGroups, selectedRequestMonth])
	const requestDateGroups = useMemo(() => {
		const groups = new Map()
		filteredRequestGroups.forEach((group) => {
			const createdAt = group.items[0].created_at
			const dateKey = getRequestDateKey(createdAt)
			if (!groups.has(dateKey)) {
				groups.set(dateKey, { dateKey, createdAt, orderGroups: [] })
			}
			groups.get(dateKey).orderGroups.push(group)
		})
		return [...groups.values()].sort(
			(first, second) => new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime()
		)
	}, [filteredRequestGroups])
	const requestGroupCount = filteredRequestGroups.length
	const displayedRequestCount = filteredRequestGroups.reduce(
		(total, group) => total + group.items.length,
		0
	)

	const handleSubmit = async (event) => {
		event.preventDefault()
		setErrorMessage('')
		setNotice('')

		const selectedStockIds = requestLines.map((line) => line.stockInventoryId)
		const hasDuplicateItems = new Set(selectedStockIds).size !== selectedStockIds.length
		const hasInvalidLine = requestLines.some((line) => (
			!line.stockInventoryId
			|| !Number.isFinite(Number(line.quantityRequested))
			|| Number(line.quantityRequested) <= 0
			|| !Number.isInteger(Number(line.quantityRequested))
			|| !Number.isFinite(Number(line.quantityBuffer || 0))
			|| Number(line.quantityBuffer || 0) < 0
			|| !Number.isInteger(Number(line.quantityBuffer || 0))
		))
		if (hasDuplicateItems || hasInvalidLine) {
			setShowRequestValidation(true)
			setErrorMessage(hasDuplicateItems
				? 'Choose a different stock item for each request line.'
				: 'Select an item and enter a whole-number quantity greater than zero for every line.')
			return
		}
		setShowRequestValidation(false)

		const requestedItems = requestLines.map((line) => {
			const stockItem = stockItems.find((item) => item.stock_inventory_id === line.stockInventoryId)
			return stockItem ? {
				stockNo: stockItem.stock_no,
				description: stockItem.item_description,
				unit: stockItem.unit_of_measure,
				quantityRequested: Number(line.quantityRequested),
				quantityBuffer: Number(line.quantityBuffer || 0),
				quantityTotal: Number(line.quantityRequested) + Number(line.quantityBuffer || 0),
				currentStock: stockItem.branch_current_stock
			} : null
		})
		if (requestedItems.some((item) => !item)) {
			setErrorMessage('A selected TAFI stock item could not be found. Refresh the page and try again.')
			return
		}

		if (!isReviewingRequest) {
			setIsReviewingRequest(true)
			return
		}

		const requestDate = new Date().toISOString()
		setIsSubmitting(true)
		const { error } = await createBranchStockRequestBatch(
			sessionToken,
			requestLines.map((line) => ({
				stockInventoryId: line.stockInventoryId,
				quantityRequested: Number(line.quantityRequested),
				quantityBuffer: Number(line.quantityBuffer || 0)
			}))
		)
		if (error) {
			setIsSubmitting(false)
			setErrorMessage(error.message)
			return
		}

		const submittedItemCount = requestLines.length
		updateRequestLines([createRequestLine()])
		setIsReviewingRequest(false)
		const exportDetails = { branchName, requestedItems, requestDate, submittedItemCount }
		let fileName = ''
		setPendingRequestExport(null)
		setRequestExportError('')
		try {
			fileName = await downloadTafiAdminStockRequestPdf(requestedItems, branchName, requestDate, formatSignatoryName(branchAdmin?.admin_name))
		} catch (error) {
			setPendingRequestExport(exportDetails)
			setRequestExportError(
				error instanceof Error ? error.message : 'Unable to prepare the requested download.'
			)
		}

		const result = await loadRequestData(sessionToken)
		setIsSubmitting(false)
		if (result.error) {
			setErrorMessage(result.error.message)
			setNotice(fileName
				? `Request submitted, but the request list could not be refreshed. Downloaded ${fileName}.`
				: 'Request submitted, but the request list could not be refreshed. Use the prompt to retry the PDF download.')
			return
		}

		setStockItems(result.stockItems)
		setRequests(result.requests)
		setDeliveries(result.deliveries)
		setNotice(fileName
			? `${submittedItemCount} item${submittedItemCount === 1 ? '' : 's'} submitted in one stock request to TAFI Admin. Downloaded ${fileName}.`
			: `${submittedItemCount} item${submittedItemCount === 1 ? '' : 's'} submitted in one stock request to TAFI Admin. Use the prompt to retry the PDF download.`)
	}

	const handleDownloadRequestExport = async () => {
		if (!pendingRequestExport || requestExportFormat) return
		setRequestExportFormat('pdf')
		setRequestExportError('')

		try {
			const fileName = await downloadTafiAdminStockRequestPdf(
				pendingRequestExport.requestedItems,
				pendingRequestExport.branchName,
				pendingRequestExport.requestDate,
				formatSignatoryName(branchAdmin?.admin_name)
			)
			setNotice(
				`${pendingRequestExport.submittedItemCount} item${pendingRequestExport.submittedItemCount === 1 ? '' : 's'} submitted in one stock request to TAFI Admin. Downloaded ${fileName}.`
			)
			setPendingRequestExport(null)
		} catch (error) {
			setRequestExportError(
				error instanceof Error ? error.message : 'Unable to prepare the requested download.'
			)
		} finally {
			setRequestExportFormat('')
		}
	}

	const handleClearAllDraft = async () => {
		if (!await confirm({
			title: 'Clear this stock request draft?',
			message: 'Clear all unsent stock request items for this branch?',
			confirmLabel: 'Clear draft'
		})) return

		try {
			if (!requestDraftStorageKey) {
				throw new Error('This branch could not be identified.')
			}
			window.localStorage.removeItem(requestDraftStorageKey)
			setDraftLoadError('')
			setDraftSaveError('')
		} catch (error) {
			console.error('Unable to clear the Branch Admin stock request draft.', error)
			setDraftSaveError('Unable to clear the saved draft on this device.')
		}

		const emptyDraft = [createRequestLine()]
		requestLinesRef.current = emptyDraft
		setRequestLines(emptyDraft)
		setShowRequestValidation(false)
		setIsReviewingRequest(false)
		setErrorMessage('')
	}

	const cancelRequestExport = () => {
		if (!pendingRequestExport || requestExportFormat) return
		setNotice(
			`${pendingRequestExport.submittedItemCount} item${pendingRequestExport.submittedItemCount === 1 ? '' : 's'} submitted in one stock request to TAFI Admin. No file was downloaded.`
		)
		setPendingRequestExport(null)
		setRequestExportError('')
	}

	const handleConfirmDelivery = async (record, items, { shortCount, totalReceived }) => {
		const missingWithoutNote = items.some((item, index) => (
			Number(item.quantity_received) < Number(record.items[index].quantity_delivered) && !item.note
		))
		if (!await confirm({
			title: shortCount ? 'Confirm delivery and report missing items?' : 'Confirm complete delivery?',
			message: shortCount
				? `${shortCount} item${shortCount === 1 ? ' is' : 's are'} short on HOITF ${record.hoitfNumber}. Only the counted quantities go into branch inventory, and TAFI Admin is told about the missing items.${missingWithoutNote ? ' Tip: add a note saying what happened to each short item.' : ''} Total received: ${formatPeso(totalReceived)}.`
				: `Everything on HOITF ${record.hoitfNumber} arrived. It goes into branch inventory and the HOITF (${formatPeso(totalReceived)}) downloads for your records.`,
			confirmLabel: 'Confirm delivery'
		})) return

		setConfirmingPreparationId(record.preparationId)
		setReceiptError('')
		setReceiptNotice('')
		const { data, error } = await confirmBranchStockDelivery(sessionToken, record.preparationId, items)
		if (error) {
			setConfirmingPreparationId('')
			setReceiptError(error.message)
			return
		}
		const summary = Array.isArray(data) ? data[0] : data
		const result = await loadRequestData(sessionToken)
		setConfirmingPreparationId('')
		if (result.error) {
			setReceiptError(result.error.message)
			setReceiptNotice('Delivery confirmed and branch stock updated, but the list could not be refreshed.')
			return
		}
		setStockItems(result.stockItems)
		setRequests(result.requests)
		setDeliveries(result.deliveries)

		const confirmedRecord = groupDeliveryRecords(result.deliveries)
			.find((entry) => entry.preparationId === record.preparationId)
		let downloadText = ''
		if (confirmedRecord) {
			try {
				const fileName = await downloadDeliveryRecordHoitf(confirmedRecord, formatSignatoryName(branchAdmin?.admin_name))
				downloadText = ` Downloaded ${fileName}.`
			} catch (downloadError) {
				downloadText = ` The HOITF could not be downloaded (${downloadError.message}); download it from HOITF Records.`
			}
		}
		const missing = summary?.missing_count ?? shortCount
		setReceiptNotice(missing
			? `HOITF ${record.hoitfNumber} confirmed. ${missing} short item${missing === 1 ? ' was' : 's were'} reported to TAFI Admin. Total received: ${formatPeso(confirmedRecord?.amountReceived ?? totalReceived)}.${downloadText}`
			: `HOITF ${record.hoitfNumber} confirmed complete. Total received: ${formatPeso(confirmedRecord?.amountReceived ?? totalReceived)}.${downloadText}`)
	}

	const handleDownloadRecord = async (record) => {
		setDownloadingRecordId(record.preparationId)
		setReceiptError('')
		try {
			const fileName = await downloadDeliveryRecordHoitf(record, formatSignatoryName(branchAdmin?.admin_name))
			setReceiptNotice(`Downloaded ${fileName}.`)
		} catch (downloadError) {
			setReceiptError(downloadError instanceof Error ? downloadError.message : 'Unable to prepare the HOITF PDF.')
		} finally {
			setDownloadingRecordId('')
		}
	}

	return (
		<section className="accountant-inventory-section">
			<div className="accountant-inventory-tabs" role="tablist" aria-label="Branch stock requests">
				<button
					data-part="request-stock#request"
					type="button"
					id="branch-stock-request-tab"
					className={`accountant-inventory-tab${activeTab === 'request' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'request'}
					aria-controls="branch-stock-request-panel"
					onClick={() => setActiveTab('request')}
				>
					Request Stock
				</button>
				<button
					data-part="request-stock#my-requests"
					type="button"
					id="branch-stock-my-requests-tab"
					className={`accountant-inventory-tab${activeTab === 'my-requests' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'my-requests'}
					aria-controls="branch-stock-my-requests-panel"
					onClick={() => setActiveTab('my-requests')}
				>
					My Request Stock
				</button>
				<button
					data-part="request-stock#receive"
					type="button"
					id="branch-stock-receive-tab"
					className={`accountant-inventory-tab${activeTab === 'receive' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'receive'}
					aria-controls="branch-stock-receive-panel"
					onClick={() => setActiveTab('receive')}
				>
					Receive Deliveries ({deliveriesToCount.length})
				</button>
				<button
					data-part="request-stock#records"
					type="button"
					id="branch-stock-records-tab"
					className={`accountant-inventory-tab${activeTab === 'records' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'records'}
					aria-controls="branch-stock-records-panel"
					onClick={() => setActiveTab('records')}
				>
					HOITF Records
				</button>
			</div>

			<div
				id="branch-stock-request-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="branch-stock-request-tab"
				hidden={activeTab !== 'request'}
			>
				<div className="accountant-inventory-heading">
					<div>
						<h2>Request stock for {branchName}</h2>
						<p>Add one or more TAFI stock items, review the details, then submit them together as one request.</p>
					</div>
				</div>

				{errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}
				{notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}
				{draftLoadError && <p className="accountant-inventory-error" role="alert">{draftLoadError}</p>}
				{draftSaveError && <p className="accountant-inventory-error" role="alert">{draftSaveError}</p>}
				{!draftLoadError && !draftSaveError && (
					<p className="accountant-inventory-field-note" role="status">
						Unsent request items save automatically on this device until submitted or cleared.
					</p>
				)}

				<form
					className="accountant-inventory-form branch-stock-request-form fm-theme fm-card"
					onSubmit={handleSubmit}
					onInvalidCapture={() => setShowRequestValidation(true)}
				>
					{isReviewingRequest ? (
						<div className="branch-stock-request-review">
							<h3>Review stock request</h3>
							<div className="accountant-inventory-table-wrap">
								<table className="accountant-inventory-table">
									<thead>
										<tr>
											<th scope="col">Stock no.</th>
											<th scope="col">Description</th>
											<th scope="col">Unit</th>
											<th scope="col">Branch current stock</th>
											<th scope="col">Requested</th>
											<th scope="col">Buffer</th>
											<th scope="col">Total</th>
										</tr>
									</thead>
									<tbody>
										{requestLines.map((line) => {
											const item = stockItems.find(
												(stockItem) => stockItem.stock_inventory_id === line.stockInventoryId
											)
											return (
												<tr key={line.lineId}>
													<td>{item?.stock_no ?? '—'}</td>
													<td>{item?.item_description ?? '—'}</td>
													<td>{item?.unit_of_measure ?? '—'}</td>
													<td>{item?.branch_current_stock ?? '—'}</td>
													<td>{line.quantityRequested}</td>
													<td>{Number(line.quantityBuffer || 0)}</td>
													<td>{Number(line.quantityRequested || 0) + Number(line.quantityBuffer || 0)}</td>
												</tr>
											)
										})}
									</tbody>
								</table>
							</div>
							<div className="branch-stock-request-review-actions">
								<button
									type="button"
									className="accountant-inventory-add-toggle"
									onClick={() => {
										setIsReviewingRequest(false)
										setErrorMessage('')
									}}
									disabled={isSubmitting}
								>
									Back to edit
								</button>
								<button
									type="submit"
									className="accountant-inventory-submit"
									disabled={isLoading || isSubmitting}
								>
									{isSubmitting ? 'Submitting...' : 'Submit stock request'}
								</button>
							</div>
						</div>
					) : (
						<>
							{requestLines.map((line, index) => {
								const selectedItem = stockItems.find((item) => item.stock_inventory_id === line.stockInventoryId)
								const isRequestedQuantityMissing = showRequestValidation && !line.quantityRequested
								return (
									<fieldset
										className={[
											'branch-stock-request-line',
											isRequestedQuantityMissing && 'branch-stock-request-line-missing-requested'
										].filter(Boolean).join(' ')}
										key={line.lineId}
									>
										<legend>Request item {index + 1}</legend>
										<div className="branch-stock-request-fields">
											<div className="branch-stock-request-item-field">
												<span>Description</span>
												<SearchableStockItemSelect
													items={availableItemsByLine[index]}
													value={line.stockInventoryId}
													lineId={line.lineId}
													lineNumber={index + 1}
													onChange={(stockInventoryId) => {
														updateRequestLines((current) => current.map((item) => (
															item.lineId === line.lineId
																? { ...item, stockInventoryId }
																: item
														)))
														setErrorMessage('')
													}}
												/>
											</div>
											<label>
												<span>Stock no.</span>
												<input value={selectedItem?.stock_no ?? ''} readOnly />
											</label>
											<label>
												<span>Unit</span>
												<input value={selectedItem?.unit_of_measure ?? ''} readOnly />
											</label>
											<label>
												<span>Available stock (TAFI)</span>
												<input value={selectedItem?.available ?? ''} readOnly />
											</label>
											<label>
												<span>Branch current stock</span>
												<input value={selectedItem?.branch_current_stock ?? ''} readOnly />
											</label>
											<label>
												<span>Requested</span>
												<input
													type="number"
													min="1"
													step="1"
													value={line.quantityRequested}
													className={isRequestedQuantityMissing ? 'branch-stock-request-quantity-missing' : undefined}
													aria-invalid={isRequestedQuantityMissing || undefined}
													onChange={(event) => {
														updateRequestLines((current) => current.map((item) => (
															item.lineId === line.lineId
																? { ...item, quantityRequested: event.target.value }
																: item
														)))
														setErrorMessage('')
													}}
													required
												/>
											</label>
											<label>
												<span>Buffer</span>
												<input
													type="number"
													min="0"
													step="1"
													value={line.quantityBuffer}
													onChange={(event) => {
														updateRequestLines((current) => current.map((item) => (
															item.lineId === line.lineId
																? { ...item, quantityBuffer: event.target.value }
																: item
														)))
														setErrorMessage('')
													}}
												/>
											</label>
											<label>
												<span>Total</span>
												<input
													value={selectedItem
														? Number(line.quantityRequested || 0) + Number(line.quantityBuffer || 0)
														: ''}
													readOnly
												/>
											</label>
										</div>
										{requestLines.length > 1 && (
											<button
												type="button"
												className="branch-stock-remove-line"
												onClick={() => {
													updateRequestLines((current) => current.filter((item) => item.lineId !== line.lineId))
													setErrorMessage('')
												}}
												disabled={isSubmitting}
											>
												<Trash2 size={15} aria-hidden="true" />
												Remove item
											</button>
										)}
									</fieldset>
								)
							})}
							<div className="branch-stock-request-draft-actions">
								<button
									type="button"
									className="branch-stock-add-line"
									onClick={() => {
										updateRequestLines((current) => [...current, createRequestLine()])
										setErrorMessage('')
									}}
									disabled={isSubmitting}
								>
									<Plus size={16} aria-hidden="true" />
									Add another item
								</button>
								<button
									type="button"
									className="branch-stock-remove-line branch-stock-clear-all"
									onClick={handleClearAllDraft}
									disabled={isSubmitting}
								>
									<Trash2 size={15} aria-hidden="true" />
									Clear all draft items
								</button>
							</div>
							<button
								type="submit"
								className="accountant-inventory-submit"
								disabled={isLoading || isSubmitting || Boolean(errorMessage)}
							>
								Continue
							</button>
						</>
					)}
				</form>
			</div>

			<div
				id="branch-stock-my-requests-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="branch-stock-my-requests-tab"
				hidden={activeTab !== 'my-requests'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>My stock requests</h2>
						<p>
							{requestGroupCount} order
							{requestGroupCount === 1 ? '' : 's'}
							, {displayedRequestCount} item{displayedRequestCount === 1 ? '' : 's'}
						</p>
					</div>
					<label className="branch-inventory-history-date">
						<span>Filter by month</span>
						<input
							type="month"
							value={selectedRequestMonth}
							onChange={(event) => setSelectedRequestMonth(event.target.value)}
						/>
					</label>
					<button
						type="button"
						className="accountant-inventory-add-toggle"
						disabled={!selectedRequestMonth}
						onClick={() => setSelectedRequestMonth('')}
					>
						All months
					</button>
				</div>
				{isLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading stock requests...</p>
				) : filteredRequestGroups.length ? (
					<div className="stock-flow-request-list">
						{requestDateGroups.map(({ dateKey, createdAt, orderGroups }) => {
							const dayRows = orderGroups.flatMap(({ items }) => items)
							return (
								<section className="branch-stock-request-date-group" key={dateKey}>
									<div className="branch-stock-request-date-heading stock-flow-date-heading">
										<strong>{requestDateLabelFormatter.format(new Date(createdAt))}</strong>
										<StockFlowProgress rows={dayRows} />
									</div>
									<div className="accountant-inventory-table-wrap">
										<table className="accountant-inventory-table">
											<thead>
												<tr>
													<th scope="col">Stock no.</th>
													<th scope="col">Description</th>
													<th scope="col">Unit</th>
													<th scope="col">You asked for</th>
													<th scope="col">Approved</th>
													<th scope="col">Delivered</th>
													<th scope="col">Received</th>
													<th scope="col">Status</th>
													<th scope="col">Notes</th>
												</tr>
											</thead>
											<tbody>
												{orderGroups.map(({ groupId, items }) => (
													<Fragment key={groupId}>
														{items.map((request) => {
															const approved = ['pending', 'rejected'].includes(request.status)
																? null
																: request.quantity_requested
															const changed = approved !== null
																&& Number(approved) !== Number(request.quantity_branch_requested)
															return (
																<tr key={request.request_id}>
																	<td>{request.stock_no}</td>
																	<td>{request.item_description}</td>
																	<td>{request.unit_of_measure}</td>
																	<td>
																		{formatQuantity(request.quantity_branch_requested)}
																		{Number(request.quantity_buffer) > 0 && request.status === 'pending' && (
																			<small className="stock-flow-sub"> incl. {formatQuantity(request.quantity_buffer)} buffer</small>
																		)}
																	</td>
																	<td className={changed ? 'stock-flow-changed' : undefined}>{formatQuantity(approved)}</td>
																	<td>{formatQuantity(request.quantity_delivered)}</td>
																	<td>{formatQuantity(request.quantity_received)}</td>
																	<td>
																		<StatusBadge row={request} />
																		{request.hoitf_number && <small className="stock-flow-sub">HOITF {request.hoitf_number}</small>}
																	</td>
																	<td className="stock-flow-notes">
																		{request.review_note && <span><b>TAFI:</b> {request.review_note}</span>}
																		{request.receipt_note && <span><b>You:</b> {request.receipt_note}</span>}
																		{request.discrepancy_resolution_note && <span><b>TAFI decision:</b> {request.discrepancy_resolution_note}</span>}
																		{!request.review_note && !request.receipt_note && !request.discrepancy_resolution_note && '—'}
																	</td>
																</tr>
															)
														})}
													</Fragment>
												))}
											</tbody>
										</table>
									</div>
								</section>
							)
						})}
					</div>
				) : requests.length ? (
					<p className="accountant-inventory-empty">
						No stock requests were found for {selectedRequestMonth}.
					</p>
				) : (
					<p className="accountant-inventory-empty">No stock requests have been submitted yet.</p>
				)}
			</div>

			<div
				id="branch-stock-receive-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="branch-stock-receive-tab"
				hidden={activeTab !== 'receive'}
			>
				<div className="accountant-inventory-heading">
					<div>
						<h2>Deliveries to {branchName}</h2>
						<p>Each delivery has its own HOITF No. Count what arrived, then confirm. Only counted items go into branch inventory.</p>
					</div>
				</div>
				{receiptError && <p className="accountant-inventory-error" role="alert">{receiptError}</p>}
				{receiptNotice && <p className="accountant-inventory-notice" role="status">{receiptNotice}</p>}

				{isLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading deliveries...</p>
				) : deliveriesToCount.length ? (
					deliveriesToCount.map((record) => (
						<DeliveryCountCard
							key={record.preparationId}
							record={record}
							isConfirming={confirmingPreparationId === record.preparationId}
							disabled={Boolean(confirmingPreparationId)}
							onConfirm={handleConfirmDelivery}
						/>
					))
				) : (
					<p className="accountant-inventory-empty">No deliveries are waiting to be counted.</p>
				)}
			</div>

			<div
				id="branch-stock-records-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="branch-stock-records-tab"
				hidden={activeTab !== 'records'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>HOITF records</h2>
						<p>
							{receivedRecords.length} received deliver{receivedRecords.length === 1 ? 'y' : 'ies'}
							{receivedRecordsTotal !== null && receivedRecords.length > 0 && <> · total {formatPeso(receivedRecordsTotal)}</>}
						</p>
					</div>
					<label className="branch-inventory-history-date">
						<span>Filter by month received</span>
						<input type="month" value={recordMonth} onChange={(event) => setRecordMonth(event.target.value)} />
					</label>
					<button
						type="button"
						className="accountant-inventory-add-toggle"
						disabled={!recordMonth}
						onClick={() => setRecordMonth('')}
					>
						All months
					</button>
				</div>
				{receiptError && activeTab === 'records' && <p className="accountant-inventory-error" role="alert">{receiptError}</p>}
				{receiptNotice && activeTab === 'records' && <p className="accountant-inventory-notice" role="status">{receiptNotice}</p>}
				{isLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading HOITF records...</p>
				) : receivedRecords.length ? (
					<div className="accountant-inventory-table-wrap">
						<table className="accountant-inventory-table stock-flow-records-table">
							<thead>
								<tr>
									<th scope="col">HOITF No.</th>
									<th scope="col">Requested</th>
									<th scope="col">Received on</th>
									<th scope="col">Items</th>
									<th scope="col">Delivered value</th>
									<th scope="col">Received value</th>
									<th scope="col">Status</th>
									<th scope="col"><span className="stock-flow-sr-only">Actions</span></th>
								</tr>
							</thead>
							<tbody>
								{receivedRecords.map((record) => {
									const isExpanded = expandedRecordId === record.preparationId
									return (
										<Fragment key={record.preparationId}>
											<tr>
												<td>
													<button
														type="button"
														className="stock-flow-link"
														aria-expanded={isExpanded}
														onClick={() => setExpandedRecordId(isExpanded ? '' : record.preparationId)}
													>
														<ChevronDown size={14} aria-hidden="true" className={isExpanded ? 'stock-flow-chevron-open' : undefined} />
														{record.hoitfNumber ?? '—'}
													</button>
												</td>
												<td>{record.requestDate}</td>
												<td>{new Date(record.receivedAt).toLocaleString()}</td>
												<td>{record.items.length}</td>
												<td>{formatPeso(record.amountDelivered)}</td>
												<td><strong>{formatPeso(record.amountReceived)}</strong></td>
												<td><StatusBadge status={deliveryRecordStatus(record)} /></td>
												<td>
													<button
														type="button"
														className="accountant-inventory-add-toggle"
														disabled={Boolean(downloadingRecordId)}
														onClick={() => handleDownloadRecord(record)}
													>
														<Download size={15} aria-hidden="true" />
														{downloadingRecordId === record.preparationId ? 'Preparing…' : 'HOITF'}
													</button>
												</td>
											</tr>
											{isExpanded && (
												<tr className="stock-flow-detail-row">
													<td colSpan={8}>
														<table className="accountant-inventory-table">
															<thead>
																<tr>
																	<th scope="col">Stock no.</th>
																	<th scope="col">Description</th>
																	<th scope="col">Unit</th>
																	<th scope="col">Delivered</th>
																	<th scope="col">Received</th>
																	<th scope="col">Unit cost</th>
																	<th scope="col">Amount received</th>
																	<th scope="col">Missing</th>
																</tr>
															</thead>
															<tbody>
																{record.items.map((item) => (
																	<tr key={item.request_id}>
																		<td>{item.stock_no}</td>
																		<td>{item.item_description}</td>
																		<td>{item.unit_of_measure}</td>
																		<td>{formatQuantity(item.quantity_delivered)}</td>
																		<td>{formatQuantity(item.quantity_received)}</td>
																		<td>{formatPeso(item.unit_price)}</td>
																		<td>{formatPeso(item.amount_received)}</td>
																		<td>
																			{Number(item.quantity_received) < Number(item.quantity_delivered)
																				? <StatusBadge row={{ ...item, status: 'received' }} />
																				: '—'}
																			{item.receipt_note && <small className="stock-flow-sub">{item.receipt_note}</small>}
																			{item.discrepancy_resolution_note && <small className="stock-flow-sub">TAFI: {item.discrepancy_resolution_note}</small>}
																		</td>
																	</tr>
																))}
															</tbody>
														</table>
													</td>
												</tr>
											)}
										</Fragment>
									)
								})}
							</tbody>
						</table>
					</div>
				) : deliveryRecords.some((record) => record.isReceived) ? (
					<p className="accountant-inventory-empty">No HOITF records for {recordMonth}.</p>
				) : (
					<p className="accountant-inventory-empty">No received deliveries yet. Confirmed deliveries appear here with their HOITF.</p>
				)}
			</div>
			{pendingRequestExport && (
				<div
					className="payroll-xlsx-dialog-backdrop"
					role="presentation"
					onMouseDown={(event) => {
						if (event.target === event.currentTarget) cancelRequestExport()
					}}
				>
					<section
						className="payroll-xlsx-dialog"
						role="dialog"
						aria-modal="true"
						aria-labelledby="branch-stock-request-export-title"
					>
						<div className="payroll-xlsx-dialog-heading">
							<div>
								<h4 id="branch-stock-request-export-title">Download the requisition</h4>
								<p>Your stock request was submitted. Download the requisition as a PDF.</p>
							</div>
							<button
								type="button"
								className="payroll-xlsx-dialog-close"
								aria-label="Close download prompt"
								onClick={cancelRequestExport}
								disabled={Boolean(requestExportFormat)}
							>
								×
							</button>
						</div>
						{requestExportError && (
							<p className="accountant-inventory-error" role="alert">{requestExportError}</p>
						)}
						<div className="payroll-xlsx-dialog-actions">
							<button
								type="button"
								className="payroll-xlsx-cancel-button"
								onClick={cancelRequestExport}
								disabled={Boolean(requestExportFormat)}
							>
								Cancel
							</button>
							<button
								type="button"
								className="report-download-button"
								onClick={handleDownloadRequestExport}
								disabled={Boolean(requestExportFormat)}
							>
								{requestExportFormat ? 'Preparing PDF...' : 'Download PDF'}
							</button>
						</div>
					</section>
				</div>
			)}
		</section>
	)
}