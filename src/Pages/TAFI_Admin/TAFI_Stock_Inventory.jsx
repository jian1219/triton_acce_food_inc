import { useCallback, useEffect, useMemo, useState } from 'react'
import { useConfirm } from '../../lib/ConfirmationContext'
import { Check, Download, History, PackagePlus, Pencil, ScanBarcode, Tags, Trash2, X } from 'lucide-react'
import FormModal from '../../components/FormModal'
import {
	addTafiAdminManualStockInventory,
	addTafiAdminManualBarcodeInventory,
	listTafiAdminManualStockInventoryHistory,
	listTafiAdminStockInventory,
	listTafiAdminStockCard,
	listTafiAdminStockCardItems,
	listTafiAdminStockInScans,
	listTafiAdminStockInRecords,
	listTafiAdminStockOutRecords,
	listTafiAdminSummaryStockRecords,
	deleteTafiAdminStockInScan,
	updateTafiAdminStockBarcodeTotalPrice,
	updateTafiAdminStockBarcodePricesByStockNo,
	updateTafiAdminStockInScanCount,
	updateTafiAdminStockReorderLevel
} from '../../lib/supabase'
import TafiBarcodeGenerator from './TAFI_Barcode_Generator'
import TafiStockBatches from '../../components/TafiStockBatches'
import TafiStockCard from '../../components/TafiStockCard'
import TafiInventoryOverview from '../../components/TafiInventoryOverview'

function getLocalMonthInputValue() {
	const now = new Date()
	const year = now.getFullYear()
	const month = String(now.getMonth() + 1).padStart(2, '0')
	return `${year}-${month}`
}

function getLocalDateInputValue() {
	const now = new Date()
	const year = now.getFullYear()
	const month = String(now.getMonth() + 1).padStart(2, '0')
	const day = String(now.getDate()).padStart(2, '0')
	return `${year}-${month}-${day}`
}

function formatRecordDate(value) {
	const [year, month, day] = String(value ?? '').split('-').map(Number)
	if (!year || !month || !day) return 'Date unavailable'

	return new Date(year, month - 1, day).toLocaleDateString()
}

function getBarcodeCreatedAtDate(value) {
	if (!value) return null
	const date = new Date(value)
	return Number.isNaN(date.getTime()) ? null : date
}

function formatRecordMonth(value) {
	const [year, month] = String(value ?? '').split('-').map(Number)
	if (!year || !month) return 'all months'

	return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
		month: 'long',
		year: 'numeric'
	})
}

function formatBarcodePrice(value) {
	if (value === null || value === undefined || value === '') return 'Not set'

	return new Intl.NumberFormat('en-PH', {
		style: 'currency',
		currency: 'PHP'
	}).format(Number(value))
}

function hasBarcodeUnitPrice(item) {
	return item.price !== null && item.price !== undefined && item.price !== ''
}

function parsePriceCents(value) {
	const [whole, fraction = ''] = value.split('.')
	return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}

function formatPriceCents(value) {
	return `${value / 100n}.${String(value % 100n).padStart(2, '0')}`
}

const maximumBarcodeTotalPriceCents = BigInt('9'.repeat(31))

