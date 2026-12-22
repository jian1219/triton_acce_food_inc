import { useEffect, useMemo, useState } from 'react'
import { CheckSquare, FileDown, Square } from 'lucide-react'
import { cx } from '../../components/ui'
import { listTafiAdminBranchInventory } from '../../lib/supabase'
import { downloadBranchUsageFormPdf } from './branchUsageFormPdf'

const BOX_CHOICES = [10, 15, 20, 25, 30, 40, 50]
const storageKey = (branchId) => `tafi-usage-form-items:${branchId}`

function readSavedSelection(branchId) {
	try {
		const saved = JSON.parse(window.localStorage.getItem(storageKey(branchId)) ?? 'null')
		return saved && Array.isArray(saved.ids) ? saved : null
	} catch {
		return null
	}
}

// TAFI picks which items go on the paper usage log of a branch, then downloads it as a PDF.
// The picked items are remembered per branch on this computer.
export default function TafiBranchUsageForm({ sessionToken, branch }) {
	const [allItems, setAllItems] = useState([])
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState('')
	const [selectedIds, setSelectedIds] = useState(() => new Set())
	const [boxesPerItem, setBoxesPerItem] = useState(20)
	const [formDate, setFormDate] = useState('')
	const [search, setSearch] = useState('')
	const [category, setCategory] = useState('')
	const [onlySelected, setOnlySelected] = useState(false)
	const [isDownloading, setIsDownloading] = useState(false)
	const [notice, setNotice] = useState('')

	const branchId = branch?.branch_id ?? ''
	const branchName = branch?.branch_name ?? ''

	useEffect(() => {
		let isCurrent = true
		const load = async () => {
			setIsLoading(true)
			setError('')
			const { data, error: loadError } = await listTafiAdminBranchInventory(sessionToken)
			if (!isCurrent) return
			setIsLoading(false)
			if (loadError) {
				setError(loadError.message)
				return
			}
			setAllItems(data ?? [])
		}
		void load()
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	useEffect(() => {
		if (!branchId) return
		const saved = readSavedSelection(branchId)
		setSelectedIds(new Set(saved?.ids ?? []))
		if (saved?.boxesPerItem) setBoxesPerItem(saved.boxesPerItem)
		setNotice('')
	}, [branchId])

	const saveSelection = (ids, boxes = boxesPerItem) => {
		setSelectedIds(ids)
		if (!branchId) return
		try {
			window.localStorage.setItem(storageKey(branchId), JSON.stringify({ ids: [...ids], boxesPerItem: boxes }))
		} catch {
			// Storage can be full or blocked; the selection still works for this visit.
		}
	}

	const branchItems = useMemo(() => (
		allItems
			.filter((item) => item.branch_name === branchName)
			.sort((a, b) => (
				String(a.category ?? '').localeCompare(String(b.category ?? ''))
				|| String(a.item_description ?? '').localeCompare(String(b.item_description ?? ''))
			))
	), [allItems, branchName])
	const categories = useMemo(
		() => [...new Set(branchItems.map((item) => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
		[branchItems]
	)
	const shownItems = useMemo(() => {
		const query = search.trim().toLocaleLowerCase()
		return branchItems.filter((item) => {
			if (category && item.category !== category) return false
			if (onlySelected && !selectedIds.has(item.stock_inventory_id)) return false
			if (!query) return true
			return [item.stock_no, item.item_description, item.category, item.unit_of_measure]
				.some((value) => String(value ?? '').toLocaleLowerCase().includes(query))
		})
	}, [branchItems, category, onlySelected, search, selectedIds])
	const shownByCategory = useMemo(() => {
		const groups = new Map()
		shownItems.forEach((item) => {
			const key = item.category || 'Other'
			if (!groups.has(key)) groups.set(key, [])
			groups.get(key).push(item)
		})
		return [...groups.entries()]
	}, [shownItems])
	const selectedItems = branchItems.filter((item) => selectedIds.has(item.stock_inventory_id))

	const toggleItem = (id) => {
		const next = new Set(selectedIds)
		if (next.has(id)) next.delete(id)
		else next.add(id)
		saveSelection(next)
	}
	const setMany = (items, isSelected) => {
		const next = new Set(selectedIds)
		items.forEach((item) => (isSelected ? next.add(item.stock_inventory_id) : next.delete(item.stock_inventory_id)))
		saveSelection(next)
	}

	const handleDownload = async () => {
		setError('')
		setNotice('')
		setIsDownloading(true)
		try {
			await downloadBranchUsageFormPdf({
				branchName,
				boxesPerItem,
				date: formDate,
				items: selectedItems.map((item) => ({
					stockNo: item.stock_no,
					description: item.item_description,
					unit: item.unit_of_measure,
					category: item.category
				}))
			})
			setNotice(`Downloaded the usage log for ${branchName} with ${selectedItems.length} item${selectedItems.length === 1 ? '' : 's'}.`)
		} catch (downloadError) {
			setError(downloadError instanceof Error ? downloadError.message : 'Unable to create the PDF.')
		} finally {
			setIsDownloading(false)
		}
	}

	if (!branch) return null

	return (
		<div className="space-y-4">
			<div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
				<p className="font-semibold">Paper usage log for {branchName}</p>
				<p className="mt-0.5 text-teal-800">
					While the branches have no scanner for stock going out, print this form. The crew ticks one box every time one unit of an item is taken out of the branch inventory.
					Choose the items to put on the form below. Your choice is saved for this branch on this computer.
				</p>
			</div>

			<div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
				<label className="text-sm">
					<span className="mb-1 block font-medium text-slate-700">Boxes per item</span>
					<select
						className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
						value={boxesPerItem}
						onChange={(event) => {
							const value = Number(event.target.value)
							setBoxesPerItem(value)
							saveSelection(selectedIds, value)
						}}
					>
						{BOX_CHOICES.map((count) => <option key={count} value={count}>{count} boxes</option>)}
					</select>
				</label>
				<label className="text-sm">
					<span className="mb-1 block font-medium text-slate-700">Date on the form</span>
					<input
						type="date"
						className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
						value={formDate}
						onChange={(event) => setFormDate(event.target.value)}
					/>
				</label>
				<p className="pb-2 text-xs text-slate-500">Leave the date empty to write it by hand.</p>
				<div className="ml-auto flex items-center gap-3">
					<span className="text-sm text-slate-600">
						<strong className="text-slate-900">{selectedItems.length}</strong> item{selectedItems.length === 1 ? '' : 's'} on the form
					</span>
					<button
						type="button"
						disabled={!selectedItems.length || isDownloading}
						onClick={handleDownload}
						className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
					>
						<FileDown className="size-4" aria-hidden="true" />
						{isDownloading ? 'Making PDF…' : 'Download PDF'}
					</button>
				</div>
			</div>

			{error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
			{notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{notice}</p>}

			<div className="rounded-xl border border-slate-200 bg-white">
				<div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-4">
					<label className="min-w-56 flex-1 text-sm">
						<span className="mb-1 block font-medium text-slate-700">Search items</span>
						<input
							type="search"
							className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							placeholder="Stock no., item name or unit"
							value={search}
							onChange={(event) => setSearch(event.target.value)}
						/>
					</label>
					<label className="text-sm">
						<span className="mb-1 block font-medium text-slate-700">Category</span>
						<select
							className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
							value={category}
							onChange={(event) => setCategory(event.target.value)}
						>
							<option value="">All categories</option>
							{categories.map((name) => <option key={name} value={name}>{name}</option>)}
						</select>
					</label>
					<label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
						<input type="checkbox" checked={onlySelected} onChange={(event) => setOnlySelected(event.target.checked)} />
						Only items on the form
					</label>
					<div className="flex gap-2 pb-0.5">
						<button
							type="button"
							className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
							onClick={() => setMany(shownItems, true)}
							disabled={!shownItems.length}
						>
							Add all shown
						</button>
						<button
							type="button"
							className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
							onClick={() => setMany(shownItems, false)}
							disabled={!shownItems.length}
						>
							Remove all shown
						</button>
					</div>
				</div>

				{isLoading ? (
					<p className="p-4 text-sm text-slate-500" role="status">Loading the branch items…</p>
				) : !branchItems.length ? (
					<p className="p-4 text-sm text-slate-500">No items were found in this branch&apos;s inventory.</p>
				) : !shownItems.length ? (
					<p className="p-4 text-sm text-slate-500">No items match those filters.</p>
				) : (
					<div className="max-h-[560px] overflow-y-auto">
						{shownByCategory.map(([categoryName, items]) => {
							const selectedInCategory = items.filter((item) => selectedIds.has(item.stock_inventory_id)).length
							return (
								<div key={categoryName}>
									<div className="sticky top-0 z-[1] flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2">
										<p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
											{categoryName} <span className="font-normal normal-case text-slate-400">· {selectedInCategory} of {items.length} on the form</span>
										</p>
										<button
											type="button"
											className="text-xs font-medium text-teal-700 hover:underline"
											onClick={() => setMany(items, selectedInCategory < items.length)}
										>
											{selectedInCategory < items.length ? 'Add all' : 'Remove all'}
										</button>
									</div>
									<ul className="divide-y divide-slate-100">
										{items.map((item) => {
											const isSelected = selectedIds.has(item.stock_inventory_id)
											return (
												<li key={item.stock_inventory_id}>
													<button
														type="button"
														role="checkbox"
														aria-checked={isSelected}
														onClick={() => toggleItem(item.stock_inventory_id)}
														className={cx(
															'flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition',
															isSelected ? 'bg-teal-50/60' : 'hover:bg-slate-50'
														)}
													>
														{isSelected
															? <CheckSquare className="size-5 shrink-0 text-teal-700" aria-hidden="true" />
															: <Square className="size-5 shrink-0 text-slate-300" aria-hidden="true" />}
														<span className="min-w-0 flex-1">
															<span className="block font-medium text-slate-900">{item.item_description}</span>
															<span className="block text-xs text-slate-500">
																{item.stock_no}{item.unit_of_measure ? ` · ${item.unit_of_measure}` : ''}
															</span>
														</span>
														<span className="shrink-0 text-xs text-slate-500">
															On hand: {Number(item.available ?? 0).toLocaleString()}
														</span>
													</button>
												</li>
											)
										})}
									</ul>
								</div>
							)
						})}
					</div>
				)}
			</div>
		</div>
	)
}
