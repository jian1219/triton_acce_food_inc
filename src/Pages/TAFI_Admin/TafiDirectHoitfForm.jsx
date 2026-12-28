import { useEffect, useMemo, useState } from 'react'
import { FilePlus2, Trash2 } from 'lucide-react'
import FormModal from '../../components/FormModal'
import { useConfirm } from '../../lib/ConfirmationContext'
import { createTafiAdminHoitfWithoutRequest, listTafiAdminBranches } from '../../lib/supabase'
import { withoutHeadOffice } from '../../lib/branches'

// A HOITF for items given to a branch that sent no request (for example, its Branch Admin was off
// duty). Saving makes a delivered HOITF: TAFI stock goes down and the branch has the items as
// received. Migration 20261228150000.

const formatNumber = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 })
const OPEN_STATUSES = ['pending', 'approved', 'preparing', 'delivered']
const MAX_RESULTS = 8
const fieldClass = 'w-full rounded border border-slate-300 px-2 py-1.5'

// requests: every branch request, to warn when the branch already asked for the item.
export default function TafiDirectHoitfForm({ sessionToken, barcodeOptions, isLoadingBarcodes, requests, nextNumber, onClose, onSaved }) {
	const confirm = useConfirm()
	// Made once per form: saving again after a lost connection cannot give the items twice.
	const [hoitfId] = useState(() => crypto.randomUUID())
	const [branches, setBranches] = useState([])
	const [branchId, setBranchId] = useState('')
	const [search, setSearch] = useState('')
	const [lines, setLines] = useState([])
	const [note, setNote] = useState('')
	const [error, setError] = useState('')
	const [saving, setSaving] = useState(false)

	useEffect(() => {
		let isCurrent = true
		listTafiAdminBranches(sessionToken).then(({ data, error: loadError }) => {
			if (!isCurrent) return
			if (loadError) setError(loadError.message)
			else setBranches(withoutHeadOffice(data))
		})
		return () => { isCurrent = false }
	}, [sessionToken])

	const branchName = branches.find((branch) => branch.branch_id === branchId)?.branch_name ?? ''
	const results = useMemo(() => {
		const term = search.trim().toLowerCase()
		if (!term) return []
		const chosen = new Set(lines.map((line) => line.stock_no))
		return barcodeOptions.filter((option) => Number(option.scan_count) > 0 && !chosen.has(option.stock_no)
			&& [option.stock_no, option.item_description, option.barcode].some((value) => String(value ?? '').toLowerCase().includes(term)))
	}, [barcodeOptions, lines, search])

	const openRequestFor = (stockNo) => requests
		.filter((request) => request.branch_id === branchId && request.stock_no === stockNo && OPEN_STATUSES.includes(request.status))
		.reduce((sum, request) => sum + Number(request.quantity_requested ?? 0), 0)

	const addLine = (option) => {
		setLines((current) => [...current, { ...option, quantity: '' }])
		setSearch('')
		setError('')
	}
	// A barcode scanner types the code and presses Enter.
	const handleSearchKey = (event) => {
		if (event.key !== 'Enter') return
		event.preventDefault()
		const term = search.trim().toLowerCase()
		const exact = results.find((option) => String(option.barcode).toLowerCase() === term)
		if (exact) addLine(exact)
		else if (results.length === 1) addLine(results[0])
	}

	const problem = (() => {
		if (!branchId) return 'Choose the branch.'
		if (!lines.length) return 'Add at least one item.'
		for (const line of lines) {
			const quantity = Number(line.quantity)
			if (!Number.isInteger(quantity) || quantity <= 0) return `${line.stock_no}: enter a whole number greater than zero.`
			if (quantity > Number(line.scan_count)) return `${line.stock_no}: only ${formatNumber.format(line.scan_count)} left at TAFI.`
		}
		return ''
	})()

	const handleSubmit = async (event) => {
		event.preventDefault()
		if (saving) return
		if (problem) {
			setError(problem)
			return
		}
		const itemCount = `${lines.length} item${lines.length === 1 ? '' : 's'}`
		const accepted = await confirm({
			title: `Save this HOITF for ${branchName}?`,
			message: `${itemCount} will be taken out of TAFI stock and added to ${branchName}'s inventory as received. No Branch Admin confirmation is needed.`,
			confirmLabel: 'Save HOITF'
		})
		if (!accepted) return
		setSaving(true)
		setError('')
		const { data, error: saveError } = await createTafiAdminHoitfWithoutRequest(sessionToken, {
			id: hoitfId,
			branchId,
			items: lines.map((line) => ({ barcode: line.barcode, quantity: Number(line.quantity) })),
			note: note.trim()
		})
		if (saveError) {
			setSaving(false)
			setError(saveError.message)
			return
		}
		await onSaved({ hoitfNumber: data, branchName, itemCount })
	}

	return (
		<FormModal
			title="Make a HOITF without a request"
			subtitle={`For items given to a branch that did not send a request.${nextNumber ? ` Next No.: ${nextNumber}` : ''}`}
			icon={FilePlus2}
			size="lg"
			busy={saving}
			onClose={onClose}
		>
			<form className="space-y-4 text-sm text-slate-900" onSubmit={handleSubmit} noValidate>
				<div>
					<label className="block">
						<span className="mb-1 block font-semibold">Branch</span>
						<select className={fieldClass} value={branchId} onChange={(event) => { setBranchId(event.target.value); setError('') }} disabled={saving}>
							<option value="">Choose the branch</option>
							{branches.map((branch) => <option key={branch.branch_id} value={branch.branch_id}>{branch.branch_name}</option>)}
						</select>
					</label>
				</div>

				<div>
					<label className="block">
						<span className="mb-1 block font-semibold">Add an item</span>
						<input
							type="search"
							className={fieldClass}
							placeholder={isLoadingBarcodes ? 'Loading items...' : 'Type a name or stock no., or scan the barcode'}
							value={search}
							onChange={(event) => setSearch(event.target.value)}
							onKeyDown={handleSearchKey}
							disabled={saving || isLoadingBarcodes}
							autoComplete="off"
						/>
					</label>
					{search.trim() && (
						<ul className="mt-2 divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-300 bg-white">
							{results.slice(0, MAX_RESULTS).map((option) => (
								<li key={option.barcode}>
									<button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-100" onClick={() => addLine(option)}>
										<span className="min-w-0">
											<span className="block font-semibold">{option.item_description}</span>
											<span className="block text-xs text-slate-600">{option.stock_no} · {option.barcode}</span>
										</span>
										<span className="shrink-0 text-xs text-slate-600">{formatNumber.format(option.scan_count)} {option.unit_of_measure} left</span>
									</button>
								</li>
							))}
							{results.length > MAX_RESULTS && <li className="px-3 py-2 text-xs text-slate-600">{results.length - MAX_RESULTS} more. Type more letters to narrow it down.</li>}
							{!results.length && <li className="px-3 py-2 text-slate-600">No item with stock at TAFI matches, or it is already in the list.</li>}
						</ul>
					)}
				</div>

				{lines.length > 0 && (
					<ul className="divide-y divide-slate-200 rounded-lg border border-slate-300 bg-white">
						{lines.map((line) => {
							const alreadyAsked = branchId ? openRequestFor(line.stock_no) : 0
							return (
								<li key={line.barcode} className="px-3 py-2.5">
									<div className="flex flex-wrap items-center gap-3">
										<div className="min-w-[12rem] flex-1">
											<p className="font-semibold">{line.item_description}</p>
											<p className="text-xs text-slate-600">{line.stock_no} · {formatNumber.format(line.scan_count)} {line.unit_of_measure} left at TAFI</p>
										</div>
										<label className="flex items-center gap-2">
											<input
												type="number"
												min="1"
												step="1"
												inputMode="numeric"
												className="w-24 rounded border border-slate-300 px-2 py-1.5 text-right"
												aria-label={`Quantity of ${line.item_description}`}
												placeholder="Qty"
												value={line.quantity}
												onChange={(event) => {
													setLines((current) => current.map((item) => (item.barcode === line.barcode ? { ...item, quantity: event.target.value } : item)))
													setError('')
												}}
												disabled={saving}
											/>
											<span className="w-12 text-xs text-slate-600">{line.unit_of_measure}</span>
										</label>
										<button type="button" className="p-1.5 text-red-600 hover:text-red-800" aria-label={`Remove ${line.item_description}`} disabled={saving}
											onClick={() => setLines((current) => current.filter((item) => item.barcode !== line.barcode))}>
											<Trash2 size={16} aria-hidden="true" />
										</button>
									</div>
									{alreadyAsked > 0 && (
										<p className="mt-1.5 rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">
											{branchName} already has an open request for this item ({formatNumber.format(alreadyAsked)} {line.unit_of_measure}). If this is the same order, prepare that request instead, or it may be sent twice.
										</p>
									)}
								</li>
							)
						})}
					</ul>
				)}

				<div>
					<label className="block">
						<span className="mb-1 block font-semibold">Note (optional)</span>
						<input type="text" className={fieldClass} maxLength={300} placeholder="e.g. Branch Admin off duty, items given by TAFI" value={note} onChange={(event) => setNote(event.target.value)} disabled={saving} />
					</label>
				</div>

				{error && <p className="accountant-inventory-error" role="alert">{error}</p>}
				<div className="fm-actions">
					<button type="button" onClick={onClose} disabled={saving}>Cancel</button>
					<button type="submit" className="accountant-inventory-submit" disabled={saving || !branchId || !lines.length}>
						{saving ? 'Saving...' : 'Save HOITF'}
					</button>
				</div>
			</form>
		</FormModal>
	)
}
