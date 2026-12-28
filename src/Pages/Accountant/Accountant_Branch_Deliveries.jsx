import { Fragment, useEffect, useMemo, useState } from 'react'
import { ChevronDown, Download } from 'lucide-react'
import { listAccountantStockDeliveries } from '../../lib/supabase'
import {
	StatusBadge,
	deliveryRecordStatus,
	downloadDeliveryRecordHoitf,
	formatPeso,
	formatQuantity,
	groupDeliveryRecords,
	missingQuantity
} from '../../lib/stockFlow'
import { withoutHeadOffice } from '../../lib/branches'
import DeliveryCalendar from '../../components/DeliveryCalendar'

// Read-only: every HOITF delivered to a branch, what the branch counted, and any missing items.
export default function AccountantBranchDeliveries({ sessionToken }) {
	const [rows, setRows] = useState([])
	const [isLoading, setIsLoading] = useState(Boolean(sessionToken))
	const [errorMessage, setErrorMessage] = useState('')
	const [notice, setNotice] = useState('')
	const [branchFilter, setBranchFilter] = useState('')
	const [monthFilter, setMonthFilter] = useState('')
	const [expandedId, setExpandedId] = useState('')
	const [downloadingId, setDownloadingId] = useState('')

	useEffect(() => {
		let isCurrent = true
		if (!sessionToken) return undefined
		listAccountantStockDeliveries(sessionToken).then(({ data, error }) => {
			if (!isCurrent) return
			setIsLoading(false)
			if (error) setErrorMessage(error.message)
			else setRows(data ?? [])
		})
		return () => {
			isCurrent = false
		}
	}, [sessionToken])

	const records = useMemo(() => groupDeliveryRecords(withoutHeadOffice(rows)), [rows])
	const branches = useMemo(() => [...new Set(records.map((record) => record.branchName))].sort(), [records])
	const filtered = records.filter((record) => (
		(!branchFilter || record.branchName === branchFilter)
		&& (!monthFilter || String(record.deliveredAt).slice(0, 7) === monthFilter)
	))
	const sum = (key) => filtered.every((record) => record[key] !== null)
		? filtered.reduce((total, record) => total + record[key], 0)
		: null
	const openReports = filtered.reduce((total, record) => total + record.openReports, 0)

	const download = async (record) => {
		setDownloadingId(record.preparationId)
		setErrorMessage('')
		try {
			setNotice(`Downloaded ${await downloadDeliveryRecordHoitf(record)}.`)
		} catch (error) {
			setErrorMessage(error instanceof Error ? error.message : 'Unable to prepare the HOITF workbook.')
		} finally {
			setDownloadingId('')
		}
	}

	return (
		<section className="accountant-inventory-section">
			<div className="accountant-inventory-list-heading">
				<div>
					<h2>Branch deliveries and receipts</h2>
					<p>Every HOITF released to a branch, what the branch counted on arrival, and any missing items.</p>
				</div>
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
					<span>Delivered in</span>
					<input type="month" value={monthFilter} onChange={(event) => setMonthFilter(event.target.value)} />
				</label>
			</div>
			{errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}
			{!isLoading && (
				<DeliveryCalendar records={branchFilter ? records.filter((record) => record.branchName === branchFilter) : records} />
			)}
			{notice && <p className="accountant-inventory-notice" role="status">{notice}</p>}
			{!isLoading && filtered.length > 0 && (
				<div className="stock-flow-summary">
					<div><strong>{filtered.length}</strong><span>Deliveries</span></div>
					<div><strong>{formatPeso(sum('amountDelivered'))}</strong><span>Delivered value</span></div>
					<div><strong>{formatPeso(filtered.every((record) => record.isReceived) ? sum('amountReceived') : null)}</strong><span>Received value</span></div>
					<div><strong>{openReports}</strong><span>Open missing-item reports</span></div>
				</div>
			)}
			{isLoading ? (
				<p className="accountant-inventory-empty" role="status">Loading deliveries...</p>
			) : filtered.length ? (
				<div className="accountant-inventory-table-wrap">
					<table className="accountant-inventory-table">
						<thead>
							<tr>
								<th scope="col">HOITF No.</th>
								<th scope="col">Branch</th>
								<th scope="col">Delivered</th>
								<th scope="col">Received</th>
								<th scope="col">Delivered value</th>
								<th scope="col">Received value</th>
								<th scope="col">Status</th>
								<th scope="col"><span className="stock-flow-sr-only">Actions</span></th>
							</tr>
						</thead>
						<tbody>
							{filtered.map((record) => {
								const isExpanded = expandedId === record.preparationId
								return (
									<Fragment key={record.preparationId}>
										<tr>
											<td>
												<button
													type="button"
													className="stock-flow-link"
													aria-expanded={isExpanded}
													onClick={() => setExpandedId(isExpanded ? '' : record.preparationId)}
												>
													<ChevronDown size={14} aria-hidden="true" className={isExpanded ? 'stock-flow-chevron-open' : undefined} />
													{record.hoitfNumber ?? '—'}
												</button>
											</td>
											<td>{record.branchName}</td>
											<td>{new Date(record.deliveredAt).toLocaleString()}</td>
											<td>{record.receivedAt ? new Date(record.receivedAt).toLocaleString() : '—'}</td>
											<td>{formatPeso(record.amountDelivered)}</td>
											<td>{formatPeso(record.amountReceived)}</td>
											<td><StatusBadge status={deliveryRecordStatus(record)} /></td>
											<td>
												<button
													type="button"
													className="accountant-inventory-add-toggle"
													disabled={Boolean(downloadingId)}
													onClick={() => download(record)}
												>
													<Download size={15} aria-hidden="true" />
													{downloadingId === record.preparationId ? 'Preparing…' : 'HOITF'}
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
																<th scope="col">Missing</th>
																<th scope="col">Unit cost</th>
																<th scope="col">Amount received</th>
																<th scope="col">Notes</th>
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
																	<td>{missingQuantity(item) > 0 ? <StatusBadge row={{ ...item, status: 'received' }} /> : '—'}</td>
																	<td>{formatPeso(item.unit_price)}</td>
																	<td>{formatPeso(item.amount_received)}</td>
																	<td className="stock-flow-notes">
																		{item.receipt_note && <span><b>Branch:</b> {item.receipt_note}</span>}
																		{item.discrepancy_resolution_note && <span><b>TAFI:</b> {item.discrepancy_resolution_note}</span>}
																		{!item.receipt_note && !item.discrepancy_resolution_note && '—'}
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
			) : (
				<p className="accountant-inventory-empty">
					{records.length ? 'No deliveries match those filters.' : 'No deliveries to branches yet.'}
				</p>
			)}
		</section>
	)
}
