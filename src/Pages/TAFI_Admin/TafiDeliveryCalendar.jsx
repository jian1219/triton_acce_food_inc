import { useEffect, useMemo, useState } from 'react'
import { listTafiAdminStockDeliveries } from '../../lib/supabase'
import { groupDeliveryRecords } from '../../lib/stockFlow'
import { withoutHeadOffice } from '../../lib/branches'
import DeliveryCalendar from '../../components/DeliveryCalendar'

// TAFI Admin > Branch Stock Requests > Delivery Calendar: which items were delivered to which branch, by day.
export default function TafiDeliveryCalendar({ sessionToken }) {
	const [rows, setRows] = useState([])
	const [isLoading, setIsLoading] = useState(Boolean(sessionToken))
	const [errorMessage, setErrorMessage] = useState('')
	const [branchFilter, setBranchFilter] = useState('')

	useEffect(() => {
		let isCurrent = true
		if (!sessionToken) return undefined
		listTafiAdminStockDeliveries(sessionToken).then(({ data, error }) => {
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
	const shown = branchFilter ? records.filter((record) => record.branchName === branchFilter) : records

	return (
		<>
			<div className="tafi-stock-inventory-filters">
				<label>
					<span>Branch</span>
					<select value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}>
						<option value="">All branches</option>
						{branches.map((branch) => <option key={branch} value={branch}>{branch}</option>)}
					</select>
				</label>
			</div>
			{errorMessage && <p className="accountant-inventory-error" role="alert">{errorMessage}</p>}
			{isLoading
				? <p className="accountant-inventory-empty" role="status">Loading deliveries...</p>
				: <DeliveryCalendar records={shown} />}
		</>
	)
}
