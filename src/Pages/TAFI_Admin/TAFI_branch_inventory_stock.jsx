import { useEffect, useMemo, useState } from 'react'
import {
	listTafiAdminBranchInventory,
	setTafiAdminBranchInventoryAvailable,
	updateTafiAdminBranchInventoryReorderLevel
} from '../../lib/supabase'
import { useViewOnly } from '../../lib/viewOnly'

const AVAILABLE_QUANTITY_PATTERN = /^\d+(?:\.\d{1,3})?$/
const MAX_BRANCH_AVAILABLE = 99999999999.999

export default function TafiBranchInventoryStock({ sessionToken }) {
	const viewOnly = useViewOnly()
	const [branchStockItems, setBranchStockItems] = useState([])
	const [branchStockSearch, setBranchStockSearch] = useState('')
	const [branchStockBranch, setBranchStockBranch] = useState('')
	const [availableDrafts, setAvailableDrafts] = useState({})
	const [reorderLevelDrafts, setReorderLevelDrafts] = useState({})
	const [savingBranchStockId, setSavingBranchStockId] = useState('')
	const [savingBranchReorderLevelId, setSavingBranchReorderLevelId] = useState('')
	const [isLoading, setIsLoading] = useState(true)
	const [loadError, setLoadError] = useState('')
	const [updateError, setUpdateError] = useState('')
	const [updateNotice, setUpdateNotice] = useState('')

	useEffect(() => {
		let isCurrent = true

		const loadBranchStock = async () => {
			setIsLoading(true)
			setLoadError('')
			const { data, error } = await listTafiAdminBranchInventory(sessionToken)
			if (!isCurrent) return
			setIsLoading(false)
			if (error) {
				setLoadError(error.message)
				return
			}
			setBranchStockItems(data ?? [])
			setAvailableDrafts({})
			setReorderLevelDrafts({})
		}

		loadBranchStock()
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	const branchNames = useMemo(
		() => [...new Set(branchStockItems
			.map((item) => item.branch_name)
			.filter((branchName) => branchName && branchName !== 'TAFI - HO'))]
			.sort((left, right) => left.localeCompare(right)),
		[branchStockItems]
	)

	const filteredBranchStockItems = useMemo(() => {
		if (!branchStockBranch) return []

		const query = branchStockSearch.trim().toLocaleLowerCase()
		return branchStockItems.filter((item) => {
			if (item.branch_name !== branchStockBranch) return false
			if (!query) return true
			return [
				item.branch_name,
				item.stock_no,
				item.item_description,
				item.unit_of_measure,
				item.category
			].some((value) => value?.toLocaleLowerCase().includes(query))
		})
	}, [branchStockBranch, branchStockItems, branchStockSearch])

	const saveAvailableQuantity = async (item) => {
		if (!sessionToken) {
			setUpdateError('TAFI Admin session is unavailable. Please sign in again.')
			return
		}

		const rawAvailable = String(
			availableDrafts[item.branch_inventory_id] ?? item.available
		).trim()
		if (!AVAILABLE_QUANTITY_PATTERN.test(rawAvailable)) {
			setUpdateError('Enter an available quantity with up to three decimal places.')
			setUpdateNotice('')
			return
		}

		const available = Number(rawAvailable)
		if (!Number.isFinite(available) || available > MAX_BRANCH_AVAILABLE) {
			setUpdateError('Available quantity is outside the supported range.')
			setUpdateNotice('')
			return
		}

		setSavingBranchStockId(item.branch_inventory_id)
		setUpdateError('')
		setUpdateNotice('')
		const { data, error } = await setTafiAdminBranchInventoryAvailable(
			sessionToken,
			item.branch_inventory_id,
			available
		)
		setSavingBranchStockId('')
		if (error) {
			setUpdateError(error.message)
			return
		}
		if (data !== true) {
			setUpdateError('The quantity update was not confirmed. Reload the page to verify it.')
			return
		}

		setBranchStockItems((current) => current.map((currentItem) => (
			currentItem.branch_inventory_id === item.branch_inventory_id
				? { ...currentItem, available }
				: currentItem
		)))
		setAvailableDrafts((current) => {
			const next = { ...current }
			delete next[item.branch_inventory_id]
			return next
		})
		setUpdateNotice(`Available quantity updated for ${item.stock_no} at ${item.branch_name}.`)
	}

	const saveReorderLevel = async (item) => {
		if (!sessionToken) {
			setUpdateError('TAFI Admin session is unavailable. Please sign in again.')
			return
		}

		const rawReorderLevel = String(
			reorderLevelDrafts[item.branch_inventory_id] ?? item.branch_re_order_level ?? 0
		).trim()
		if (!AVAILABLE_QUANTITY_PATTERN.test(rawReorderLevel)) {
			setUpdateError('Enter a re-order level with up to three decimal places.')
			setUpdateNotice('')
			return
		}

		const reorderLevel = Number(rawReorderLevel)
		if (!Number.isFinite(reorderLevel) || reorderLevel > MAX_BRANCH_AVAILABLE) {
			setUpdateError('Re-order level is outside the supported range.')
			setUpdateNotice('')
			return
		}

		setSavingBranchReorderLevelId(item.branch_inventory_id)
		setUpdateError('')
		setUpdateNotice('')
		const { data, error } = await updateTafiAdminBranchInventoryReorderLevel(
			sessionToken,
			item.branch_inventory_id,
			reorderLevel
		)
		setSavingBranchReorderLevelId('')
		if (error) {
			setUpdateError(error.message)
			return
		}

		const savedReorderLevel = Number(data)
		if (data === null || data === undefined || !Number.isFinite(savedReorderLevel)) {
			setUpdateError('The re-order level was not returned after saving. Reload the page to verify it.')
			return
		}

		setBranchStockItems((current) => current.map((currentItem) => (
			currentItem.branch_inventory_id === item.branch_inventory_id
				? { ...currentItem, branch_re_order_level: savedReorderLevel }
				: currentItem
		)))
		setReorderLevelDrafts((current) => {
			const next = { ...current }
			delete next[item.branch_inventory_id]
			return next
		})
		setUpdateNotice(`Re-order level updated for ${item.stock_no} at ${item.branch_name}.`)
	}

	return (
		<div className="tafi-admin-section accountant-inventory-section">
			<div className="accountant-inventory-list-heading">
				<div>
					<h2>Branch inventory stock</h2>
					<p>Current quantities recorded in each branch's inventory.</p>
					<p>Re-order levels are set separately for each branch.</p>
					<p>
						{branchStockBranch
							? `${filteredBranchStockItems.length} stock item${filteredBranchStockItems.length === 1 ? '' : 's'} in ${branchStockBranch}`
							: 'Select a branch to view its inventory.'}
					</p>
				</div>
			</div>
			{loadError && (
				<p className="accountant-inventory-error" role="alert">{loadError}</p>
			)}
			{updateError && (
				<p className="accountant-inventory-error" role="alert">{updateError}</p>
			)}
			{updateNotice && (
				<p className="accountant-inventory-notice" role="status">{updateNotice}</p>
			)}
			{isLoading ? (
				<p className="accountant-inventory-empty" role="status">Loading branch inventory stock...</p>
			) : !loadError && branchStockItems.length ? (
				<>
					<div className="tafi-stock-inventory-filters" role="search" aria-label="Filter branch inventory stock">
						<label>
							<span>Search branch or item</span>
							<input
								type="search"
								value={branchStockSearch}
								onChange={(event) => setBranchStockSearch(event.target.value)}
								placeholder="Search branch, stock no., or description"
							/>
						</label>
						<label>
							<span>Branch</span>
							<select
								value={branchStockBranch}
								onChange={(event) => setBranchStockBranch(event.target.value)}
							>
								<option value="">Select a branch</option>
								{branchNames.map((branch) => (
									<option key={branch} value={branch}>{branch}</option>
								))}
							</select>
						</label>
					</div>
					{filteredBranchStockItems.length ? (
						<div className="accountant-inventory-table-wrap">
							<table className="accountant-inventory-table">
								<thead>
									<tr>
										<th scope="col">Stock no.</th>
										<th scope="col">Item description</th>
										<th scope="col">Unit</th>
										<th scope="col">Available</th>
										<th scope="col">Re-order level</th>
									</tr>
								</thead>
								<tbody>
									{filteredBranchStockItems.map((item) => {
										const draft = String(
											availableDrafts[item.branch_inventory_id] ?? item.available
										)
										const parsedDraft = AVAILABLE_QUANTITY_PATTERN.test(draft)
											? Number(draft)
											: Number.NaN
										const hasChanged = parsedDraft !== Number(item.available)
										const reorderLevelDraft = String(
											reorderLevelDrafts[item.branch_inventory_id]
												?? item.branch_re_order_level
												?? 0
										)
										const parsedReorderLevelDraft =
											AVAILABLE_QUANTITY_PATTERN.test(reorderLevelDraft)
												? Number(reorderLevelDraft)
												: Number.NaN
										const reorderLevelChanged =
											parsedReorderLevelDraft !== Number(item.branch_re_order_level ?? 0)

										return (
										<tr
											key={item.branch_inventory_id}
											className={Number(item.available) === 0
												? 'accountant-inventory-row-zero-stock'
												: ''}
										>
											<td>{item.stock_no}</td>
											<td>{item.item_description}</td>
											<td>{item.unit_of_measure}</td>
											<td>
												<input
													className="tafi-branch-stock-quantity-input"
													type="number"
													min="0"
													max={MAX_BRANCH_AVAILABLE}
													step="0.001"
													value={draft}
													readOnly={viewOnly}
													disabled={savingBranchStockId === item.branch_inventory_id}
													aria-label={`Available quantity for ${item.item_description} at ${item.branch_name}`}
													onChange={(event) => {
														setAvailableDrafts((current) => ({
															...current,
															[item.branch_inventory_id]: event.target.value
														}))
														setUpdateError('')
														setUpdateNotice('')
													}}
												/>
												<button data-write
													type="button"
													className="accountant-inventory-action"
													disabled={
														Boolean(savingBranchStockId || savingBranchReorderLevelId)
														|| !hasChanged
														|| !Number.isFinite(parsedDraft)
														|| parsedDraft > MAX_BRANCH_AVAILABLE
													}
													onClick={() => saveAvailableQuantity(item)}
												>
													{savingBranchStockId === item.branch_inventory_id
														? 'Saving...'
														: 'Save'}
												</button>
											</td>
											<td>
												<input
													className="tafi-branch-stock-quantity-input"
													type="number"
													min="0"
													max={MAX_BRANCH_AVAILABLE}
													step="0.001"
													value={reorderLevelDraft}
													readOnly={viewOnly}
													disabled={
														savingBranchReorderLevelId === item.branch_inventory_id
													}
													aria-label={`Re-order level for ${item.item_description} at ${item.branch_name}`}
													onChange={(event) => {
														setReorderLevelDrafts((current) => ({
															...current,
															[item.branch_inventory_id]: event.target.value
														}))
														setUpdateError('')
														setUpdateNotice('')
													}}
												/>
												<button data-write
													type="button"
													className="accountant-inventory-action"
													disabled={
														Boolean(savingBranchStockId || savingBranchReorderLevelId)
														|| !reorderLevelChanged
														|| !Number.isFinite(parsedReorderLevelDraft)
														|| parsedReorderLevelDraft > MAX_BRANCH_AVAILABLE
													}
													onClick={() => saveReorderLevel(item)}
												>
													{savingBranchReorderLevelId === item.branch_inventory_id
														? 'Saving...'
														: 'Save'}
												</button>
											</td>
										</tr>
										)
									})}
								</tbody>
							</table>
						</div>
					) : branchStockBranch ? (
						<p className="accountant-inventory-empty">No branch stock items match those filters.</p>
					) : (
						<p className="accountant-inventory-empty">Select a branch to view its inventory.</p>
					)}
				</>
			) : loadError ? null : (
				<p className="accountant-inventory-empty">No branch inventory stock has been recorded yet.</p>
			)}
		</div>
	)
}