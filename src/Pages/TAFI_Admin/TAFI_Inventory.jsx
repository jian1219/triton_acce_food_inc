import { useEffect, useMemo, useState } from 'react'
import { useConfirm } from '../../lib/ConfirmationContext'
import { Eye, EyeOff, Pencil, Plus, Trash2, X } from 'lucide-react'
import {
	createTafiAdminInventoryInformation,
	deleteTafiAdminInventoryInformation,
	listTafiAdminAPSuppliers,
	listTafiAdminInventoryInformation,
	setTafiAdminInventoryBranchVisibility,
	setTafiAdminInventoryRequestable,
	updateTafiAdminInventoryInformation
} from '../../lib/supabase'
import { sameSupplier } from '../../lib/supplierNames'
import { useViewOnly } from '../../lib/viewOnly'

const emptyForm = {
	stockNo: '',
	category: '',
	itemDescription: '',
	unitOfMeasure: '',
	supplier: ''
}

export default function TafiInventory({ sessionToken }) {
  const viewOnly = useViewOnly()
  const confirm = useConfirm()
	const [form, setForm] = useState(emptyForm)
	const [inventoryItems, setInventoryItems] = useState([])
	const [inventorySearch, setInventorySearch] = useState('')
	const [inventoryCategory, setInventoryCategory] = useState('')
	const [inventorySupplier, setInventorySupplier] = useState('')
	const [requestFilter, setRequestFilter] = useState('')
	const [masterSuppliers, setMasterSuppliers] = useState([])
	const [isFormOpen, setIsFormOpen] = useState(false)
	const [editingItemId, setEditingItemId] = useState(null)
	const [isLoading, setIsLoading] = useState(true)
	const [loadError, setLoadError] = useState(false)
	const [isSaving, setIsSaving] = useState(false)
	const [errorMessage, setErrorMessage] = useState('')
	const [notice, setNotice] = useState('')

	const inventoryCategories = useMemo(
		() => [...new Set(inventoryItems.map((item) => item.category).filter(Boolean))]
			.sort((a, b) => a.localeCompare(b)),
		[inventoryItems]
	)
	// Supplier names from the AP Supplier Masterlist (the Purchase Order uses the same list).
	const supplierNames = useMemo(
		() => [...new Set(masterSuppliers.map((supplier) => supplier.supplier_name?.trim()).filter(Boolean))]
			.sort((a, b) => a.localeCompare(b)),
		[masterSuppliers]
	)
	const masterSupplierName = (name) => supplierNames.find((master) => sameSupplier(master, name)) ?? ''
	const unlistedSupplierCount = inventoryItems.filter((item) => !supplierNames.some((name) => sameSupplier(name, item.supplier))).length
	const filteredInventoryItems = useMemo(() => {
		const query = inventorySearch.trim().toLocaleLowerCase()
		return inventoryItems.filter((item) => {
			if (inventoryCategory && item.category !== inventoryCategory) return false
			if (requestFilter === 'on' && item.is_requestable === false) return false
			if (requestFilter === 'off' && item.is_requestable !== false) return false
			if (inventorySupplier === '__unlisted__') {
				if (supplierNames.some((name) => sameSupplier(name, item.supplier))) return false
			} else if (inventorySupplier && !sameSupplier(item.supplier, inventorySupplier)) return false
			if (!query) return true
			return [
				item.stock_no,
				item.category,
				item.item_description,
				item.unit_of_measure,
				item.supplier
			].some((value) => value?.toLocaleLowerCase().includes(query))
		})
	}, [inventoryCategory, inventoryItems, inventorySearch, inventorySupplier, requestFilter, supplierNames])
	const requestableCount = inventoryItems.filter((item) => item.is_requestable !== false).length

	useEffect(() => {
		let isCurrent = true

		const loadInventory = async () => {
			const { data, error } = await listTafiAdminInventoryInformation(sessionToken)
			if (!isCurrent) return
			setIsLoading(false)
			if (error) {
				setLoadError(true)
				setErrorMessage(error.message)
				return
			}
			setLoadError(false)
			setInventoryItems(data ?? [])
		}

		loadInventory()
		listTafiAdminAPSuppliers(sessionToken).then(({ data }) => {
			if (isCurrent) setMasterSuppliers(data ?? [])
		})
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	const handleChange = (event) => {
		setForm((current) => ({ ...current, [event.target.name]: event.target.value }))
	}

	const handleSubmit = async (event) => {
		event.preventDefault()
		const wasEditing = Boolean(editingItemId)
		setIsSaving(true)
		setErrorMessage('')
		setNotice('')

		const { error } = editingItemId
			? await updateTafiAdminInventoryInformation(sessionToken, editingItemId, form)
			: await createTafiAdminInventoryInformation(sessionToken, form)
		if (error) {
			setIsSaving(false)
			setErrorMessage(error.message)
			return
		}

		const { data, error: refreshError } = await listTafiAdminInventoryInformation(sessionToken)
		setIsSaving(false)
		if (refreshError) {
			setLoadError(true)
			setNotice(`Inventory item ${wasEditing ? 'updated' : 'added'}, but the list could not be refreshed.`)
			setErrorMessage(refreshError.message)
			return
		}

		setLoadError(false)
		setInventoryItems(data ?? [])
		setForm(emptyForm)
		setEditingItemId(null)
		setIsFormOpen(false)
		setNotice(`Inventory item ${wasEditing ? 'updated' : 'added'} successfully.`)
	}

	const toggleForm = () => {
		setIsFormOpen((current) => !current)
		setForm(emptyForm)
		setEditingItemId(null)
		setErrorMessage('')
		setNotice('')
	}

	const editItem = (item) => {
		setForm({
			stockNo: item.stock_no,
			category: item.category,
			itemDescription: item.item_description,
			unitOfMeasure: item.unit_of_measure,
			// Use the masterlist spelling when the saved name is the same supplier.
			supplier: masterSupplierName(item.supplier) || item.supplier
		})
		setEditingItemId(item.inventory_id)
		setIsFormOpen(true)
		setErrorMessage('')
		setNotice('')
	}

	const toggleBranchVisibility = async (item) => {
		const isVisible = item.is_visible_to_branches !== false
		const nextVisibility = !isVisible
		if (isVisible && !await confirm({
			title: 'Hide this item from all branches?',
			message: `${item.stock_no} — ${item.item_description} will be hidden from branch inventory lists and item selection. Existing stock quantities and history will be preserved.`,
			confirmLabel: 'Hide from branches'
		})) return

		setIsSaving(true)
		setErrorMessage('')
		setNotice('')
		const { data, error } = await setTafiAdminInventoryBranchVisibility(
			sessionToken,
			item.inventory_id,
			nextVisibility
		)
		setIsSaving(false)
		if (error) {
			setErrorMessage(error.message)
			return
		}
		if (data !== true) {
			setErrorMessage('The branch visibility setting was not updated.')
			return
		}

		setInventoryItems((current) => current.map((currentItem) => (
			currentItem.inventory_id === item.inventory_id
				? { ...currentItem, is_visible_to_branches: nextVisibility }
				: currentItem
		)))
		setNotice(
			nextVisibility
				? `${item.stock_no} is visible to all branches again.`
				: `${item.stock_no} is hidden from all branches. Existing stock and history were preserved.`
		)
	}

	const saveRequestable = async (items, isRequestable) => {
		if (!items.length) return
		setIsSaving(true)
		setErrorMessage('')
		setNotice('')
		const ids = items.map((item) => item.inventory_id)
		const { error } = await setTafiAdminInventoryRequestable(sessionToken, ids, isRequestable)
		setIsSaving(false)
		if (error) {
			setErrorMessage(error.message)
			return
		}

		const idSet = new Set(ids)
		setInventoryItems((current) => current.map((currentItem) => (
			idSet.has(currentItem.inventory_id) ? { ...currentItem, is_requestable: isRequestable } : currentItem
		)))
		const label = items.length === 1 ? items[0].stock_no : `${items.length} items`
		setNotice(
			isRequestable
				? `${label} can now be requested by the branches in Request Stock.`
				: `${label} will no longer show in the branches' Request Stock.`
		)
	}

	const setRequestableForShown = async (isRequestable) => {
		const items = filteredInventoryItems.filter((item) => (item.is_requestable !== false) !== isRequestable)
		if (!items.length) {
			setNotice(isRequestable
				? 'All items shown can already be requested.'
				: 'All items shown are already turned off for requests.')
			return
		}
		if (!await confirm({
			title: isRequestable ? 'Allow branches to request these items?' : 'Stop branches from requesting these items?',
			message: isRequestable
				? `${items.length} item${items.length === 1 ? '' : 's'} will show in the branches' Request Stock.`
				: `${items.length} item${items.length === 1 ? '' : 's'} will be removed from the branches' Request Stock. Requests already sent are not affected, and the items stay in branch inventory.`,
			confirmLabel: isRequestable ? 'Allow requests' : 'Turn off requests'
		})) return
		await saveRequestable(items, isRequestable)
	}

	const deleteItem = async (item) => {
		if (!await confirm({
			title: 'Permanently delete this inventory item?',
			message: `Permanently delete "${item.item_description}" and all linked stock balances, barcode records, requests, receipts, usage logs, stock history, and preparation records? This cannot be undone.`,
			confirmLabel: 'Delete permanently'
		})) return

		setIsSaving(true)
		setErrorMessage('')
		setNotice('')

		const { data: deleted, error } = await deleteTafiAdminInventoryInformation(
			sessionToken,
			item.inventory_id
		)
		if (error) {
			setIsSaving(false)
			setErrorMessage(error.message)
			return
		}
		if (deleted !== true) {
			setIsSaving(false)
			setErrorMessage('The inventory item was not deleted.')
			return
		}

		const { data, error: refreshError } = await listTafiAdminInventoryInformation(sessionToken)
		setIsSaving(false)
		if (refreshError) {
			setLoadError(true)
			setNotice('Inventory item deleted, but the list could not be refreshed.')
			setErrorMessage(refreshError.message)
			return
		}

		setLoadError(false)
		setInventoryItems(data ?? [])
		if (editingItemId === item.inventory_id) {
			setForm(emptyForm)
			setEditingItemId(null)
			setIsFormOpen(false)
		}
		setNotice('Inventory item deleted successfully.')
	}

	return (
		<div className="tafi-admin-section accountant-inventory-section">
			<div className="accountant-inventory-tabs" role="tablist" aria-label="Inventory information">
				<button
					type="button"
					id="tafi-inventory-tab"
					className="accountant-inventory-tab active"
					role="tab"
					aria-selected="true"
					aria-controls="tafi-inventory-panel"
				>
					Shared Inventory Information
				</button>
			</div>
			<div
				id="tafi-inventory-panel"
				className="accountant-inventory-panel"
				role="tabpanel"
				aria-labelledby="tafi-inventory-tab"
			>
				<div className="accountant-inventory-list-heading">
					<div>
						<h2>Inventory items</h2>
						<p>
							{filteredInventoryItems.length === inventoryItems.length
								? `${inventoryItems.length} item${inventoryItems.length === 1 ? '' : 's'}`
								: `${filteredInventoryItems.length} of ${inventoryItems.length} items`}
						</p>
					</div>
					<button data-write
						type="button"
						className={`accountant-inventory-add-toggle${isFormOpen ? ' open' : ''}`}
						aria-expanded={isFormOpen}
						aria-controls="tafi-inventory-form-dialog"
						disabled={isSaving}
						onClick={toggleForm}
					>
						{isFormOpen ? <X size={17} aria-hidden="true" /> : <Plus size={17} aria-hidden="true" />}
						{isFormOpen ? 'Cancel' : 'Add'}
					</button>
				</div>
				{isFormOpen && (
					<div
						className="tafi-inventory-edit-backdrop"
						onMouseDown={(event) => {
							if (event.target === event.currentTarget && !isSaving) {
								toggleForm()
							}
						}}
						onKeyDown={(event) => {
							if (event.key === 'Escape' && !isSaving) {
								toggleForm()
							}
						}}
					>
						<div
							id="tafi-inventory-form-dialog"
							className="tafi-inventory-edit-dialog"
							role="dialog"
							aria-modal="true"
							aria-labelledby="tafi-inventory-form-title"
						>
							<div className="accountant-inventory-heading">
							<div>
								<h2 id="tafi-inventory-form-title">
									{editingItemId ? 'Edit inventory information' : 'Add inventory information'}
								</h2>
								<p>
									{editingItemId
										? 'Update the stock details in the shared inventory list.'
										: 'Enter the stock details to add an item to the shared inventory list.'}
								</p>
							</div>
							<button
								type="button"
								className="tafi-inventory-edit-close"
								aria-label="Close inventory form"
								disabled={isSaving}
								onClick={toggleForm}
							>
								<X size={18} aria-hidden="true" />
							</button>
						</div>
							<form
								className="accountant-inventory-form tafi-inventory-edit-form fm-theme"
								onSubmit={handleSubmit}
							>
								<label>
									<span>Stock no.</span>
									<input
										name="stockNo"
										value={form.stockNo}
										onChange={handleChange}
										required
										autoFocus
									/>
								</label>
								<label>
									<span>Category</span>
									<input name="category" value={form.category} onChange={handleChange} required />
								</label>
								<label className="accountant-inventory-description">
									<span>Item Description</span>
									<textarea name="itemDescription" value={form.itemDescription} onChange={handleChange} rows="2" required />
								</label>
								<label>
									<span>Unit of measure</span>
									<input name="unitOfMeasure" value={form.unitOfMeasure} onChange={handleChange} required />
								</label>
								<label>
									<span>Supplier</span>
									<select name="supplier" value={form.supplier} onChange={handleChange} required>
										<option value="">Select a supplier</option>
										{form.supplier && !supplierNames.includes(form.supplier) && (
											<option value={form.supplier}>{form.supplier} (not in Supplier Masterlist)</option>
										)}
										{supplierNames.map((name) => <option key={name} value={name}>{name}</option>)}
									</select>
									<small className="accountant-inventory-field-note">
										From the Supplier Masterlist. The Purchase Order lists this item under the supplier chosen here.
									</small>
								</label>
								<button type="submit" className="accountant-inventory-submit" disabled={isSaving}>
									{isSaving ? 'Saving...' : editingItemId ? 'Update inventory item' : 'Add inventory item'}
								</button>
							</form>
							{errorMessage && (
								<p className="accountant-inventory-error" role="alert">{errorMessage}</p>
							)}
							{notice && (
								<p className="accountant-inventory-notice" role="status">{notice}</p>
							)}
						</div>
					</div>
				)}

				{!isFormOpen && errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}
				{!isFormOpen && notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}

				{isLoading ? (
					<p className="accountant-inventory-empty" role="status">Loading inventory items...</p>
				) : inventoryItems.length ? (
					<>
						<div className="tafi-stock-inventory-filters" role="search" aria-label="Filter inventory information">
							<label>
								<span>Search inventory</span>
								<input
									type="search"
									value={inventorySearch}
									onChange={(event) => setInventorySearch(event.target.value)}
									placeholder="Search stock no., description, unit, or supplier"
								/>
							</label>
							<label>
								<span>Supplier</span>
								<select
									value={inventorySupplier}
									onChange={(event) => setInventorySupplier(event.target.value)}
								>
									<option value="">All suppliers</option>
									{supplierNames.map((name) => {
										const count = inventoryItems.filter((item) => sameSupplier(item.supplier, name)).length
										return <option key={name} value={name}>{name} ({count})</option>
									})}
									{unlistedSupplierCount > 0 && (
										<option value="__unlisted__">Not in Supplier Masterlist ({unlistedSupplierCount})</option>
									)}
								</select>
							</label>
							<label>
								<span>Category</span>
								<select
									value={inventoryCategory}
									onChange={(event) => setInventoryCategory(event.target.value)}
								>
									<option value="">All categories</option>
									{inventoryCategories.map((category) => (
										<option key={category} value={category}>{category}</option>
									))}
								</select>
							</label>
							<label>
								<span>Request Stock</span>
								<select
									value={requestFilter}
									onChange={(event) => setRequestFilter(event.target.value)}
								>
									<option value="">All items</option>
									<option value="on">Branches can request ({requestableCount})</option>
									<option value="off">Turned off ({inventoryItems.length - requestableCount})</option>
								</select>
							</label>
						</div>
						<div className="tafi-requestable-bar">
							<p>
								<strong>Request Stock:</strong> {requestableCount} of {inventoryItems.length} items can be requested by the branches.
								Only items switched <strong>On</strong> show in the branches&apos; Request Stock.
							</p>
							{filteredInventoryItems.length > 0 && (
								<div data-write className="tafi-requestable-bar-actions">
									<button type="button" disabled={isSaving} onClick={() => setRequestableForShown(true)}>
										Turn on for the {filteredInventoryItems.length} shown
									</button>
									<button type="button" disabled={isSaving} onClick={() => setRequestableForShown(false)}>
										Turn off for the {filteredInventoryItems.length} shown
									</button>
								</div>
							)}
						</div>
						{filteredInventoryItems.length ? (
							<div className="accountant-inventory-table-wrap">
								<table className="accountant-inventory-table tafi-inventory-information-table">
									<thead>
										<tr>
											<th scope="col">Stock no.</th>
											<th scope="col">Category</th>
											<th scope="col">Item Description</th>
											<th scope="col">Unit of measure</th>
											<th scope="col">Supplier</th>
											<th scope="col">Branches can request</th>
											<th data-write scope="col">Actions</th>
										</tr>
									</thead>
									<tbody>
										{filteredInventoryItems.map((item) => (
											<tr key={item.inventory_id}>
												<td>{item.stock_no}</td>
												<td>{item.category}</td>
												<td>{item.item_description}</td>
												<td>{item.unit_of_measure}</td>
												<td>
													{item.supplier}
													{supplierNames.length > 0 && !masterSupplierName(item.supplier) && (
														<span className="tafi-inventory-supplier-unlisted" title="This supplier is not in the Supplier Masterlist, so the Purchase Order cannot list this item.">
															Not in masterlist
														</span>
													)}
												</td>
												<td>
													<button
														type="button"
														role="switch"
														aria-checked={item.is_requestable !== false}
														aria-label={`Branches can request ${item.item_description}`}
														className={`tafi-requestable-switch${item.is_requestable !== false ? ' is-on' : ''}`}
														disabled={isSaving}
														onClick={() => saveRequestable([item], item.is_requestable === false)}
														inert={viewOnly}
													>
														<span className="tafi-requestable-switch-track" aria-hidden="true"><span /></span>
														{item.is_requestable !== false ? 'On' : 'Off'}
													</button>
													{item.is_visible_to_branches === false && (
														<span className="tafi-inventory-supplier-unlisted" title="Hidden items never show to branches, even when requests are on.">
															Hidden from branches
														</span>
													)}
												</td>
												<td data-write>
													<div className="accountant-inventory-actions tafi-inventory-actions">
														<button
															type="button"
															className={`accountant-inventory-action tafi-inventory-icon-action${item.is_visible_to_branches === false ? ' is-restore' : ''}`}
															aria-label={`${item.is_visible_to_branches === false ? 'Show' : 'Hide'} ${item.item_description} ${item.is_visible_to_branches === false ? 'in' : 'from'} all branches`}
															title={`${item.is_visible_to_branches === false ? 'Show in' : 'Hide from'} all branches`}
															disabled={isSaving}
															onClick={() => toggleBranchVisibility(item)}
														>
															{item.is_visible_to_branches === false
																? <Eye size={16} aria-hidden="true" />
																: <EyeOff size={16} aria-hidden="true" />}
														</button>
														<button
															type="button"
															className="accountant-inventory-action tafi-inventory-icon-action"
															aria-label={`Edit ${item.item_description}`}
															title={`Edit ${item.item_description}`}
															disabled={isSaving}
															onClick={() => editItem(item)}
														>
															<Pencil size={15} aria-hidden="true" />
														</button>
														<button
															type="button"
															className="accountant-inventory-action delete tafi-inventory-icon-action"
															aria-label={`Delete ${item.item_description}`}
															title={`Delete ${item.item_description}`}
															disabled={isSaving}
															onClick={() => deleteItem(item)}
														>
															<Trash2 size={15} aria-hidden="true" />
														</button>
													</div>
												</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						) : (
							<p className="accountant-inventory-empty">No inventory items match those filters.</p>
						)}
					</>
				) : loadError ? null : (
					<p className="accountant-inventory-empty">No inventory items have been added yet.</p>
				)}
			</div>
		</div>
	)
}