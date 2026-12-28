import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, CheckCircle2, ClipboardCheck, Clock, Send } from 'lucide-react'
import { cx } from '../../components/ui'
import { useConfirm } from '../../lib/ConfirmationContext'
import { listBranchStockCountItems, listBranchStockCounts, saveBranchStockCount } from '../../lib/supabase'

const QTY_PATTERN = /^\d+(\.\d{1,3})?$/

function formatCountDate(value, withTime = false) {
	if (!value) return ''
	const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00+08:00`) : new Date(value)
	return new Intl.DateTimeFormat(undefined, {
		timeZone: 'Asia/Manila',
		dateStyle: 'medium',
		...(withTime ? { timeStyle: 'short' } : {})
	}).format(date)
}

const statusLabels = {
	sent: { label: 'To count', className: 'bg-amber-100 text-amber-800' },
	submitted: { label: 'Waiting for TAFI review', className: 'bg-sky-100 text-sky-800' },
	applied: { label: 'Applied', className: 'bg-emerald-100 text-emerald-800' }
}

function CountForm({ sessionToken, form, onBack, onSaved }) {
	const confirm = useConfirm()
	const [items, setItems] = useState([])
	const [values, setValues] = useState({})
	const [isLoading, setIsLoading] = useState(true)
	const [isSaving, setIsSaving] = useState(false)
	const [error, setError] = useState('')
	const [notice, setNotice] = useState('')
	const [search, setSearch] = useState('')
	const [onlyBlank, setOnlyBlank] = useState(false)
	const isEditable = form.status === 'sent'

	useEffect(() => {
		let isCurrent = true
		const load = async () => {
			const { data, error: loadError } = await listBranchStockCountItems(sessionToken, form.count_id)
			if (!isCurrent) return
			setIsLoading(false)
			if (loadError) {
				setError(loadError.message)
				return
			}
			setItems(data ?? [])
			setValues(Object.fromEntries((data ?? []).map((item) => [
				item.branch_inventory_id,
				item.counted_qty === null || item.counted_qty === undefined ? '' : String(Number(item.counted_qty))
			])))
		}
		void load()
		return () => {
			isCurrent = false
		}
	}, [form.count_id, sessionToken])

	const filledCount = items.filter((item) => values[item.branch_inventory_id] !== '').length
	const invalidIds = useMemo(() => new Set(
		items
			.filter((item) => values[item.branch_inventory_id] !== '' && !QTY_PATTERN.test(String(values[item.branch_inventory_id]).trim()))
			.map((item) => item.branch_inventory_id)
	), [items, values])
	const shownGroups = useMemo(() => {
		const query = search.trim().toLocaleLowerCase()
		const groups = new Map()
		items.forEach((item) => {
			if (onlyBlank && values[item.branch_inventory_id] !== '') return
			if (query && ![item.item_description, item.stock_no, item.unit_of_measure]
				.some((value) => String(value ?? '').toLocaleLowerCase().includes(query))) return
			const key = item.category || 'Other'
			if (!groups.has(key)) groups.set(key, [])
			groups.get(key).push(item)
		})
		return [...groups.entries()]
	}, [items, onlyBlank, search, values])

	const save = async (submit) => {
		setError('')
		setNotice('')
		if (invalidIds.size) {
			setError('Some counts are not valid numbers. Use numbers only, like 12 or 2.5.')
			return
		}
		if (submit) {
			if (filledCount < items.length) {
				setError(`Enter a count for every item before submitting (${items.length - filledCount} left). Enter 0 if you have none.`)
				setOnlyBlank(true)
				return
			}
			const confirmed = await confirm({
				title: 'Submit the stock count to TAFI?',
				message: 'Please double-check your counts. After you submit, you can no longer change them unless TAFI sends the form back.',
				confirmLabel: 'Submit to TAFI'
			})
			if (!confirmed) return
		}

		setIsSaving(true)
		const payload = items.map((item) => {
			const raw = String(values[item.branch_inventory_id] ?? '').trim()
			return { branch_inventory_id: item.branch_inventory_id, counted_qty: raw === '' ? null : Number(raw) }
		})
		const { error: saveError } = await saveBranchStockCount(sessionToken, form.count_id, payload, submit)
		setIsSaving(false)
		if (saveError) {
			setError(saveError.message)
			return
		}
		if (submit) {
			onSaved('Your stock count was submitted to TAFI. Thank you!')
			return
		}
		setNotice('Saved. You can continue counting later.')
		onSaved(null)
	}

	return (
		<div className="space-y-4">
			<button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline">
				<ArrowLeft className="size-4" aria-hidden="true" /> Back to stock count forms
			</button>

			<div className="rounded-2xl border border-slate-200 bg-white p-5">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div>
						<p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-700">Stock count from TAFI</p>
						<h2 className="mt-1 text-xl font-semibold text-slate-900">{form.title}</h2>
						<p className="mt-1 text-sm text-slate-600">
							Sent {formatCountDate(form.sent_at)}{form.due_date ? ` · Please finish by ${formatCountDate(form.due_date)}` : ''}
						</p>
						{form.note && <p className="mt-2 text-sm text-slate-700">Note from TAFI: {form.note}</p>}
						{isEditable && form.return_note && (
							<p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">TAFI sent this back: {form.return_note}</p>
						)}
					</div>
					<div className="text-right">
						<p className="text-2xl font-semibold text-slate-900">{filledCount} / {items.length}</p>
						<p className="text-xs text-slate-500">items counted</p>
					</div>
				</div>
				{isEditable && (
					<p className="mt-3 text-sm text-slate-600">
						Count what you <strong>actually have now</strong> in the branch and type the number for each item. Type <strong>0</strong> if you have none.
						Press <strong>Save</strong> anytime and continue later, then <strong>Submit to TAFI</strong> when every item is counted.
					</p>
				)}
			</div>

			{error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
			{notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{notice}</p>}

			<div className="rounded-2xl border border-slate-200 bg-white">
				<div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-4">
					<label className="min-w-56 flex-1 text-sm">
						<span className="mb-1 block font-medium text-slate-700">Search items</span>
						<input
							type="search"
							className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
							placeholder="Item name, stock no. or unit"
							value={search}
							onChange={(event) => setSearch(event.target.value)}
						/>
					</label>
					{isEditable && (
						<label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
							<input type="checkbox" checked={onlyBlank} onChange={(event) => setOnlyBlank(event.target.checked)} />
							Only items not counted yet
						</label>
					)}
				</div>

				{isLoading ? (
					<p className="p-4 text-sm text-slate-500" role="status">Loading the items…</p>
				) : !shownGroups.length ? (
					<p className="p-4 text-sm text-slate-500">{onlyBlank ? 'Every item is counted.' : 'No items match your search.'}</p>
				) : (
					<div>
						{shownGroups.map(([category, groupItems]) => (
							<div key={category}>
								<p className="sticky top-0 z-[1] border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
									{category}
								</p>
								<ul className="divide-y divide-slate-100">
									{groupItems.map((item) => {
										const value = values[item.branch_inventory_id] ?? ''
										const isInvalid = invalidIds.has(item.branch_inventory_id)
										return (
											<li key={item.branch_inventory_id} className="flex items-center gap-3 px-4 py-2.5">
												<div className="min-w-0 flex-1">
													<p className="text-sm font-medium text-slate-900">{item.item_description}</p>
													<p className="text-xs text-slate-500">{item.stock_no}</p>
												</div>
												{isEditable ? (
													<label className="flex items-center gap-2">
														<input
															type="text"
															inputMode="decimal"
															aria-label={`Count for ${item.item_description}`}
															className={cx(
																'w-24 rounded-lg border px-3 py-1.5 text-right text-sm',
																isInvalid ? 'border-red-400 bg-red-50' : value === '' ? 'border-amber-300' : 'border-slate-300'
															)}
															placeholder="Count"
															value={value}
															onChange={(event) => setValues((current) => ({ ...current, [item.branch_inventory_id]: event.target.value }))}
														/>
														<span className="w-16 truncate text-xs text-slate-500">{item.unit_of_measure}</span>
													</label>
												) : (
													<p className="text-sm font-semibold text-slate-900">
														{value === '' ? '—' : Number(value).toLocaleString()} <span className="text-xs font-normal text-slate-500">{item.unit_of_measure}</span>
													</p>
												)}
											</li>
										)
									})}
								</ul>
							</div>
						))}
					</div>
				)}
			</div>

			{isEditable && !isLoading && (
				<div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur">
					<span className="mr-auto text-sm text-slate-600">{filledCount} of {items.length} items counted</span>
					<button
						type="button"
						disabled={isSaving}
						onClick={() => save(false)}
						className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
					>
						{isSaving ? 'Saving…' : 'Save'}
					</button>
					<button
						type="button"
						disabled={isSaving}
						onClick={() => save(true)}
						className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
					>
						<Send className="size-4" aria-hidden="true" /> Submit to TAFI
					</button>
				</div>
			)}
		</div>
	)
}

export default function BranchStockCount({ branchAdmin }) {
	const sessionToken = branchAdmin?.session_token
	const [forms, setForms] = useState([])
	const [isLoading, setIsLoading] = useState(true)
	const [error, setError] = useState('')
	const [notice, setNotice] = useState('')
	const [openId, setOpenId] = useState('')

	const loadForms = useCallback(async () => {
		const { data, error: loadError } = await listBranchStockCounts(sessionToken)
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
			<CountForm
				key={openForm.count_id}
				sessionToken={sessionToken}
				form={openForm}
				onBack={() => setOpenId('')}
				onSaved={(message) => {
					void loadForms()
					if (message) {
						setNotice(message)
						setOpenId('')
					}
				}}
			/>
		)
	}

	return (
		<div className="space-y-4">
			<div>
				<p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-700">Inventory</p>
				<h2 className="mt-1 text-xl font-semibold text-slate-900">Stock Count</h2>
				<p className="mt-1 text-sm text-slate-600">TAFI sends these forms when it needs the branch to count the stock it has on hand.</p>
			</div>

			{error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
			{notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{notice}</p>}

			{isLoading ? (
				<p className="text-sm text-slate-500" role="status">Loading stock count forms…</p>
			) : !forms.length ? (
				<div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
					<ClipboardCheck className="mx-auto size-8 text-slate-300" aria-hidden="true" />
					<p className="mt-2 text-sm font-medium text-slate-700">No stock count forms yet</p>
					<p className="text-xs text-slate-500">When TAFI sends one, it will show here and on your Overview.</p>
				</div>
			) : (
				<ul className="space-y-3">
					{forms.map((form) => {
						const status = statusLabels[form.status] ?? statusLabels.sent
						return (
							<li key={form.count_id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4">
								<span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', form.status === 'sent' ? 'bg-amber-100 text-amber-700' : form.status === 'applied' ? 'bg-emerald-100 text-emerald-700' : 'bg-sky-100 text-sky-700')}>
									{form.status === 'applied'
										? <CheckCircle2 className="size-5" aria-hidden="true" />
										: form.status === 'submitted'
											? <Clock className="size-5" aria-hidden="true" />
											: <ClipboardCheck className="size-5" aria-hidden="true" />}
								</span>
								<div className="min-w-0 flex-1">
									<div className="flex flex-wrap items-center gap-2">
										<p className="font-semibold text-slate-900">{form.title}</p>
										<span className={cx('rounded-full px-2 py-0.5 text-xs font-semibold', status.className)}>{status.label}</span>
									</div>
									<p className="text-xs text-slate-500">
										Sent {formatCountDate(form.sent_at)}
										{form.due_date ? ` · Due ${formatCountDate(form.due_date)}` : ''}
										{` · ${form.counted_count} of ${form.item_count} items counted`}
										{form.applied_at ? ` · Applied ${formatCountDate(form.applied_at)}` : ''}
									</p>
									{form.status === 'sent' && form.return_note && (
										<p className="mt-1 text-xs text-amber-800">TAFI sent this back: {form.return_note}</p>
									)}
								</div>
								<button
									type="button"
									onClick={() => {
										setNotice('')
										setOpenId(form.count_id)
									}}
									className={cx(
										'rounded-lg px-4 py-2 text-sm font-semibold',
										form.status === 'sent' ? 'bg-teal-700 text-white hover:bg-teal-800' : 'border border-slate-300 text-slate-700 hover:bg-slate-50'
									)}
								>
									{form.status === 'sent' ? (form.counted_count ? 'Continue counting' : 'Start counting') : 'View'}
								</button>
							</li>
						)
					})}
				</ul>
			)}
		</div>
	)
}

// Shown on the Branch Admin Overview while TAFI is waiting for a count.
export function BranchStockCountNotice({ sessionToken, onNavigate }) {
	const [openForms, setOpenForms] = useState([])

	useEffect(() => {
		let isCurrent = true
		const load = async () => {
			if (!sessionToken) return
			const { data } = await listBranchStockCounts(sessionToken)
			if (!isCurrent) return
			setOpenForms((data ?? []).filter((form) => form.status === 'sent'))
		}
		void load()
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	if (!openForms.length) return null
	const first = openForms[0]

	return (
		<section data-part="branch-overview#count" className="flex flex-col gap-4 rounded-2xl border-2 border-teal-600 bg-teal-50 p-5 sm:flex-row sm:items-center" aria-label="Stock count request from TAFI">
			<span className="grid size-12 shrink-0 place-items-center rounded-xl bg-teal-700 text-white">
				<ClipboardCheck className="size-6" aria-hidden="true" />
			</span>
			<div className="min-w-0 flex-1">
				<p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-700">From TAFI · action needed</p>
				<h2 className="mt-1 text-lg font-semibold text-slate-900">
					{openForms.length === 1 ? `Please count your current stock: ${first.title}` : `TAFI sent ${openForms.length} stock count forms`}
				</h2>
				<p className="mt-0.5 text-sm text-slate-700">
					Enter how many of each item you have on hand now.
					{first.due_date ? ` Please finish by ${formatCountDate(first.due_date)}.` : ''}
					{` ${first.counted_count} of ${first.item_count} items counted so far.`}
				</p>
				{first.return_note && <p className="mt-1 text-sm text-amber-800">TAFI sent this back: {first.return_note}</p>}
			</div>
			{onNavigate && (
				<button
					type="button"
					onClick={() => onNavigate('Stock Count')}
					className="shrink-0 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800"
				>
					{first.counted_count ? 'Continue counting' : 'Count now'}
				</button>
			)}
		</section>
	)
}
