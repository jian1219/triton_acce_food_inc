import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, CheckSquare, ClipboardCheck, Send, Square } from 'lucide-react'
import { cx } from '../../components/ui'
import { useConfirm } from '../../lib/ConfirmationContext'
import {
	applyTafiAdminStockCount,
	listTafiAdminBranchInventory,
	listTafiAdminBranches,
	listTafiAdminStockCountItems,
	listTafiAdminStockCounts,
	sendTafiAdminStockCount,
	updateTafiAdminStockCountStatus
} from '../../lib/supabase'
import { useViewOnly } from '../../lib/viewOnly'

const statusStyles = {
	sent: { label: 'Waiting for the branch', className: 'bg-amber-100 text-amber-800' },
	submitted: { label: 'Submitted · review it', className: 'bg-sky-100 text-sky-800' },
	applied: { label: 'Applied', className: 'bg-emerald-100 text-emerald-800' },
	cancelled: { label: 'Cancelled', className: 'bg-slate-100 text-slate-600' }
}

function formatDate(value) {
	if (!value) return ''
	const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+08:00`) : new Date(value)
	return new Intl.DateTimeFormat(undefined, { timeZone: 'Asia/Manila', dateStyle: 'medium' }).format(date)
}

const formatQty = (value) => (value === null || value === undefined ? '—' : Number(value).toLocaleString(undefined, { maximumFractionDigits: 3 }))

function SendForm({ sessionToken, onSent }) {
	const confirm = useConfirm()
	const [branches, setBranches] = useState([])
	const [items, setItems] = useState([])
	const [branchIds, setBranchIds] = useState(() => new Set())
	const [itemIds, setItemIds] = useState(() => new Set())
	const [title, setTitle] = useState('Starting stock count')
	const [dueDate, setDueDate] = useState('')
	const [note, setNote] = useState('')
	const [search, setSearch] = useState('')
	const [category, setCategory] = useState('')
	const [isLoading, setIsLoading] = useState(true)
	const [isSending, setIsSending] = useState(false)
	const [error, setError] = useState('')

	useEffect(() => {
		let isCurrent = true
		const load = async () => {
			const [branchResult, itemResult] = await Promise.all([
				listTafiAdminBranches(sessionToken),
				listTafiAdminBranchInventory(sessionToken)
			])
			if (!isCurrent) return
			setIsLoading(false)
			const loadError = branchResult.error ?? itemResult.error
			if (loadError) {
				setError(loadError.message)
				return
			}
			const branchList = (branchResult.data ?? []).filter((branch) => String(branch.branch_name ?? '').trim() !== 'TAFI - HO')
			const unique = new Map()
			;(itemResult.data ?? []).forEach((row) => {
				if (row.stock_inventory_id && !unique.has(row.stock_inventory_id)) unique.set(row.stock_inventory_id, row)
			})
			const itemList = [...unique.values()].sort((a, b) => (
				String(a.category ?? '').localeCompare(String(b.category ?? ''))
				|| String(a.item_description ?? '').localeCompare(String(b.item_description ?? ''))
			))
			setBranches(branchList)
			setBranchIds(new Set(branchList.map((branch) => branch.branch_id)))
			setItems(itemList)
			setItemIds(new Set(itemList.map((item) => item.stock_inventory_id)))
		}
		void load()
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	const categories = useMemo(
		() => [...new Set(items.map((item) => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
		[items]
	)
	const shownItems = useMemo(() => {
		const query = search.trim().toLocaleLowerCase()
		return items.filter((item) => {
			if (category && item.category !== category) return false
			if (!query) return true
			return [item.stock_no, item.item_description, item.unit_of_measure]
				.some((value) => String(value ?? '').toLocaleLowerCase().includes(query))
		})
	}, [category, items, search])

	const toggle = (set, setter, id) => {
		const next = new Set(set)
		if (next.has(id)) next.delete(id)
		else next.add(id)
		setter(next)
	}
	const setManyItems = (list, isOn) => {
		const next = new Set(itemIds)
		list.forEach((item) => (isOn ? next.add(item.stock_inventory_id) : next.delete(item.stock_inventory_id)))
		setItemIds(next)
	}

	const handleSend = async () => {
		setError('')
		if (!title.trim()) return setError('Give the form a title.')
		if (!branchIds.size) return setError('Choose at least one branch.')
		if (!itemIds.size) return setError('Choose at least one item to count.')
		const branchNames = branches.filter((branch) => branchIds.has(branch.branch_id)).map((branch) => branch.branch_name)
		const confirmed = await confirm({
			title: 'Send the stock count form?',
			message: `${branchNames.join(' and ')} will see "${title.trim()}" on their Overview and count ${itemIds.size} item${itemIds.size === 1 ? '' : 's'}.`,
			confirmLabel: 'Send form'
		})
		if (!confirmed) return

		setIsSending(true)
		const { data, error: sendError } = await sendTafiAdminStockCount(sessionToken, {
			branchIds: [...branchIds],
			stockInventoryIds: [...itemIds],
			title: title.trim(),
			note: note.trim(),
			dueDate
		})
		setIsSending(false)
		if (sendError) {
			setError(sendError.message)
			return
		}
		setNote('')
		onSent(`Sent the stock count form to ${data} branch${data === 1 ? '' : 'es'}.`)
	}

	if (isLoading) return <p className="text-sm text-slate-500" role="status">Loading branches and items…</p>

	return (
		<div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
			<div>
				<h3 className="text-lg font-semibold text-slate-900">Send a stock count form</h3>
				<p className="text-sm text-slate-600">The branch sees it on its Overview, counts what it has on hand and submits. You review and apply the counts below.</p>
			</div>

			{error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}

			<div className="grid gap-4 md:grid-cols-3">
				<label className="text-sm md:col-span-2">
					<span className="mb-1 block font-medium text-slate-700">Title</span>
					<input className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={title} onChange={(event) => setTitle(event.target.value)} />
				</label>
				<label className="text-sm">
					<span className="mb-1 block font-medium text-slate-700">Finish by (optional)</span>
					<input type="date" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
				</label>
				<label className="text-sm md:col-span-3">
					<span className="mb-1 block font-medium text-slate-700">Note to the branch (optional)</span>
					<input className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="e.g. Count before opening on Monday" value={note} onChange={(event) => setNote(event.target.value)} />
				</label>
			</div>

			<div>
				<p className="mb-2 text-sm font-medium text-slate-700">Branches</p>
				<div className="flex flex-wrap gap-2">
					{branches.map((branch) => {
						const isOn = branchIds.has(branch.branch_id)
						return (
							<button
								key={branch.branch_id}
								type="button"
								role="checkbox"
								aria-checked={isOn}
								onClick={() => toggle(branchIds, setBranchIds, branch.branch_id)}
								className={cx(
									'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium',
									isOn ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-300 text-slate-600'
								)}
							>
								{isOn ? <CheckSquare className="size-4" aria-hidden="true" /> : <Square className="size-4" aria-hidden="true" />}
								{branch.branch_name}
							</button>
						)
					})}
				</div>
			</div>

			<div className="rounded-xl border border-slate-200">
				<div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
					<p className="mr-auto text-sm font-medium text-slate-700">
						Items to count: <strong className="text-slate-900">{itemIds.size}</strong> of {items.length}
					</p>
					<input
						type="search"
						className="w-56 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
						placeholder="Search items"
						value={search}
						onChange={(event) => setSearch(event.target.value)}
					/>
					<select className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm" value={category} onChange={(event) => setCategory(event.target.value)}>
						<option value="">All categories</option>
						{categories.map((name) => <option key={name} value={name}>{name}</option>)}
					</select>
					<button type="button" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50" onClick={() => setManyItems(shownItems, true)}>Add all shown</button>
					<button type="button" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50" onClick={() => setManyItems(shownItems, false)}>Remove all shown</button>
				</div>
				<ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
					{shownItems.map((item) => {
						const isOn = itemIds.has(item.stock_inventory_id)
						return (
							<li key={item.stock_inventory_id}>
								<button
									type="button"
									role="checkbox"
									aria-checked={isOn}
									onClick={() => toggle(itemIds, setItemIds, item.stock_inventory_id)}
									className={cx('flex w-full items-center gap-3 px-3 py-2 text-left text-sm', isOn ? 'bg-teal-50/50' : 'hover:bg-slate-50')}
								>
									{isOn ? <CheckSquare className="size-4 shrink-0 text-teal-700" aria-hidden="true" /> : <Square className="size-4 shrink-0 text-slate-300" aria-hidden="true" />}
									<span className="min-w-0 flex-1 truncate">{item.item_description}</span>
									<span className="shrink-0 text-xs text-slate-500">{item.stock_no} · {item.category}</span>
								</button>
							</li>
						)
					})}
				</ul>
			</div>

			<div className="flex justify-end">
				<button
					type="button"
					disabled={isSending}
					onClick={handleSend}
					className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
				>
					<Send className="size-4" aria-hidden="true" /> {isSending ? 'Sending…' : 'Send to branches'}
				</button>
			</div>
		</div>
	)
}

function ReviewForm({ sessionToken, form, onBack, onChanged }) {
	const confirm = useConfirm()
	const [items, setItems] = useState([])
	const [isLoading, setIsLoading] = useState(true)
	const [isWorking, setIsWorking] = useState(false)
	const [error, setError] = useState('')
	const [returnNote, setReturnNote] = useState('')

	useEffect(() => {
		let isCurrent = true
		const load = async () => {
			const { data, error: loadError } = await listTafiAdminStockCountItems(sessionToken, form.count_id)
			if (!isCurrent) return
			setIsLoading(false)
			if (loadError) setError(loadError.message)
			else setItems(data ?? [])
		}
		void load()
		return () => {
			isCurrent = false
		}
	}, [form.count_id, form.status, sessionToken])

	const changedCount = items.filter((item) => item.counted_qty !== null && Number(item.counted_qty) !== Number(item.current_available)).length

	const run = async (action) => {
		setError('')
		if (action === 'apply') {
			const confirmed = await confirm({
				title: `Apply this count to ${form.branch_name}?`,
				message: `The branch stock will be set to the counted numbers (${changedCount} item${changedCount === 1 ? '' : 's'} will change). Every change is kept in the adjustment history.`,
				confirmLabel: 'Apply counts'
			})
			if (!confirmed) return
		} else if (action === 'return') {
			if (!returnNote.trim()) {
				setError('Write what the branch should fix before sending it back.')
				return
			}
		} else if (action === 'cancel') {
			const confirmed = await confirm({
				title: 'Cancel this stock count form?',
				message: 'The branch will no longer see it. The branch stock does not change.',
				confirmLabel: 'Cancel form'
			})
			if (!confirmed) return
		}

		setIsWorking(true)
		const result = action === 'apply'
			? await applyTafiAdminStockCount(sessionToken, form.count_id)
			: await updateTafiAdminStockCountStatus(sessionToken, form.count_id, action, returnNote.trim())
		setIsWorking(false)
		if (result.error) {
			setError(result.error.message)
			return
		}
		onChanged(
			action === 'apply'
				? `Applied the count to ${form.branch_name}: ${result.data} item${result.data === 1 ? '' : 's'} changed.`
				: action === 'return'
					? `Sent the form back to ${form.branch_name}.`
					: 'The form was cancelled.'
		)
	}

	const status = statusStyles[form.status] ?? statusStyles.sent

	return (
		<div className="space-y-4">
			<button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline">
				<ArrowLeft className="size-4" aria-hidden="true" /> Back to all forms
			</button>
			<div className="rounded-2xl border border-slate-200 bg-white p-5">
				<div className="flex flex-wrap items-center gap-2">
					<h3 className="text-lg font-semibold text-slate-900">{form.branch_name} · {form.title}</h3>
					<span className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', status.className)}>{status.label}</span>
				</div>
				<p className="mt-1 text-sm text-slate-600">
					Sent {formatDate(form.sent_at)}
					{form.submitted_at ? ` · Submitted ${formatDate(form.submitted_at)}${form.submitted_by ? ` by ${form.submitted_by}` : ''}` : ''}
					{form.applied_at ? ` · Applied ${formatDate(form.applied_at)}` : ''}
					{` · ${form.counted_count} of ${form.item_count} items counted`}
				</p>
				{form.status === 'submitted' && (
					<p data-write className="mt-2 text-sm text-slate-700">
						Check the counts below. <strong>Apply counts</strong> sets the branch stock to these numbers. {changedCount} item{changedCount === 1 ? '' : 's'} will change.
					</p>
				)}
			</div>

			{error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}

			<div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
				<table className="w-full text-sm">
					<thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
						<tr>
							<th className="px-4 py-2">Item</th>
							<th className="px-4 py-2">Category</th>
							<th className="px-4 py-2 text-right">Branch count</th>
							<th className="px-4 py-2 text-right">{form.status === 'applied' ? 'Stock before apply' : 'Current system stock'}</th>
							<th className="px-4 py-2 text-right">Difference</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-slate-100">
						{isLoading ? (
							<tr><td colSpan={5} className="px-4 py-3 text-slate-500">Loading…</td></tr>
						) : items.map((item) => {
							const before = form.status === 'applied' ? item.previous_available : item.current_available
							const diff = item.counted_qty === null || before === null ? null : Number(item.counted_qty) - Number(before)
							return (
								<tr key={item.branch_inventory_id}>
									<td className="px-4 py-2">
										<p className="font-medium text-slate-900">{item.item_description}</p>
										<p className="text-xs text-slate-500">{item.stock_no} · {item.unit_of_measure}</p>
									</td>
									<td className="px-4 py-2 text-slate-600">{item.category}</td>
									<td className="px-4 py-2 text-right font-semibold text-slate-900">{formatQty(item.counted_qty)}</td>
									<td className="px-4 py-2 text-right text-slate-600">{formatQty(before)}</td>
									<td className={cx('px-4 py-2 text-right font-medium', diff > 0 ? 'text-emerald-700' : diff < 0 ? 'text-red-700' : 'text-slate-400')}>
										{diff === null ? '—' : diff === 0 ? '0' : `${diff > 0 ? '+' : ''}${formatQty(diff)}`}
									</td>
								</tr>
							)
						})}
					</tbody>
				</table>
			</div>

			{(form.status === 'submitted' || form.status === 'sent') && (
				<div data-write className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4">
					{form.status === 'submitted' && (
						<>
							<label className="min-w-64 flex-1 text-sm">
								<span className="mb-1 block font-medium text-slate-700">Send back with a note (if something is wrong)</span>
								<input
									className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
									placeholder="e.g. Please recount the rice and cooking oil"
									value={returnNote}
									onChange={(event) => setReturnNote(event.target.value)}
								/>
							</label>
							<button type="button" disabled={isWorking} onClick={() => run('return')} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
								Send back to branch
							</button>
						</>
					)}
					<button type="button" disabled={isWorking} onClick={() => run('cancel')} className="rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
						Cancel form
					</button>
					{form.status === 'submitted' && (
						<button type="button" disabled={isWorking} onClick={() => run('apply')} className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
							{isWorking ? 'Working…' : 'Apply counts'}
						</button>
					)}
				</div>
			)}
		</div>
	)
}

export default function TafiBranchStockCount({ sessionToken }) {
	const viewOnly = useViewOnly()
	const [forms, setForms] = useState([])
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState('')
	const [notice, setNotice] = useState('')
	const [openId, setOpenId] = useState('')
	const [showSend, setShowSend] = useState(false)

	const loadForms = useCallback(async () => {
		const { data, error: loadError } = await listTafiAdminStockCounts(sessionToken)
		setIsLoading(false)
		if (loadError) {
			setError(loadError.message)
			return
		}
		setError('')
		setForms(data ?? [])
	}, [sessionToken])

	useEffect(() => {
		void loadForms()
	}, [loadForms])

	const openForm = forms.find((form) => form.count_id === openId)
	if (openForm) {
		return (
			<ReviewForm
				sessionToken={sessionToken}
				form={openForm}
				onBack={() => setOpenId('')}
				onChanged={async (message) => {
					await loadForms()
					setNotice(message)
					setOpenId('')
				}}
			/>
		)
	}

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-700">Branch operations</p>
					<h2 className="mt-1 text-xl font-semibold text-slate-900">Branch Stock Count</h2>
					<p className="mt-1 text-sm text-slate-600">Ask the branches to count the stock they have on hand, then apply the counts as their stock.</p>
				</div>
				<button data-write
					type="button"
					onClick={() => setShowSend((value) => !value)}
					className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
				>
					<ClipboardCheck className="size-4" aria-hidden="true" /> {showSend ? 'Close' : 'New stock count form'}
				</button>
			</div>

			{notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{notice}</p>}
			{error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}

			{showSend && (
				<SendForm
					sessionToken={sessionToken}
					onSent={async (message) => {
						await loadForms()
						setNotice(message)
						setShowSend(false)
					}}
				/>
			)}

			{isLoading ? (
				<p className="text-sm text-slate-500" role="status">Loading stock count forms…</p>
			) : !forms.length ? (
				<div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
					<ClipboardCheck className="mx-auto size-8 text-slate-300" aria-hidden="true" />
					<p className="mt-2 text-sm font-medium text-slate-700">No stock count forms sent yet</p>
					<p className="text-xs text-slate-500">Press “New stock count form” to ask the branches for their current stock.</p>
				</div>
			) : (
				<div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
					<table className="w-full text-sm">
						<thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
							<tr>
								<th className="px-4 py-2">Branch</th>
								<th className="px-4 py-2">Form</th>
								<th className="px-4 py-2">Status</th>
								<th className="px-4 py-2">Counted</th>
								<th className="px-4 py-2">Sent</th>
								<th className="px-4 py-2" />
							</tr>
						</thead>
						<tbody className="divide-y divide-slate-100">
							{forms.map((form) => {
								const status = statusStyles[form.status] ?? statusStyles.sent
								return (
									<tr key={form.count_id}>
										<td className="px-4 py-2 font-medium text-slate-900">{form.branch_name}</td>
										<td className="px-4 py-2">
											<p className="text-slate-900">{form.title}</p>
											{form.due_date && <p className="text-xs text-slate-500">Due {formatDate(form.due_date)}</p>}
										</td>
										<td className="px-4 py-2">
											<span className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', status.className)}>{status.label}</span>
										</td>
										<td className="px-4 py-2 text-slate-700">{form.counted_count} / {form.item_count}</td>
										<td className="px-4 py-2 text-slate-600">{formatDate(form.sent_at)}</td>
										<td className="px-4 py-2 text-right">
											<button
												type="button"
												onClick={() => {
													setNotice('')
													setOpenId(form.count_id)
												}}
												className={cx(
													'rounded-lg px-3 py-1.5 text-xs font-semibold',
													form.status === 'submitted' ? 'bg-teal-700 text-white hover:bg-teal-800' : 'border border-slate-300 text-slate-700 hover:bg-slate-50'
												)}
											>
												{form.status === 'submitted' && !viewOnly ? 'Review & apply' : 'View'}
											</button>
										</td>
									</tr>
								)
							})}
						</tbody>
					</table>
				</div>
			)}
		</div>
	)
}
