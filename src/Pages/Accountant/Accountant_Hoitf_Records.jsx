import { useCallback, useEffect, useMemo, useState } from 'react'
import { Eye, Printer, RefreshCw } from 'lucide-react'
import { listAccountantHoitfRecords } from '../../lib/supabase'
import { formatPeso } from '../../lib/stockFlow'
import { formatSignatoryName } from '../../lib/branchFormInfo'
import TafiHoitfView from '../TAFI_Admin/TafiHoitfView'
import { downloadTafiHoitfPdf } from '../TAFI_Admin/tafiHoitfPdf'

// Read only: every Home Office Inventory Transfer Form, with the same form and PDF as TAFI Admin.
// Migration 20261228190000_accountant_hoitf_records.

const dateFormatter = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' })
// '2026-12' in Manila. By parts: browsers do not agree on the order of a formatted year and month.
const monthFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit' })
const monthKey = (value) => {
	const parts = monthFormatter.formatToParts(new Date(value))
	return `${parts.find((part) => part.type === 'year').value}-${parts.find((part) => part.type === 'month').value}`
}

function groupRecords(rows) {
	const records = new Map()
	rows.forEach((row) => {
		let record = records.get(row.preparation_id)
		if (!record) {
			record = {
				preparationId: row.preparation_id,
				hoitfNumber: row.hoitf_number,
				branchName: row.branch_name,
				status: row.status,
				assignedAt: row.assigned_at,
				withoutRequest: row.created_without_request,
				directNote: row.direct_note ?? '',
				receivedBy: formatSignatoryName(row.branch_admin_name),
				items: [],
				total: 0,
				unpriced: 0
			}
			records.set(row.preparation_id, record)
		}
		if (!row.item_id) return
		record.items.push(row)
		if (row.unit_price === null) record.unpriced += 1
		else record.total += Math.round(Number(row.unit_price) * Number(row.quantity) * 100) / 100
	})
	return [...records.values()]
}