export default function TafiStockInventory({ sessionToken }) {
  const confirm = useConfirm()
	const [stockItems, setStockItems] = useState([])
	const [manualStockHistory, setManualStockHistory] = useState([])
	const [barcodeScans, setBarcodeScans] = useState([])
	const [stockInRecords, setStockInRecords] = useState([])
	const [stockOutRecords, setStockOutRecords] = useState([])
	const [summaryStockRecords, setSummaryStockRecords] = useState([])
	const [activeTab, setActiveTab] = useState('overview')
	const loadStockCardItems = useCallback(() => listTafiAdminStockCardItems(sessionToken), [sessionToken])
	const loadStockCard = useCallback((stockNo) => listTafiAdminStockCard(sessionToken, stockNo), [sessionToken])
	const [activeRecordTab, setActiveRecordTab] = useState('stockIn')
	const [stockInMonth, setStockInMonth] = useState(getLocalMonthInputValue)
	const [stockInDay, setStockInDay] = useState('')
	const [stockOutMonth, setStockOutMonth] = useState(getLocalMonthInputValue)
	const [stockOutBranch, setStockOutBranch] = useState('')
	const [summaryMonth, setSummaryMonth] = useState(getLocalMonthInputValue)
	const [selectedCogsStockNo, setSelectedCogsStockNo] = useState('')
	const [isManualStockFormOpen, setIsManualStockFormOpen] = useState(false)
	const [isManualStockHistoryOpen, setIsManualStockHistoryOpen] = useState(false)
	const [isZeroAvailableModalOpen, setIsZeroAvailableModalOpen] = useState(false)
	const [isExportingStock, setIsExportingStock] = useState(false)
	const [stockExportError, setStockExportError] = useState('')
	const [manualStockInventoryId, setManualStockInventoryId] = useState('')
	const [manualStockQuantity, setManualStockQuantity] = useState('')
	const [isSavingManualStock, setIsSavingManualStock] = useState(false)
	const [manualStockError, setManualStockError] = useState('')
	const [manualStockNotice, setManualStockNotice] = useState('')
	const [barcodeSearch, setBarcodeSearch] = useState('')
	const [isManualBarcodeFormOpen, setIsManualBarcodeFormOpen] = useState(false)
	const [manualBarcodeValue, setManualBarcodeValue] = useState('')
	const [manualBarcodeStockInventoryId, setManualBarcodeStockInventoryId] = useState('')
	const [manualBarcodeQuantity, setManualBarcodeQuantity] = useState('1')
	const [isSavingManualBarcode, setIsSavingManualBarcode] = useState(false)
	const [manualBarcodeError, setManualBarcodeError] = useState('')
	const [manualBarcodeNotice, setManualBarcodeNotice] = useState('')
	const [barcodePriceFilter, setBarcodePriceFilter] = useState('all')
	const [isExportingBarcodeInventory, setIsExportingBarcodeInventory] = useState(false)
	const [barcodeExportError, setBarcodeExportError] = useState('')
	const [editingBarcodePrice, setEditingBarcodePrice] = useState('')
	const [editingBarcodePriceMode, setEditingBarcodePriceMode] = useState('total')
	const [barcodePriceDraft, setBarcodePriceDraft] = useState('')
	const [isSavingBarcodePrice, setIsSavingBarcodePrice] = useState(false)
	const [barcodePriceError, setBarcodePriceError] = useState('')
	const [barcodePriceNotice, setBarcodePriceNotice] = useState('')
	const [isBulkBarcodePriceFormOpen, setIsBulkBarcodePriceFormOpen] = useState(false)
	const [bulkBarcodeStockNo, setBulkBarcodeStockNo] = useState('')
	const [bulkBarcodePriceDraft, setBulkBarcodePriceDraft] = useState('')
	const [isSavingBulkBarcodePrice, setIsSavingBulkBarcodePrice] = useState(false)
	const [bulkBarcodePriceError, setBulkBarcodePriceError] = useState('')
	const [editingBarcodeCount, setEditingBarcodeCount] = useState('')
	const [barcodeCountDraft, setBarcodeCountDraft] = useState('')
	const [isSavingBarcodeCount, setIsSavingBarcodeCount] = useState(false)
	const [barcodeCountError, setBarcodeCountError] = useState('')
	const [barcodeCountNotice, setBarcodeCountNotice] = useState('')
	const [barcodeDeleteError, setBarcodeDeleteError] = useState('')
	const [barcodeDeleteNotice, setBarcodeDeleteNotice] = useState('')
	const [deletingBarcode, setDeletingBarcode] = useState('')
	const [stockSearch, setStockSearch] = useState('')
	const [stockCategory, setStockCategory] = useState('')
	const [editingReorderLevel, setEditingReorderLevel] = useState('')
	const [reorderLevelDraft, setReorderLevelDraft] = useState('')
	const [isSavingReorderLevel, setIsSavingReorderLevel] = useState(false)
	const [reorderLevelError, setReorderLevelError] = useState('')
	const [reorderLevelNotice, setReorderLevelNotice] = useState('')
	const [isLoading, setIsLoading] = useState(true)
	const [isManualStockHistoryLoading, setIsManualStockHistoryLoading] = useState(true)
	const [isBarcodeLoading, setIsBarcodeLoading] = useState(true)
	const [isStockInLoading, setIsStockInLoading] = useState(true)
	const [isStockOutLoading, setIsStockOutLoading] = useState(true)
	const [isSummaryLoading, setIsSummaryLoading] = useState(true)
	const [loadError, setLoadError] = useState('')
	const [manualStockHistoryError, setManualStockHistoryError] = useState('')
	const [barcodeLoadError, setBarcodeLoadError] = useState('')
	const [stockInLoadError, setStockInLoadError] = useState('')
	const [stockOutLoadError, setStockOutLoadError] = useState('')
	const [summaryLoadError, setSummaryLoadError] = useState('')
	useEffect(() => {
		let isCurrent = true

		const load = async () => {
			const [stockResult, barcodeResult, manualHistoryResult] = await Promise.all([
				listTafiAdminStockInventory(sessionToken),
				listTafiAdminStockInScans(sessionToken),
				listTafiAdminManualStockInventoryHistory(sessionToken)
			])
			if (!isCurrent) return
			setIsLoading(false)
			setIsManualStockHistoryLoading(false)
			setIsBarcodeLoading(false)
			if (stockResult.error) {
				setLoadError(stockResult.error.message)
			} else {
				setLoadError('')
				setStockItems(stockResult.data ?? [])
			}
			if (barcodeResult.error) {
				setBarcodeLoadError(barcodeResult.error.message)
			} else {
				setBarcodeLoadError('')
				setBarcodeScans(barcodeResult.data ?? [])
			}
			if (manualHistoryResult.error) {
				setManualStockHistoryError(manualHistoryResult.error.message)
			} else {
				setManualStockHistoryError('')
				setManualStockHistory(manualHistoryResult.data ?? [])
			}
		}

		load()
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	useEffect(() => {
		let isCurrent = true

		const loadStockInRecords = async () => {
			setIsStockInLoading(true)
			setStockInLoadError('')
			const { data, error } = await listTafiAdminStockInRecords(
				sessionToken,
				stockInMonth || null,
				stockInDay || null
			)
			if (!isCurrent) return
			setIsStockInLoading(false)
			if (error) {
				setStockInLoadError(error.message)
				return
			}
			setStockInRecords(data ?? [])
		}

		loadStockInRecords()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, stockInMonth, stockInDay])

	useEffect(() => {
		let isCurrent = true

		const loadStockOutRecords = async () => {
			setIsStockOutLoading(true)
			setStockOutLoadError('')
			const { data, error } = await listTafiAdminStockOutRecords(
				sessionToken,
				stockOutMonth || null
			)
			if (!isCurrent) return
			setIsStockOutLoading(false)
			if (error) {
				setStockOutLoadError(error.message)
				return
			}
			setStockOutRecords(data ?? [])
		}

		loadStockOutRecords()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, stockOutMonth])

	useEffect(() => {
		let isCurrent = true

		const loadSummaryRecords = async () => {
			setIsSummaryLoading(true)
			setSummaryLoadError('')
			const { data, error } = await listTafiAdminSummaryStockRecords(
				sessionToken,
				summaryMonth || null
			)
			if (!isCurrent) return
			setIsSummaryLoading(false)
			if (error) {
				setSummaryLoadError(error.message)
				return
			}

			setSummaryStockRecords(data ?? [])
		}

		loadSummaryRecords()
		return () => {
			isCurrent = false
		}
	}, [sessionToken, summaryMonth])

	const stockCategories = useMemo(
		() => [...new Set(stockItems.map((item) => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
		[stockItems]
	)

	const filteredStockItems = useMemo(() => {
		const query = stockSearch.trim().toLocaleLowerCase()
		return stockItems.filter((item) => {
			if (stockCategory && item.category !== stockCategory) return false
			if (!query) return true
			return [item.stock_no, item.item_description, item.unit_of_measure, item.category]
				.some((value) => value?.toLocaleLowerCase().includes(query))
		})
	}, [stockCategory, stockItems, stockSearch])

	const zeroAvailableStockItems = useMemo(
		() => stockItems.filter((item) => Number(item.available) === 0),
		[stockItems]
	)

	const filteredBarcodeScans = useMemo(() => {
		const query = barcodeSearch.trim().toLocaleLowerCase()
		const matchingItems = barcodeScans.filter((item) => {
			const hasPrice = hasBarcodeUnitPrice(item)
			if (barcodePriceFilter === 'priced' && !hasPrice) return false
			if (barcodePriceFilter === 'no-price' && hasPrice) return false
			if (!query) return true

			return [
				item.barcode,
				item.stock_no,
				item.item_description,
				item.unit_of_measure,
				item.scan_count,
				item.price,
				item.total_price
			].some((value) => String(value ?? '').toLocaleLowerCase().includes(query))
		})

		return [...matchingItems].sort((left, right) => {
			const leftIsZero = Number(left.scan_count) === 0
			const rightIsZero = Number(right.scan_count) === 0
			return Number(leftIsZero) - Number(rightIsZero)
		})
	}, [barcodePriceFilter, barcodeScans, barcodeSearch])

	const stockNumbersWithNoPricedBarcodes = useMemo(() => {
		const priceStatusByStockNo = new Map()
		barcodeScans.forEach((item) => {
			const stockNo = String(item.stock_no ?? '').trim()
			if (!stockNo) return

			priceStatusByStockNo.set(
				stockNo,
				(priceStatusByStockNo.get(stockNo) ?? true) && !hasBarcodeUnitPrice(item)
			)
		})

		return [...priceStatusByStockNo]
			.filter(([, allBarcodesUnpriced]) => allBarcodesUnpriced)
			.map(([stockNo]) => stockNo)
			.sort((left, right) => left.localeCompare(right))
	}, [barcodeScans])
	const unpricedBulkBarcodeCount = barcodeScans.filter(
		(item) => String(item.stock_no ?? '').trim() === bulkBarcodeStockNo && !hasBarcodeUnitPrice(item)
	).length

	const stockOutBranches = useMemo(
		() => [...new Set(stockOutRecords.map((record) => record.branch).filter(Boolean))]
			.sort((left, right) => left.localeCompare(right)),
		[stockOutRecords]
	)

	const filteredStockOutRecords = useMemo(
		() => stockOutBranch
			? stockOutRecords.filter((record) => record.branch === stockOutBranch)
			: stockOutRecords,
		[stockOutBranch, stockOutRecords]
	)

	const selectedManualStockItem = stockItems.find(
		(item) => item.stock_inventory_id === manualStockInventoryId
	)
	const selectedManualBarcodeStockItem = stockItems.find(
		(item) => item.stock_inventory_id === manualBarcodeStockInventoryId
	)

	const refreshBarcodeScans = async () => {
		setIsBarcodeLoading(true)
		setBarcodeLoadError('')
		const { data, error } = await listTafiAdminStockInScans(sessionToken)
		setIsBarcodeLoading(false)
		if (error) {
			setBarcodeLoadError(error.message)
			return
		}
		setBarcodeScans(data ?? [])
	}

	useEffect(() => {
		if (activeTab !== 'barcodes') return

		let isCurrent = true
		const refreshOnFocus = async () => {
			setIsBarcodeLoading(true)
			setBarcodeLoadError('')
			const { data, error } = await listTafiAdminStockInScans(sessionToken)
			if (!isCurrent) return
			setIsBarcodeLoading(false)
			if (error) {
				setBarcodeLoadError(error.message)
				return
			}
			setBarcodeScans(data ?? [])
		}

		void refreshOnFocus()
		window.addEventListener('focus', refreshOnFocus)
		return () => {
			isCurrent = false
			window.removeEventListener('focus', refreshOnFocus)
		}
	}, [activeTab, sessionToken])

	const editBarcodePrice = (item, mode) => {
		setEditingBarcodePrice(item.barcode)
		setEditingBarcodePriceMode(mode)
		const price = mode === 'per-item' ? item.price : item.total_price
		setBarcodePriceDraft(price === null || price === undefined ? '' : String(price))
		setBarcodePriceError('')
		setBarcodePriceNotice('')
	}

	const editBarcodeCount = (item) => {
		setEditingBarcodeCount(item.barcode)
		setBarcodeCountDraft(String(item.scan_count ?? 0))
		setBarcodeCountError('')
		setBarcodeCountNotice('')
	}

	const saveBarcodeCount = async (event, item) => {
		event.preventDefault()
		setBarcodeCountError('')
		setBarcodeCountNotice('')

		const countText = barcodeCountDraft.trim()
		const count = Number(countText)
		if (!/^\d+$/.test(countText) || !Number.isSafeInteger(count) || count > 99999999999) {
			setBarcodeCountError('Enter an item count from 0 to 99,999,999,999 as a whole number.')
			return
		}

		setIsSavingBarcodeCount(true)
		const { data, error } = await updateTafiAdminStockInScanCount(
			sessionToken,
			item.barcode,
			count
		)
		setIsSavingBarcodeCount(false)
		if (error) {
			setBarcodeCountError(error.message)
			return
		}

		const updatedCount = Number(data)
		if (data === null || data === undefined || !Number.isSafeInteger(updatedCount)
			|| updatedCount < 0 || updatedCount > 99999999999) {
			setBarcodeCountError('The item count was not returned after saving. Refresh Barcode Inventory to verify it.')
			return
		}

		const previousCount = Number(item.scan_count)
		const totalPrice = item.price === null || item.price === undefined
			? item.total_price
			: formatPriceCents(parsePriceCents(String(item.price)) * BigInt(updatedCount))
		setBarcodeScans((items) => items.map((scan) => (
			scan.barcode === item.barcode
				? { ...scan, scan_count: updatedCount, total_price: totalPrice }
				: scan
		)))
		setStockItems((items) => items.map((stockItem) => (
			stockItem.stock_no === item.stock_no
				? { ...stockItem, available: Number(stockItem.available ?? 0) + updatedCount - previousCount }
				: stockItem
		)))
		setEditingBarcodeCount('')
		setBarcodeCountNotice(`Item count updated for barcode ${item.barcode}.`)
	}

	const saveManualBarcode = async (event) => {
		event.preventDefault()
		setManualBarcodeError('')
		setManualBarcodeNotice('')

		const barcode = manualBarcodeValue.trim()
		if (!barcode) {
			setManualBarcodeError('Enter a barcode value.')
			return
		}
		const quantityText = manualBarcodeQuantity.trim()
		const quantity = Number(quantityText)
		if (!/^\d+$/.test(quantityText) || !Number.isSafeInteger(quantity)
			|| quantity < 1 || quantity > 99999999999) {
			setManualBarcodeError('Enter a quantity from 1 to 99,999,999,999 as a whole number.')
			return
		}
		if (!manualBarcodeStockInventoryId || !selectedManualBarcodeStockItem) {
			setManualBarcodeError('Select an inventory item.')
			return
		}
		if (barcodeScans.some((item) => item.barcode === barcode)) {
			setManualBarcodeError(`Barcode ${barcode} already exists in Barcode Inventory.`)
			return
		}

		setIsSavingManualBarcode(true)
		const { data, error } = await addTafiAdminManualBarcodeInventory(
			sessionToken,
			barcode,
			manualBarcodeStockInventoryId,
			quantity
		)
		setIsSavingManualBarcode(false)
		if (error) {
			setManualBarcodeError(error.message)
			return
		}

		const savedBarcode = Array.isArray(data) ? data[0] : null
		if (!savedBarcode || savedBarcode.barcode !== barcode
			|| Number(savedBarcode.scan_count) !== quantity) {
			setManualBarcodeError('The barcode item was not confirmed after saving. Refresh Barcode Inventory to verify it.')
			return
		}

		setBarcodeScans((items) => [...items, savedBarcode])
		setStockItems((items) => items.map((item) => (
			item.stock_no === savedBarcode.stock_no
				? { ...item, available: Number(item.available ?? 0) + quantity }
				: item
		)))
		setManualBarcodeValue('')
		setManualBarcodeQuantity('1')
		setManualBarcodeNotice(`Barcode ${barcode} added with quantity ${quantity}.`)
	}

	const deleteBarcode = async (item) => {
		if (Number(item.scan_count) !== 0) {
			setBarcodeDeleteError('Only barcode items with a count of zero can be deleted.')
			return
		}
		if (!await confirm({
			title: 'Delete this barcode?',
			message: `Delete barcode ${item.barcode}? This removes it from Barcode Inventory; stock-in history will be kept.`,
			confirmLabel: 'Delete'
		})) {
			return
		}

		setBarcodeDeleteError('')
		setBarcodeDeleteNotice('')
		setDeletingBarcode(item.barcode)
		const { data, error } = await deleteTafiAdminStockInScan(sessionToken, item.barcode)
		setDeletingBarcode('')
		if (error) {
			setBarcodeDeleteError(error.message)
			return
		}
		if (data !== item.barcode) {
			setBarcodeDeleteError('The barcode deletion was not confirmed. Refresh Barcode Inventory to verify it.')
			return
		}

		setBarcodeScans((items) => items.filter((scan) => scan.barcode !== item.barcode))
		setBarcodeDeleteNotice(`Barcode ${item.barcode} deleted. Stock-in history was kept.`)
	}

	const editReorderLevel = (item) => {
		setEditingReorderLevel(item.stock_inventory_id)
		setReorderLevelDraft(String(item.re_order_level ?? 0))
		setReorderLevelError('')
		setReorderLevelNotice('')
	}

	const saveReorderLevel = async (event, item) => {
		event.preventDefault()
		setReorderLevelError('')
		setReorderLevelNotice('')

		const valueText = reorderLevelDraft.trim()
		const value = Number(valueText)
		const decimalPart = valueText.split('.')[1]
		if (!valueText || !Number.isFinite(value) || value < 0 || value > 99999999999.999
			|| (decimalPart && decimalPart.length > 3)) {
			setReorderLevelError('Enter a re-order level from 0 to 99,999,999,999.999 with no more than three decimal places.')
			return
		}

		setIsSavingReorderLevel(true)
		const { data, error } = await updateTafiAdminStockReorderLevel(
			sessionToken,
			item.stock_inventory_id,
			value
		)
		setIsSavingReorderLevel(false)
		if (error) {
			setReorderLevelError(error.message)
			return
		}

		const updatedReorderLevel = Number(data)
		if (data === null || data === undefined || !Number.isFinite(updatedReorderLevel)) {
			setReorderLevelError('The re-order level was not returned after saving. Refresh the page to verify it.')
			return
		}

		setStockItems((items) => items.map((stockItem) => (
			stockItem.stock_inventory_id === item.stock_inventory_id
				? { ...stockItem, re_order_level: updatedReorderLevel }
				: stockItem
		)))
		setEditingReorderLevel('')
		setReorderLevelNotice(`Re-order level saved for ${item.stock_no}.`)
	}

	const saveBarcodePrice = async (event, item) => {
		event.preventDefault()
		setBarcodePriceError('')
		setBarcodePriceNotice('')

		const priceText = barcodePriceDraft.trim()
		const priceLabel = editingBarcodePriceMode === 'per-item' ? 'per item price' : 'total price'
		if (priceText && !/^\d{1,29}(?:\.\d{1,2})?$/.test(priceText)) {
			setBarcodePriceError(`Enter a ${priceLabel} with up to 29 digits before the decimal and two decimal places.`)
			return
		}

		let totalPrice = priceText || null
		if (priceText && editingBarcodePriceMode === 'per-item') {
			const itemCountText = String(item.scan_count)
			if (!/^\d+$/.test(itemCountText) || BigInt(itemCountText) <= 0n) {
				setBarcodePriceError('Stock in at least one item before setting its per item price.')
				return
			}

			const calculatedTotalPriceCents = parsePriceCents(priceText) * BigInt(itemCountText)
			if (calculatedTotalPriceCents > maximumBarcodeTotalPriceCents) {
				setBarcodePriceError('The calculated total price exceeds the supported limit.')
				return
			}
			totalPrice = formatPriceCents(calculatedTotalPriceCents)
		}

		setIsSavingBarcodePrice(true)
		const { data, error } = await updateTafiAdminStockBarcodeTotalPrice(
			sessionToken,
			item.barcode,
			totalPrice
		)
		setIsSavingBarcodePrice(false)
		if (error) {
			setBarcodePriceError(error.message)
			return
		}

		const updatedTotalPrice = Array.isArray(data) ? data[0] : null
		if (!updatedTotalPrice) {
			setBarcodePriceError('The updated price was not returned after saving. Refresh Barcode Inventory to verify it.')
			return
		}

		setBarcodeScans((items) => items.map((scan) => (
			scan.barcode === item.barcode
				? {
					...scan,
					price: updatedTotalPrice.price,
					total_price: updatedTotalPrice.total_price
				}
				: scan
		)))
		setEditingBarcodePrice('')
		setBarcodePriceNotice(`${editingBarcodePriceMode === 'per-item' ? 'Per item price' : 'Total price'} saved for barcode ${item.barcode}.`)
	}

	const saveBulkBarcodePrice = async (event) => {
		event.preventDefault()
		setBulkBarcodePriceError('')
		setBarcodePriceNotice('')

		const stockNo = bulkBarcodeStockNo.trim()
		const priceText = bulkBarcodePriceDraft.trim()
		if (!stockNo) {
			setBulkBarcodePriceError('Select a stock number.')
			return
		}
		if (!priceText || !/^\d{1,29}(?:\.\d{1,2})?$/.test(priceText)) {
			setBulkBarcodePriceError('Enter a per item price with up to 29 digits before the decimal and two decimal places.')
			return
		}

		const stockScans = barcodeScans.filter(
			(item) => String(item.stock_no ?? '').trim() === stockNo
		)
		const matchingScans = stockScans.filter((item) => !hasBarcodeUnitPrice(item))
		if (matchingScans.length !== stockScans.length) {
			setBulkBarcodePriceError(`Some barcodes for stock number ${stockNo} already have a price. Refresh and select a stock number with no priced barcodes.`)
			return
		}
		if (!matchingScans.length) {
			setBulkBarcodePriceError(`All barcode items for stock number ${stockNo} already have a per item price.`)
			return
		}

		const priceCents = parsePriceCents(priceText)
		const invalidScan = matchingScans.find((item) => {
			const countText = String(item.scan_count ?? '')
			if (!/^\d+$/.test(countText) || BigInt(countText) <= 0n) return true
			return priceCents * BigInt(countText) > maximumBarcodeTotalPriceCents
		})
		if (invalidScan) {
			setBulkBarcodePriceError(
				`Barcode ${invalidScan.barcode} must have a positive item count and a total price within the supported limit.`
			)
			return
		}

		setIsSavingBulkBarcodePrice(true)
		const { data, error } = await updateTafiAdminStockBarcodePricesByStockNo(
			sessionToken,
			stockNo,
			formatPriceCents(priceCents)
		)
		setIsSavingBulkBarcodePrice(false)
		if (error) {
			setBulkBarcodePriceError(error.message)
			return
		}

		const updatedCount = Array.isArray(data) ? Number(data[0]?.updated_count) : NaN
		if (updatedCount !== matchingScans.length) {
			setBulkBarcodePriceError('The bulk price update could not be confirmed. Refresh Barcode Inventory to verify it.')
			return
		}

		const unitPrice = formatPriceCents(priceCents)
		setBarcodeScans((items) => items.map((item) => (
			String(item.stock_no ?? '').trim() === stockNo && !hasBarcodeUnitPrice(item)
				? {
					...item,
					price: unitPrice,
					total_price: formatPriceCents(priceCents * BigInt(item.scan_count))
				}
				: item
		)))
		setIsBulkBarcodePriceFormOpen(false)
		setBulkBarcodePriceDraft('')
		setBarcodePriceNotice(`Per item price updated for ${updatedCount} barcodes with stock number ${stockNo}.`)
	}

	const refreshManualStockHistory = async () => {
		setIsManualStockHistoryLoading(true)
		setManualStockHistoryError('')
		const { data, error } = await listTafiAdminManualStockInventoryHistory(sessionToken)
		setIsManualStockHistoryLoading(false)
		if (error) {
			setManualStockHistoryError(error.message)
			return
		}
		setManualStockHistory(data ?? [])
	}

	const toggleManualStockForm = () => {
		setIsManualStockFormOpen((isOpen) => !isOpen)
		setManualStockInventoryId('')
		setManualStockQuantity('')
		setManualStockError('')
		setManualStockNotice('')
	}

	const handleManualStockSubmit = async (event) => {
		event.preventDefault()
		setManualStockError('')
		setManualStockNotice('')

		const quantity = Number(manualStockQuantity)
		if (!selectedManualStockItem || !Number.isSafeInteger(quantity) || quantity <= 0) {
			setManualStockError('Choose a stock number and enter a whole quantity greater than zero.')
			return
		}

		setIsSavingManualStock(true)
		const { data, error } = await addTafiAdminManualStockInventory(
			sessionToken,
			manualStockInventoryId,
			quantity,
			getLocalDateInputValue()
		)
		setIsSavingManualStock(false)
		if (error) {
			setManualStockError(error.message)
			return
		}

		const nextAvailable = Number(data)
		if (data === null || data === undefined || !Number.isFinite(nextAvailable)) {
			setManualStockError('Stock was added, but the updated balance was not returned. Refresh the page to reload it.')
			return
		}

		setStockItems((items) => items.map((item) => (
			item.stock_inventory_id === manualStockInventoryId
				? { ...item, available: nextAvailable }
				: item
		)))
		await refreshManualStockHistory()
		setManualStockNotice(
			`Added ${quantity} to ${selectedManualStockItem.stock_no}. Available is now ${nextAvailable}.`
		)
		setIsManualStockFormOpen(false)
		setManualStockInventoryId('')
		setManualStockQuantity('')
	}

	const refreshStockInRecords = async () => {
		setIsStockInLoading(true)
		setStockInLoadError('')
		const { data, error } = await listTafiAdminStockInRecords(
			sessionToken,
			stockInMonth || null,
			stockInDay || null
		)
		setIsStockInLoading(false)
		if (error) {
			setStockInLoadError(error.message)
			return
		}
		setStockInRecords(data ?? [])
	}

	const refreshStockOutRecords = async () => {
		setIsStockOutLoading(true)
		setStockOutLoadError('')
		const { data, error } = await listTafiAdminStockOutRecords(
			sessionToken,
			stockOutMonth || null
		)
		setIsStockOutLoading(false)
		if (error) {
			setStockOutLoadError(error.message)
			return
		}
		setStockOutRecords(data ?? [])
	}

	const exportStockOnHand = async () => {
		setIsExportingStock(true)
		setStockExportError('')
		try {
			const { default: ExcelJS } = await import('exceljs')
			const workbook = new ExcelJS.Workbook()
			const worksheet = workbook.addWorksheet('Stock on Hand')
			worksheet.columns = [
				{ header: 'Stock no.', key: 'stockNo', width: 18 },
				{ header: 'Item description', key: 'description', width: 48 },
				{ header: 'Unit of measure', key: 'unit', width: 22 },
				{ header: 'Available', key: 'available', width: 16 },
				{ header: 'Re-order level', key: 'reorderLevel', width: 18 }
			]
			worksheet.addRows(stockItems.map((item) => ({
				stockNo: item.stock_no ?? '',
				description: item.item_description ?? '',
				unit: item.unit_of_measure ?? '',
				available: item.available ?? null,
				reorderLevel: item.re_order_level ?? 0
			})))
			worksheet.getRow(1).font = { bold: true }
			worksheet.autoFilter = 'A1:E1'
			worksheet.views = [{ state: 'frozen', ySplit: 1 }]

			const workbookBuffer = await workbook.xlsx.writeBuffer()
			const fileDate = new Date().toISOString().slice(0, 10)
			const fileName = `tafi-stock-on-hand-${fileDate}.xlsx`
			const downloadUrl = URL.createObjectURL(new Blob([workbookBuffer], {
				type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
			}))
			const link = document.createElement('a')
			link.href = downloadUrl
			link.download = fileName
			document.body.appendChild(link)
			link.click()
			link.remove()
			URL.revokeObjectURL(downloadUrl)
		} catch (error) {
			setStockExportError(
				error instanceof Error ? `Could not export stock on hand: ${error.message}` : 'Could not export stock on hand.'
			)
		} finally {
			setIsExportingStock(false)
		}
	}

	const exportBarcodeInventory = async () => {
		setIsExportingBarcodeInventory(true)
		setBarcodeExportError('')
		try {
			const { default: ExcelJS } = await import('exceljs')
			const workbook = new ExcelJS.Workbook()
			const worksheet = workbook.addWorksheet('Barcode Inventory')
			worksheet.columns = [
				{ header: 'Barcode', key: 'barcode', width: 24 },
				{ header: 'Created at', key: 'createdAt', width: 24 },
				{ header: 'Stock no.', key: 'stockNo', width: 18 },
				{ header: 'Item description', key: 'description', width: 48 },
				{ header: 'Unit of measure', key: 'unit', width: 22 },
				{ header: 'Per item price', key: 'price', width: 18 }
			]
			worksheet.addRows(barcodeScans.map((item) => ({
				barcode: item.barcode ?? '',
				createdAt: getBarcodeCreatedAtDate(item.created_at),
				stockNo: item.stock_no ?? '',
				description: item.item_description ?? '',
				unit: item.unit_of_measure ?? '',
				price: hasBarcodeUnitPrice(item) ? Number(item.price) : null
			})))
			worksheet.getRow(1).font = { bold: true }
			worksheet.getColumn(2).numFmt = 'yyyy-mm-dd'
			worksheet.getColumn(6).numFmt = '#,##0.00'
			worksheet.autoFilter = 'A1:F1'
			worksheet.views = [{ state: 'frozen', ySplit: 1 }]

			const workbookBuffer = await workbook.xlsx.writeBuffer()
			const fileName = `tafi-barcode-inventory-${getLocalDateInputValue()}.xlsx`
			const downloadUrl = URL.createObjectURL(new Blob([workbookBuffer], {
				type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
			}))
			const link = document.createElement('a')
			link.href = downloadUrl
			link.download = fileName
			document.body.appendChild(link)
			link.click()
			link.remove()
			URL.revokeObjectURL(downloadUrl)
		} catch (error) {
			setBarcodeExportError(
				error instanceof Error
					? `Could not export barcode inventory: ${error.message}`
					: 'Could not export barcode inventory.'
			)
		} finally {
			setIsExportingBarcodeInventory(false)
		}
	}

	const renderBarcodePriceCell = (item, mode) => {
		const isPerItemPrice = mode === 'per-item'
		const priceLabel = isPerItemPrice ? 'Per item price' : 'Total price'
		const price = isPerItemPrice ? item.price : item.total_price

		if (!isPerItemPrice) {
			return <td className="tafi-barcode-price-cell">{formatBarcodePrice(price)}</td>
		}

		return (
			<td className="tafi-barcode-price-cell">
				{editingBarcodePrice === item.barcode && editingBarcodePriceMode === mode ? (
					<form
						className="tafi-barcode-price-editor"
						onSubmit={(event) => saveBarcodePrice(event, item)}
					>
						<input
							type="text"
							inputMode="decimal"
							maxLength={32}
							value={barcodePriceDraft}
							onChange={(event) => setBarcodePriceDraft(event.target.value)}
							aria-label={`${priceLabel} for barcode ${item.barcode}`}
							placeholder="Not set"
							disabled={isSavingBarcodePrice}
							autoFocus
						/>
						<button
							type="submit"
							className="tafi-barcode-price-action"
							aria-label={`Save ${priceLabel.toLocaleLowerCase()} for barcode ${item.barcode}`}
							title={`Save ${priceLabel.toLocaleLowerCase()}`}
							disabled={isSavingBarcodePrice}
						>
							<Check size={16} aria-hidden="true" />
						</button>
						<button
							type="button"
							className="tafi-barcode-price-action"
							aria-label={`Cancel ${priceLabel.toLocaleLowerCase()} edit for barcode ${item.barcode}`}
							title="Cancel"
							onClick={() => setEditingBarcodePrice('')}
							disabled={isSavingBarcodePrice}
						>
							<X size={16} aria-hidden="true" />
						</button>
					</form>
				) : (
					<div className="tafi-barcode-price-display">
						<span>{formatBarcodePrice(price)}</span>
						<button
							type="button"
							className="tafi-barcode-price-action"
							aria-label={`Edit ${priceLabel.toLocaleLowerCase()} for barcode ${item.barcode}`}
							title={`Edit ${priceLabel.toLocaleLowerCase()}`}
							onClick={() => editBarcodePrice(item, mode)}
						>
							<Pencil size={15} aria-hidden="true" />
						</button>
					</div>
				)}
			</td>
		)
	}

	const renderBarcodeCountCell = (item) => (
		<td className="tafi-barcode-price-cell">
			{editingBarcodeCount === item.barcode ? (
				<form
					className="tafi-barcode-price-editor"
					onSubmit={(event) => saveBarcodeCount(event, item)}
				>
					<input
						type="number"
						min="0"
						max="99999999999"
						step="1"
						value={barcodeCountDraft}
						onChange={(event) => setBarcodeCountDraft(event.target.value)}
						aria-label={`Item count for barcode ${item.barcode}`}
						disabled={isSavingBarcodeCount}
						autoFocus
					/>
					<button
						type="submit"
						className="tafi-barcode-price-action"
						aria-label={`Save item count for barcode ${item.barcode}`}
						title="Save item count"
						disabled={isSavingBarcodeCount}
					>
						<Check size={16} aria-hidden="true" />
					</button>
					<button
						type="button"
						className="tafi-barcode-price-action"
						aria-label={`Cancel item count edit for barcode ${item.barcode}`}
						title="Cancel"
						onClick={() => setEditingBarcodeCount('')}
						disabled={isSavingBarcodeCount}
					>
						<X size={16} aria-hidden="true" />
					</button>
				</form>
			) : (
				<div className="tafi-barcode-price-display">
					<span>{item.scan_count}</span>
					<button
						type="button"
						className="tafi-barcode-price-action"
						aria-label={`Edit item count for barcode ${item.barcode}`}
						title="Edit item count"
						onClick={() => editBarcodeCount(item)}
						disabled={isSavingBarcodeCount}
					>
						<Pencil size={15} aria-hidden="true" />
					</button>
				</div>
			)}
		</td>
	)

	return (
		<div className="tafi-admin-section accountant-inventory-section">
			<div className="accountant-inventory-tabs" role="tablist" aria-label="Stock inventory">
				<button
					type="button"
					id="tafi-stock-overview-tab"
					className={`accountant-inventory-tab${activeTab === 'overview' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'overview'}
					aria-controls="tafi-stock-overview-panel"
					onClick={() => setActiveTab('overview')}
				>
					Overview
				</button>
				<button
					type="button"
					id="tafi-stock-inventory-tab"
					className={`accountant-inventory-tab${activeTab === 'stock' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'stock'}
					aria-controls="tafi-stock-inventory-panel"
					onClick={() => setActiveTab('stock')}
				>
					Stock on hand
				</button>
				<button
					type="button"
					id="tafi-stock-batches-tab"
					className={`accountant-inventory-tab${activeTab === 'batches' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'batches'}
					aria-controls="tafi-stock-batches-panel"
					onClick={() => setActiveTab('batches')}
				>
					Batches (FIFO)
				</button>
				<button
					type="button"
					id="tafi-stock-card-tab"
					className={`accountant-inventory-tab${activeTab === 'stockCard' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'stockCard'}
					aria-controls="tafi-stock-card-panel"
					onClick={() => setActiveTab('stockCard')}
				>
					Stock Card
				</button>
				<button
					type="button"
					id="tafi-barcode-inventory-tab"
					className={`accountant-inventory-tab${activeTab === 'barcodes' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'barcodes'}
					aria-controls="tafi-barcode-inventory-panel"
					onClick={() => setActiveTab('barcodes')}
				>
					Barcodes
				</button>
				<button
					type="button"
					id="tafi-stock-records-tab"
					className={`accountant-inventory-tab${activeTab === 'records' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'records'}
					aria-controls="tafi-stock-records-panel"
					onClick={() => setActiveTab('records')}
				>
					Stock Records
				</button>
				<button
					type="button"
					id="tafi-barcode-generator-tab"
					className={`accountant-inventory-tab${activeTab === 'barcodeGenerator' ? ' active' : ''}`}
					role="tab"
					aria-selected={activeTab === 'barcodeGenerator'}
					aria-controls="tafi-barcode-generator-panel"
					onClick={() => setActiveTab('barcodeGenerator')}
				>
					Barcode Generator
				</button>
			</div>
			<div
				id="tafi-stock-inventory-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-inventory-tab"
				hidden={activeTab !== 'stock'}
			>
				<button
					type="button"
					className="tafi-stock-zero-available-card"
					aria-haspopup="dialog"
					aria-expanded={isZeroAvailableModalOpen}
					aria-controls="tafi-zero-available-dialog"
					onClick={() => setIsZeroAvailableModalOpen(true)}
					disabled={isLoading || Boolean(loadError)}
				>
					<span>Items with zero available</span>
					<strong>{isLoading || loadError ? '—' : zeroAvailableStockItems.length}</strong>
				</button>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Stock on hand</h2>
						<p>
							{filteredStockItems.length === stockItems.length
								? `${stockItems.length} item${stockItems.length === 1 ? '' : 's'}`
								: `${filteredStockItems.length} of ${stockItems.length} items`}
						</p>
					</div>
					<div className="tafi-stock-inventory-actions">
					<button
						type="button"
						className="accountant-inventory-add-toggle"
						onClick={exportStockOnHand}
						disabled={isExportingStock || isLoading || Boolean(loadError) || !stockItems.length}
					>
						<Download size={16} aria-hidden="true" />
						{isExportingStock ? 'Preparing Excel...' : 'Download Excel (.xlsx)'}
					</button>
					<button
						type="button"
						className={`accountant-inventory-add-toggle${isManualStockFormOpen ? ' open' : ''}`}
						aria-expanded={isManualStockFormOpen}
						onClick={toggleManualStockForm}
						disabled={isSavingManualStock || isLoading || Boolean(loadError) || !stockItems.length}
					>
						+ Add manually
					</button>
					<button
						type="button"
						className={`accountant-inventory-add-toggle tafi-manual-stock-history-toggle${isManualStockHistoryOpen ? ' open' : ''}`}
						onClick={() => setIsManualStockHistoryOpen((isOpen) => !isOpen)}
						aria-label={isManualStockHistoryOpen ? 'Hide manual stock addition history' : 'Show manual stock addition history'}
						aria-expanded={isManualStockHistoryOpen}
						aria-controls="tafi-manual-stock-history"
						title={isManualStockHistoryOpen ? 'Hide manual stock addition history' : 'Show manual stock addition history'}
						disabled={isManualStockHistoryLoading}
					>
						<History size={18} aria-hidden="true" />
					</button>
					</div>
				</div>
				{stockExportError && <p className="accountant-inventory-error" role="alert">{stockExportError}</p>}

				{isManualStockFormOpen && (
					<FormModal
						title="Add stock manually"
						subtitle="Choose a stock item and enter the quantity to add. Barcode inventory is not required."
						icon={PackagePlus}
						busy={isSavingManualStock}
						onClose={toggleManualStockForm}
					>
						<form className="accountant-inventory-form" onSubmit={handleManualStockSubmit}>
							{manualStockError && <p className="accountant-inventory-error" role="alert">{manualStockError}</p>}
							<label>
								<span>Stock no.</span>
								<select
									value={manualStockInventoryId}
									onChange={(event) => setManualStockInventoryId(event.target.value)}
									required
								>
									<option value="">Select a stock number</option>
									{stockItems.map((item) => (
										<option key={item.stock_inventory_id} value={item.stock_inventory_id}>
											{item.stock_no}
										</option>
									))}
								</select>
							</label>
							<label className="accountant-inventory-description">
								<span>Item description</span>
								<input
									value={selectedManualStockItem?.item_description ?? ''}
									placeholder="Select a stock number first"
									readOnly
								/>
							</label>
							<label>
								<span>Unit of measure</span>
								<input
									value={selectedManualStockItem?.unit_of_measure ?? ''}
									placeholder="Select a stock number first"
									readOnly
								/>
							</label>
							<label>
								<span>Quantity to add</span>
								<input
									type="number"
									min="1"
									max="99999999999"
									step="1"
									value={manualStockQuantity}
									onChange={(event) => setManualStockQuantity(event.target.value)}
									required
								/>
							</label>
							<div className="fm-actions">
								<button type="button" onClick={toggleManualStockForm} disabled={isSavingManualStock}>Cancel</button>
								<button
									type="submit"
									className="accountant-inventory-submit"
									disabled={isSavingManualStock || !selectedManualStockItem}
								>
									{isSavingManualStock ? 'Saving...' : 'Add stock'}
								</button>
							</div>
						</form>
					</FormModal>
				)}
				{manualStockError && !isManualStockFormOpen && <p className="accountant-inventory-error" role="alert">{manualStockError}</p>}
				{manualStockNotice && <p className="accountant-inventory-notice" role="status">{manualStockNotice}</p>}

				{loadError && <p className="accountant-inventory-error" role="alert">{loadError}</p>}
				{reorderLevelError && <p className="accountant-inventory-error" role="alert">{reorderLevelError}</p>}
				{reorderLevelNotice && <p className="accountant-inventory-notice" role="status">{reorderLevelNotice}</p>}

				{isLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading stock inventory...</p>
				) : stockItems.length ? (
					<>
						<div className="tafi-stock-inventory-filters" role="search" aria-label="Filter stock inventory">
							<label>
								<span>Search items</span>
								<input
									type="search"
									value={stockSearch}
									onChange={(event) => setStockSearch(event.target.value)}
									placeholder="Search stock no., description, or unit"
								/>
							</label>
							<label>
								<span>Category</span>
								<select value={stockCategory} onChange={(event) => setStockCategory(event.target.value)}>
									<option value="">All categories</option>
									{stockCategories.map((category) => (
										<option key={category} value={category}>{category}</option>
									))}
								</select>
							</label>
						</div>
						{filteredStockItems.length ? (
							<div className="accountant-inventory-table-wrap">
								<table className="accountant-inventory-table">
									<thead>
										<tr>
											<th scope="col">Stock no.</th>
											<th scope="col">Item description</th>
											<th scope="col">Unit of measure</th>
											<th scope="col">Available</th>
											<th scope="col">Re-order level</th>
										</tr>
									</thead>
									<tbody>
										{filteredStockItems.map((item) => (
											<tr
												key={item.stock_inventory_id}
												className={Number(item.available) === 0 ? 'accountant-inventory-row-zero-stock' : undefined}
											>
												<td>{item.stock_no}</td>
												<td>{item.item_description}</td>
												<td>{item.unit_of_measure}</td>
												<td>{item.available}</td>
												<td className="tafi-stock-reorder-level-cell">
													{editingReorderLevel === item.stock_inventory_id ? (
														<form
															className="tafi-stock-reorder-level-editor"
															onSubmit={(event) => saveReorderLevel(event, item)}
														>
															<input
																type="number"
																min="0"
																max="99999999999.999"
																step="0.001"
																value={reorderLevelDraft}
																onChange={(event) => setReorderLevelDraft(event.target.value)}
																aria-label={`Re-order level for ${item.stock_no}`}
																disabled={isSavingReorderLevel}
																autoFocus
															/>
															<button
																type="submit"
																className="tafi-barcode-price-action"
																aria-label={`Save re-order level for ${item.stock_no}`}
																title="Save re-order level"
																disabled={isSavingReorderLevel}
															>
																<Check size={16} aria-hidden="true" />
															</button>
															<button
																type="button"
																className="tafi-barcode-price-action"
																aria-label={`Cancel re-order level edit for ${item.stock_no}`}
																title="Cancel"
																onClick={() => setEditingReorderLevel('')}
																disabled={isSavingReorderLevel}
															>
																<X size={16} aria-hidden="true" />
															</button>
														</form>
													) : (
														<div className="tafi-stock-reorder-level-display">
															<span>{item.re_order_level ?? 0}</span>
															<button
																type="button"
																className="tafi-barcode-price-action"
																aria-label={`Edit re-order level for ${item.stock_no}`}
																title="Edit re-order level"
																onClick={() => editReorderLevel(item)}
																disabled={isSavingReorderLevel}
															>
																<Pencil size={15} aria-hidden="true" />
															</button>
														</div>
													)}
												</td>
												<td>{formatBarcodePrice(item.total_price)}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						) : (
							<p className="accountant-inventory-empty">No stock items match those filters.</p>
						)}
					</>
				) : loadError ? null : (
					<p className="accountant-inventory-empty">No stock items have been added yet.</p>
				)}

				{isManualStockHistoryOpen && (
					<div
						className="tafi-manual-history-backdrop"
						role="presentation"
						onMouseDown={(event) => {
							if (event.target === event.currentTarget) setIsManualStockHistoryOpen(false)
						}}
					>
						<section
							id="tafi-manual-stock-history"
							className="tafi-manual-history-dialog"
							role="dialog"
							aria-modal="true"
							aria-labelledby="tafi-manual-stock-history-title"
							onKeyDown={(event) => {
								if (event.key === 'Escape') setIsManualStockHistoryOpen(false)
							}}
						>
							<div className="tafi-manual-history-heading">
								<div>
									<h2 id="tafi-manual-stock-history-title">Manual stock addition history</h2>
									<p>
										{manualStockHistory.length} addition{manualStockHistory.length === 1 ? '' : 's'}
									</p>
								</div>
								<div className="tafi-manual-history-actions">
									<button
										type="button"
										className="accountant-inventory-add-toggle"
										onClick={refreshManualStockHistory}
										disabled={isManualStockHistoryLoading}
									>
										{isManualStockHistoryLoading ? 'Refreshing...' : 'Refresh'}
									</button>
									<button
										type="button"
										className="payroll-xlsx-dialog-close"
										aria-label="Close manual stock addition history"
										onClick={() => setIsManualStockHistoryOpen(false)}
										autoFocus
									>
										<X size={18} aria-hidden="true" />
									</button>
								</div>
							</div>
							{manualStockHistoryError && (
								<p className="accountant-inventory-error" role="alert">{manualStockHistoryError}</p>
							)}
							{isManualStockHistoryLoading ? (
								<p className="accountant-inventory-empty" role="status">Loading manual stock history...</p>
							) : manualStockHistoryError ? null : manualStockHistory.length ? (
								<div className="accountant-inventory-table-wrap tafi-manual-history-table-wrap">
									<table className="accountant-inventory-table">
										<thead>
											<tr>
												<th scope="col">Stock no.</th>
												<th scope="col">Item description</th>
												<th scope="col">Unit of measure</th>
												<th scope="col">Manually added</th>
												<th scope="col">Date</th>
											</tr>
										</thead>
										<tbody>
											{manualStockHistory.map((record) => (
												<tr key={record.history_id}>
													<td>{record.stock_no}</td>
													<td>{record.item_description}</td>
													<td>{record.unit_of_measure}</td>
													<td>{record.manually_add}</td>
													<td>{formatRecordDate(record.date)}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							) : (
								<p className="accountant-inventory-empty">No manual stock additions have been recorded yet.</p>
							)}
						</section>
					</div>
				)}
				{isZeroAvailableModalOpen && (
					<div
						className="tafi-manual-history-backdrop"
						role="presentation"
						onMouseDown={(event) => {
							if (event.target === event.currentTarget) setIsZeroAvailableModalOpen(false)
						}}
					>
						<section
							id="tafi-zero-available-dialog"
							className="tafi-manual-history-dialog"
							role="dialog"
							aria-modal="true"
							aria-labelledby="tafi-zero-available-title"
							onKeyDown={(event) => {
								if (event.key === 'Escape') setIsZeroAvailableModalOpen(false)
							}}
						>
							<div className="tafi-manual-history-heading">
								<div>
									<h2 id="tafi-zero-available-title">Items with zero available</h2>
									<p>
										{zeroAvailableStockItems.length} item{zeroAvailableStockItems.length === 1 ? '' : 's'}
									</p>
								</div>
								<div className="tafi-manual-history-actions">
									<button
										type="button"
										className="payroll-xlsx-dialog-close"
										aria-label="Close zero-available items"
										onClick={() => setIsZeroAvailableModalOpen(false)}
										autoFocus
									>
										<X size={18} aria-hidden="true" />
									</button>
								</div>
							</div>
							{zeroAvailableStockItems.length ? (
								<div className="accountant-inventory-table-wrap tafi-manual-history-table-wrap">
									<table className="accountant-inventory-table">
										<thead>
											<tr>
												<th scope="col">Stock no.</th>
												<th scope="col">Item description</th>
												<th scope="col">Unit of measure</th>
												<th scope="col">Available</th>
											</tr>
										</thead>
										<tbody>
											{zeroAvailableStockItems.map((item) => (
												<tr key={item.stock_inventory_id} className="accountant-inventory-row-zero-stock">
													<td>{item.stock_no}</td>
													<td>{item.item_description}</td>
													<td>{item.unit_of_measure}</td>
													<td>{item.available}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							) : (
								<p className="accountant-inventory-empty">No items currently have zero available stock.</p>
							)}
						</section>
					</div>
				)}
			</div>
			<div
				id="tafi-barcode-inventory-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-barcode-inventory-tab"
				hidden={activeTab !== 'barcodes'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Barcode inventory</h2>
						<p>
							{filteredBarcodeScans.length === barcodeScans.length
								? `${barcodeScans.length} barcode item${barcodeScans.length === 1 ? '' : 's'}`
								: `${filteredBarcodeScans.length} of ${barcodeScans.length} barcode items`}
						</p>
					</div>
					<div className="tafi-stock-inventory-actions">
						<button
							type="button"
							className={`accountant-inventory-add-toggle${isManualBarcodeFormOpen ? ' open' : ''}`}
							onClick={() => {
								setIsManualBarcodeFormOpen(true)
								setManualBarcodeError('')
								setManualBarcodeNotice('')
							}}
							aria-expanded={isManualBarcodeFormOpen}
							aria-controls="tafi-manual-barcode-form"
							disabled={isSavingManualBarcode || isLoading || Boolean(loadError) || !stockItems.length}
						>
							+ Add manually
						</button>
						<button
							type="button"
							className="accountant-inventory-add-toggle"
							onClick={exportBarcodeInventory}
							disabled={
								isExportingBarcodeInventory
								|| isBarcodeLoading
								|| Boolean(barcodeLoadError)
								|| !barcodeScans.length
							}
						>
							<Download size={16} aria-hidden="true" />
							{isExportingBarcodeInventory ? 'Preparing Excel...' : 'Download Excel (.xlsx)'}
						</button>
						<button
							type="button"
							className="accountant-inventory-add-toggle"
							onClick={refreshBarcodeScans}
							disabled={isBarcodeLoading}
						>
							{isBarcodeLoading ? 'Refreshing...' : 'Refresh'}
						</button>
					</div>
				</div>
				{barcodeLoadError && (
					<p className="accountant-inventory-error" role="alert">{barcodeLoadError}</p>
				)}
				{barcodeExportError && (
					<p className="accountant-inventory-error" role="alert">{barcodeExportError}</p>
				)}
				{isManualBarcodeFormOpen && (
					<FormModal
						title="Add barcode manually"
						subtitle="Enter the barcode, select its inventory item, and set the quantity. This adds the quantity to available TAFI stock."
						icon={ScanBarcode}
						busy={isSavingManualBarcode}
						onClose={() => setIsManualBarcodeFormOpen(false)}
					>
						<form
							id="tafi-manual-barcode-form"
							className="accountant-inventory-form"
							onSubmit={saveManualBarcode}
						>
							{manualBarcodeError && <p className="accountant-inventory-error" role="alert">{manualBarcodeError}</p>}
							{manualBarcodeNotice && <p className="accountant-inventory-notice" role="status">{manualBarcodeNotice}</p>}
							<label>
								<span>Barcode</span>
								<input
									value={manualBarcodeValue}
									onChange={(event) => setManualBarcodeValue(event.target.value)}
									placeholder="Enter or type the barcode"
									autoComplete="off"
									required
								/>
							</label>
							<label>
								<span>Inventory item</span>
								<select
									value={manualBarcodeStockInventoryId}
									onChange={(event) => setManualBarcodeStockInventoryId(event.target.value)}
									required
								>
									<option value="">Select an inventory item</option>
									{stockItems.map((item) => (
										<option key={item.stock_inventory_id} value={item.stock_inventory_id}>
											{item.stock_no} — {item.item_description}
										</option>
									))}
								</select>
							</label>
							<label>
								<span>Quantity</span>
								<input
									type="number"
									min="1"
									max="99999999999"
									step="1"
									value={manualBarcodeQuantity}
									onChange={(event) => setManualBarcodeQuantity(event.target.value)}
									required
								/>
							</label>
							<label>
								<span>Unit of measure</span>
								<input
									value={selectedManualBarcodeStockItem?.unit_of_measure ?? ''}
									placeholder="Select an inventory item first"
									readOnly
								/>
							</label>
							<div className="fm-actions">
								<button type="button" onClick={() => setIsManualBarcodeFormOpen(false)} disabled={isSavingManualBarcode}>Close</button>
								<button
									type="submit"
									className="accountant-inventory-submit"
									disabled={isSavingManualBarcode}
								>
									{isSavingManualBarcode ? 'Saving...' : 'Add barcode to inventory'}
								</button>
							</div>
						</form>
					</FormModal>
				)}
				{isBarcodeLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading barcode inventory...</p>
				) : barcodeLoadError ? null : barcodeScans.length ? (
					<>
						<div className="tafi-stock-inventory-filters tafi-barcode-inventory-filters" role="search" aria-label="Filter barcode inventory">
							<label>
								<span>Search barcode inventory</span>
								<input
									type="search"
									value={barcodeSearch}
									onChange={(event) => setBarcodeSearch(event.target.value)}
									placeholder="Search barcode, stock no., description, unit, or price"
								/>
							</label>
							<label htmlFor="tafi-barcode-price-filter">
								<span>Price</span>
								<select
									id="tafi-barcode-price-filter"
									value={barcodePriceFilter}
									onChange={(event) => setBarcodePriceFilter(event.target.value)}
								>
									<option value="no-price">No price</option>
									<option value="priced">Price</option>
									<option value="all">All</option>
								</select>
							</label>
							<button
								type="button"
								className="accountant-inventory-add-toggle"
								onClick={() => {
									const shouldOpen = true
									setIsBulkBarcodePriceFormOpen(shouldOpen)
									setBulkBarcodePriceError('')
									if (shouldOpen) {
										setBulkBarcodeStockNo(stockNumbersWithNoPricedBarcodes[0] ?? '')
										setBulkBarcodePriceDraft('')
									}
								}}
								disabled={isSavingBulkBarcodePrice}
							>
								Set price by stock no.
							</button>
						</div>
						{isBulkBarcodePriceFormOpen && (
							<FormModal
								title="Set price by stock no."
								subtitle="Give every unpriced barcode of one stock number the same price."
								icon={Tags}
								size="sm"
								busy={isSavingBulkBarcodePrice}
								onClose={() => setIsBulkBarcodePriceFormOpen(false)}
							>
							<form className="tafi-barcode-bulk-price-form" onSubmit={saveBulkBarcodePrice}>
								<p>
									Apply one per item price to all {unpricedBulkBarcodeCount} barcode
									{unpricedBulkBarcodeCount === 1 ? '' : 's'} with this stock number.
								</p>
								<label htmlFor="tafi-barcode-bulk-stock-no">
									<span>Stock no.</span>
									<select
										id="tafi-barcode-bulk-stock-no"
										value={bulkBarcodeStockNo}
										onChange={(event) => setBulkBarcodeStockNo(event.target.value)}
										required
									>
										<option value="">Select a stock number</option>
										{stockNumbersWithNoPricedBarcodes.map((stockNo) => (
											<option key={stockNo} value={stockNo}>{stockNo}</option>
										))}
									</select>
								</label>
								{!stockNumbersWithNoPricedBarcodes.length && (
									<p className="accountant-inventory-empty">No stock numbers have all barcodes without a price.</p>
								)}
								<label htmlFor="tafi-barcode-bulk-price">
									<span>Per item price</span>
									<input
										id="tafi-barcode-bulk-price"
										type="text"
										inputMode="decimal"
										maxLength={32}
										value={bulkBarcodePriceDraft}
										onChange={(event) => setBulkBarcodePriceDraft(event.target.value)}
										placeholder="Enter price"
										required
									/>
								</label>
								{bulkBarcodePriceError && (
									<p className="accountant-inventory-error" role="alert">{bulkBarcodePriceError}</p>
								)}
								<div className="tafi-barcode-bulk-price-actions">
									<button type="button" onClick={() => setIsBulkBarcodePriceFormOpen(false)} disabled={isSavingBulkBarcodePrice}>Cancel</button>
									<button
										type="submit"
										className="accountant-inventory-add-toggle"
										disabled={isSavingBulkBarcodePrice || !stockNumbersWithNoPricedBarcodes.length}
									>
										{isSavingBulkBarcodePrice ? 'Saving...' : 'Apply to all barcodes'}
									</button>
								</div>
							</form>
							</FormModal>
						)}
						{barcodePriceError && (
							<p className="accountant-inventory-error" role="alert">{barcodePriceError}</p>
						)}
						{barcodePriceNotice && (
							<p className="accountant-inventory-notice" role="status">{barcodePriceNotice}</p>
						)}
						{barcodeCountError && (
							<p className="accountant-inventory-error" role="alert">{barcodeCountError}</p>
						)}
						{barcodeCountNotice && (
							<p className="accountant-inventory-notice" role="status">{barcodeCountNotice}</p>
						)}
						{barcodeDeleteError && (
							<p className="accountant-inventory-error" role="alert">{barcodeDeleteError}</p>
						)}
						{barcodeDeleteNotice && (
							<p className="accountant-inventory-notice" role="status">{barcodeDeleteNotice}</p>
						)}
						{filteredBarcodeScans.length ? (
							<div className="accountant-inventory-table-wrap">
								<table className="accountant-inventory-table">
									<thead>
										<tr>
											<th scope="col">Barcode</th>
											<th scope="col">Created at</th>
											<th scope="col">Stock no.</th>
											<th scope="col">Item description</th>
											<th scope="col">Unit of measure</th>
											<th scope="col">Item count</th>
											<th scope="col">Per item price</th>
											<th scope="col">Total Price</th>
											<th scope="col">Actions</th>
										</tr>
									</thead>
									<tbody>
										{filteredBarcodeScans.map((item) => (
											<tr
												key={item.barcode}
												className={Number(item.scan_count) === 0 ? 'accountant-inventory-row-zero-stock' : undefined}
											>
												<td>{item.barcode}</td>
												<td>{getBarcodeCreatedAtDate(item.created_at)?.toLocaleDateString() ?? 'Date unavailable'}</td>
												<td>{item.stock_no}</td>
												<td>{item.item_description}</td>
												<td>{item.unit_of_measure}</td>
												{renderBarcodeCountCell(item)}
												{renderBarcodePriceCell(item, 'per-item')}
												{renderBarcodePriceCell(item, 'total')}
												<td>
													{Number(item.scan_count) === 0 && (
														<button
															type="button"
															className="tafi-barcode-price-action"
															aria-label={`Delete barcode ${item.barcode}`}
															title="Delete zero-count barcode"
															onClick={() => deleteBarcode(item)}
															disabled={deletingBarcode !== ''}
														>
															<Trash2 size={16} aria-hidden="true" />
														</button>
													)}
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						) : (
							<p className="accountant-inventory-empty">No barcode inventory items match the selected filters.</p>
						)}
					</>
				) : (
					<p className="accountant-inventory-empty">No barcode scans have been recorded yet.</p>
				)}
			</div>
			<div
				id="tafi-stock-records-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-records-tab"
				hidden={activeTab !== 'records'}
			>
				<div className="accountant-inventory-tabs tafi-stock-record-tabs" role="tablist" aria-label="Stock records">
					<button
						type="button"
						id="tafi-stock-in-records-tab"
						className={`accountant-inventory-tab${activeRecordTab === 'stockIn' ? ' active' : ''}`}
						role="tab"
						aria-selected={activeRecordTab === 'stockIn'}
						aria-controls="tafi-stock-in-records-panel"
						onClick={() => setActiveRecordTab('stockIn')}
					>
						Stock In Records
					</button>
					<button
						type="button"
						id="tafi-stock-out-records-tab"
						className={`accountant-inventory-tab${activeRecordTab === 'stockOut' ? ' active' : ''}`}
						role="tab"
						aria-selected={activeRecordTab === 'stockOut'}
						aria-controls="tafi-stock-out-records-panel"
						onClick={() => setActiveRecordTab('stockOut')}
					>
						Stock Out Records
					</button>
					<button
						type="button"
						id="tafi-stock-summary-records-tab"
						className={`accountant-inventory-tab${activeRecordTab === 'summary' ? ' active' : ''}`}
						role="tab"
						aria-selected={activeRecordTab === 'summary'}
						aria-controls="tafi-stock-summary-records-panel"
						onClick={() => setActiveRecordTab('summary')}
					>
						COGS
					</button>
				</div>
				<div
				id="tafi-stock-in-records-panel"
				className="tafi-stock-records-subpanel"
				role="tabpanel"
				aria-labelledby="tafi-stock-in-records-tab"
				hidden={activeRecordTab !== 'stockIn'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Stock in records</h2>
						<p>
							{stockInRecords.length} record{stockInRecords.length === 1 ? '' : 's'}
							{stockInDay
								? ` for ${formatRecordDate(stockInDay)}`
								: ` for ${formatRecordMonth(stockInMonth)}`}
						</p>
					</div>
					<button
						type="button"
						className="accountant-inventory-add-toggle"
						onClick={refreshStockInRecords}
						disabled={isStockInLoading}
					>
						{isStockInLoading ? 'Refreshing...' : 'Refresh'}
					</button>
				</div>
				<div className="tafi-stock-record-filters">
					<label htmlFor="tafi-stock-in-record-month">
						<span>Filter by month</span>
						<input
							id="tafi-stock-in-record-month"
							type="month"
							value={stockInMonth}
							required
							onChange={(event) => {
								if (event.target.value) setStockInMonth(event.target.value)
								setStockInDay('')
							}}
						/>
					</label>
					<label htmlFor="tafi-stock-in-record-day">
						<span>Filter by day (optional)</span>
						<input
							id="tafi-stock-in-record-day"
							type="date"
							value={stockInDay}
							onChange={(event) => {
								const selectedDay = event.target.value
								setStockInDay(selectedDay)
								if (selectedDay) setStockInMonth(selectedDay.slice(0, 7))
							}}
						/>
					</label>
				</div>
				{stockInLoadError && (
					<p className="accountant-inventory-error" role="alert">{stockInLoadError}</p>
				)}
				{isStockInLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading stock-in records...</p>
				) : stockInLoadError ? null : stockInRecords.length ? (
					<div className="accountant-inventory-table-wrap">
						<table className="accountant-inventory-table">
							<thead>
								<tr>
									<th scope="col">Barcode</th>
									<th scope="col">Stock no.</th>
									<th scope="col">Item description</th>
									<th scope="col">Unit of measure</th>
									<th scope="col">Stock in count</th>
									<th scope="col">Per Item Price</th>
									<th scope="col">Total Price</th>
									<th scope="col">Date</th>
								</tr>
							</thead>
							<tbody>
								{stockInRecords.map((record) => (
									<tr key={`${record.barcode}-${record.date}`}>
										<td>{record.barcode}</td>
										<td>{record.stock_no}</td>
										<td>{record.item_description}</td>
										<td>{record.unit_of_measure}</td>
										<td>{record.stock_in_count}</td>
										<td>{formatBarcodePrice(record.price)}</td>
										<td>{formatBarcodePrice(record.total_price)}</td>
										<td>{formatRecordDate(record.date)}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				) : (
					<p className="accountant-inventory-empty">
						No stock-in records found{stockInDay ? ' for this day.' : ' for this month.'}
					</p>
				)}
			</div>
			<div
				id="tafi-stock-out-records-panel"
				className="tafi-stock-records-subpanel"
				role="tabpanel"
				aria-labelledby="tafi-stock-out-records-tab"
				hidden={activeRecordTab !== 'stockOut'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Stock out records</h2>
						<p>
							{filteredStockOutRecords.length} record{filteredStockOutRecords.length === 1 ? '' : 's'}
							{stockOutBranch ? ` for ${stockOutBranch}` : ''}
							{` for ${formatRecordMonth(stockOutMonth)}`}
						</p>
					</div>
					<button
						type="button"
						className="accountant-inventory-add-toggle"
						onClick={refreshStockOutRecords}
						disabled={isStockOutLoading}
					>
						{isStockOutLoading ? 'Refreshing...' : 'Refresh'}
					</button>
				</div>
				<div className="tafi-stock-record-filters">
					<label htmlFor="tafi-stock-out-record-month">
						<span>Filter by month</span>
						<input
							id="tafi-stock-out-record-month"
							type="month"
							value={stockOutMonth}
							required
							onChange={(event) => {
								if (event.target.value) setStockOutMonth(event.target.value)
							}}
						/>
					</label>
					<label htmlFor="tafi-stock-out-record-branch">
						<span>Filter by branch</span>
						<select
							id="tafi-stock-out-record-branch"
							value={stockOutBranch}
							onChange={(event) => setStockOutBranch(event.target.value)}
						>
							<option value="">All branches</option>
							{stockOutBranches.map((branch) => (
								<option key={branch} value={branch}>{branch}</option>
							))}
						</select>
					</label>
				</div>
				{stockOutLoadError && (
					<p className="accountant-inventory-error" role="alert">{stockOutLoadError}</p>
				)}
				{isStockOutLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading stock-out records...</p>
				) : stockOutLoadError ? null : filteredStockOutRecords.length ? (
					<div className="accountant-inventory-table-wrap">
						<table className="accountant-inventory-table">
							<thead>
								<tr>
									<th scope="col">Branch</th>
									<th scope="col">Barcode</th>
									<th scope="col">Stock no.</th>
									<th scope="col">Item description</th>
									<th scope="col">Unit of measure</th>
									<th scope="col">Stock out count</th>
									<th scope="col">Per Item Price</th>
									<th scope="col">Total Price</th>
									<th scope="col">Date</th>
								</tr>
							</thead>
							<tbody>
								{filteredStockOutRecords.map((record) => (
									<tr key={`${record.barcode}-${record.date}-${record.branch ?? ''}`}>
										<td>{record.branch || '—'}</td>
										<td>{record.barcode}</td>
										<td>{record.stock_no}</td>
										<td>{record.item_description}</td>
										<td>{record.unit_of_measure}</td>
										<td>{record.stock_out_count}</td>
										<td>{formatBarcodePrice(record.price)}</td>
										<td>{formatBarcodePrice(record.total_price)}</td>
										<td>{formatRecordDate(record.date)}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				) : (
					<p className="accountant-inventory-empty">
						No stock-out records found{stockOutBranch ? ` for ${stockOutBranch}` : ''} for this month.
					</p>
				)}
			</div>
			<div
				id="tafi-stock-summary-records-panel"
				className="tafi-stock-records-subpanel"
				role="tabpanel"
				aria-labelledby="tafi-stock-summary-records-tab"
				hidden={activeRecordTab !== 'summary'}
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Summary Stock Record</h2>
						<p>
							{summaryStockRecords.length} item summar{summaryStockRecords.length === 1 ? 'y' : 'ies'}
							{` for ${formatRecordMonth(summaryMonth)}`}
						</p>
					</div>
				</div>
				<div className="tafi-stock-record-filters">
					<label htmlFor="tafi-stock-summary-record-month">
						<span>Filter by month</span>
						<input
							id="tafi-stock-summary-record-month"
							type="month"
							value={summaryMonth}
							required
							onChange={(event) => {
								if (event.target.value) setSummaryMonth(event.target.value)
								setSelectedCogsStockNo('')
							}}
						/>
					</label>
				</div>
				{summaryLoadError && (
					<p className="accountant-inventory-error" role="alert">{summaryLoadError}</p>
				)}
				{isSummaryLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading stock record summary...</p>
				) : summaryLoadError ? null : summaryStockRecords.length ? (
					<div
						className="accountant-inventory-table-wrap tafi-summary-stock-record-table-wrap"
						role="region"
						aria-label="Summary stock record table"
						tabIndex={0}
					>
						<table className="accountant-inventory-table tafi-summary-stock-record-table">
							<thead>
								<tr>
									<th scope="col" rowSpan="2">Stock no.</th>
									<th scope="col" rowSpan="2">Item description</th>
									<th scope="col" rowSpan="2">Unit of measure</th>
									<th scope="colgroup" colSpan="2" className="tafi-summary-stock-beginning tafi-summary-stock-start tafi-summary-stock-end">Beginning Inventory</th>
									<th scope="colgroup" colSpan="2" className="tafi-summary-stock-in tafi-summary-stock-start tafi-summary-stock-end">Stock in</th>
									<th scope="colgroup" colSpan="2" className="tafi-summary-stock-out tafi-summary-stock-start tafi-summary-stock-end">Stock out</th>
									<th scope="colgroup" colSpan="2" className="tafi-summary-stock-ending tafi-summary-stock-start tafi-summary-stock-end">Ending Inventory</th>
								</tr>
								<tr>
									<th scope="col" className="tafi-summary-stock-beginning tafi-summary-stock-start">Quantity</th>
									<th scope="col" className="tafi-summary-stock-beginning tafi-summary-stock-end">Total</th>
									<th scope="col" className="tafi-summary-stock-in tafi-summary-stock-start">Quantity</th>
									<th scope="col" className="tafi-summary-stock-in tafi-summary-stock-end">Total</th>
									<th scope="col" className="tafi-summary-stock-out tafi-summary-stock-start">Quantity</th>
									<th scope="col" className="tafi-summary-stock-out tafi-summary-stock-end">Total</th>
									<th scope="col" className="tafi-summary-stock-ending tafi-summary-stock-start">Quantity</th>
									<th scope="col" className="tafi-summary-stock-ending tafi-summary-stock-end">Total</th>
								</tr>
							</thead>
							<tbody>
								{summaryStockRecords.map((record) => (
									<tr
										key={record.stock_no}
										className={`tafi-summary-stock-row${selectedCogsStockNo === record.stock_no ? ' selected' : ''}`}
										tabIndex={0}
										aria-selected={selectedCogsStockNo === record.stock_no}
										onClick={() => setSelectedCogsStockNo((current) => (
											current === record.stock_no ? '' : record.stock_no
										))}
										onKeyDown={(event) => {
											if (event.key === 'Enter' || event.key === ' ') {
												event.preventDefault()
												setSelectedCogsStockNo((current) => (
													current === record.stock_no ? '' : record.stock_no
												))
											}
										}}
									>
										<td>{record.stock_no}</td>
										<td>{record.item_description}</td>
										<td>{record.unit_of_measure}</td>
										<td className="tafi-summary-stock-beginning tafi-summary-stock-start">{Number(record.beginning_inventory_quantity).toLocaleString()}</td>
										<td className="tafi-summary-stock-beginning tafi-summary-stock-end">{formatBarcodePrice(record.beginning_inventory_total)}</td>
										<td className="tafi-summary-stock-in tafi-summary-stock-start">{Number(record.stock_in_quantity).toLocaleString()}</td>
										<td className="tafi-summary-stock-in tafi-summary-stock-end">{formatBarcodePrice(record.stock_in_total)}</td>
										<td className="tafi-summary-stock-out tafi-summary-stock-start">{Number(record.stock_out_quantity).toLocaleString()}</td>
										<td className="tafi-summary-stock-out tafi-summary-stock-end">{formatBarcodePrice(record.stock_out_total)}</td>
										<td className="tafi-summary-stock-ending tafi-summary-stock-start">{Number(record.ending_inventory_quantity).toLocaleString()}</td>
										<td className="tafi-summary-stock-ending tafi-summary-stock-end">{formatBarcodePrice(record.ending_inventory_total)}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				) : (
					<p className="accountant-inventory-empty">
						No stock records found for this month.
					</p>
				)}
			</div>
			</div>
			<div
				id="tafi-stock-overview-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-overview-tab"
				hidden={activeTab !== 'overview'}
			>
				{activeTab === 'overview' && (
					<TafiInventoryOverview sessionToken={sessionToken} stockItems={stockItems} onOpenTab={setActiveTab} />
				)}
			</div>
			<div
				id="tafi-stock-batches-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-batches-tab"
				hidden={activeTab !== 'batches'}
			>
				{activeTab === 'batches' && <TafiStockBatches sessionToken={sessionToken} stockItems={stockItems} />}
			</div>
			<div
				id="tafi-stock-card-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-stock-card-tab"
				hidden={activeTab !== 'stockCard'}
			>
				{activeTab === 'stockCard' && <TafiStockCard loadItems={loadStockCardItems} loadCard={loadStockCard} />}
			</div>
			<div
				id="tafi-barcode-generator-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-barcode-generator-tab"
				hidden={activeTab !== 'barcodeGenerator'}
			>
				<TafiBarcodeGenerator stockItems={stockItems} barcodeScans={barcodeScans} />
			</div>
		</div>
	)
}