export default function AccountantHoitfRecords({ sessionToken }) {
	const [rows, setRows] = useState([])
	const [isLoading, setIsLoading] = useState(true)
	const [errorMessage, setErrorMessage] = useState('')
	const [branchFilter, setBranchFilter] = useState('')
	const [monthFilter, setMonthFilter] = useState('')
	const [statusFilter, setStatusFilter] = useState('')
	const [viewingId, setViewingId] = useState('')
	const [downloadingId, setDownloadingId] = useState('')

	const load = useCallback(async () => {
		const { data, error } = await listAccountantHoitfRecords(sessionToken)
		setIsLoading(false)
		setErrorMessage(error?.message ?? '')
		if (!error) setRows(data ?? [])
	}, [sessionToken])
	useEffect(() => {
		const timer = window.setTimeout(load, 0)
		return () => window.clearTimeout(timer)
	}, [load])

	const records = useMemo(() => groupRecords(rows), [rows])
	const branches = useMemo(() => [...new Set(records.map((record) => record.branchName))].sort(), [records])
	const filtered = records.filter((record) => (
		(!branchFilter || record.branchName === branchFilter)
		&& (!monthFilter || monthKey(record.assignedAt) === monthFilter)
		&& (!statusFilter || record.status === statusFilter)
	))
	const delivered = filtered.filter((record) => record.status === 'delivered')
	const deliveredTotal = delivered.reduce((sum, record) => sum + record.total, 0)
	const unpriced = delivered.reduce((sum, record) => sum + record.unpriced, 0)
	const viewing = records.find((record) => record.preparationId === viewingId) ?? null

	const download = async (record) => {
		setDownloadingId(record.preparationId)
		setErrorMessage('')
		try {
			await downloadTafiHoitfPdf(record.items, record.branchName, record.hoitfNumber, record.assignedAt, record.receivedBy)
		} catch (error) {
			setErrorMessage(error instanceof Error ? error.message : 'Unable to prepare the HOITF PDF.')
		} finally {
			setDownloadingId('')
		}
	}

	return (
		<section className="accountant-inventory-section">
			<div className="accountant-inventory-list-heading">
				<div>
					<h2>HOITF records</h2>
					<p>Every Home Office Inventory Transfer Form made by TAFI Admin. View only.</p>
				</div>
				<button type="button" className="accountant-inventory-add-toggle" disabled={isLoading} onClick={() => { setIsLoading(true); load() }}>
					<RefreshCw size={16} aria-hidden="true" />
					{isLoading ? 'Loading...' : 'Refresh'}
				</button>
			</div>

			<div className="tafi-stock-inventory-filters">
				<label>
					<span>Branch</span>
					<select value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}>
						<option value="">All branches</option>
						{branches.map((branch) => <option key={branch} value={branch}>{branch}</option>)}
					</select>
				</label>
				<label className="tafi-stock-request-month-filter">
					<span>Month</span>
					<input type="month" value={monthFilter} onChange={(event) => setMonthFilter(event.target.value)} />
				</label>
				<label>
					<span>Status</span>
					<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
						<option value="">All</option>
						<option value="delivered">Delivered</option>
						<option value="preparing">In progress</option>
					</select>
				</label>
			</div>
			{errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}

			{filtered.length > 0 && (
				<div className="stock-flow-summary">
					<div><strong>{delivered.length}</strong><span>Delivered HOITF</span></div>
					<div><strong>{formatPeso(deliveredTotal)}</strong><span>Delivered value{unpriced ? `, without ${unpriced} unpriced item${unpriced === 1 ? '' : 's'}` : ''}</span></div>
					<div><strong>{filtered.length - delivered.length}</strong><span>In progress</span></div>
				</div>
			)}

			{isLoading && !rows.length ? (
				<p className="accountant-inventory-empty" role="status">Loading HOITF records...</p>
			) : filtered.length ? (
				<div className="accountant-inventory-table-wrap">
					<table className="accountant-inventory-table">
						<thead>
							<tr>
								<th scope="col">HOITF No.</th>
								<th scope="col">Date</th>
								<th scope="col">Branch</th>
								<th scope="col">Items</th>
								<th scope="col">Amount</th>
								<th scope="col">Status</th>
								<th scope="col">File</th>
							</tr>
						</thead>
						<tbody>
							{filtered.map((record) => (
								<tr key={record.preparationId}>
									<td>{record.hoitfNumber}</td>
									<td>{dateFormatter.format(new Date(record.assignedAt))}</td>
									<td>{record.branchName}</td>
									<td>{record.items.length}</td>
									<td>
										{record.items.length ? formatPeso(record.total) : '—'}
										{record.unpriced > 0 && <small className="block">{record.unpriced} without a price</small>}
									</td>
									<td>
										{record.status === 'delivered' ? 'Delivered' : 'In progress'}
										{record.withoutRequest && <small className="block">No branch request</small>}
									</td>
									<td className="tafi-hoitf-actions">
										<button type="button" className="accountant-inventory-add-toggle" onClick={() => setViewingId(record.preparationId)}>
											<Eye size={15} aria-hidden="true" />
											View
										</button>
										<button type="button" className="accountant-inventory-add-toggle" disabled={!record.items.length || Boolean(downloadingId)} onClick={() => download(record)}>
											<Printer size={15} aria-hidden="true" />
											{downloadingId === record.preparationId ? 'Preparing PDF...' : 'Print PDF'}
										</button>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			) : !errorMessage && (
				<p className="accountant-inventory-empty">{records.length ? 'No HOITF matches those filters.' : 'No HOITF has been made yet.'}</p>
			)}

			{viewing && (
				<TafiHoitfView record={viewing} onClose={() => setViewingId('')} onDownloadPdf={() => download(viewing)} isDownloading={downloadingId === viewing.preparationId} />
			)}
		</section>
	)
}
