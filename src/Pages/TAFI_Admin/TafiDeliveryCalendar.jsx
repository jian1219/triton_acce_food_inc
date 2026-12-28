import { useEffect, useMemo, useState } from 'react'
import { listTafiAdminStockDeliveries } from '../../lib/supabase'
import { groupDeliveryRecords } from '../../lib/stockFlow'
import { withoutHeadOffice } from '../../lib/branches'
import DeliveryCalendar from '../../components/DeliveryCalendar'
import DeliveryDateModal from '../Super_Admin/Delivery_Date_Modal'

// TAFI Admin > Branch Stock Requests > Overview: which items were delivered to which branch, by day.
// canEditDate: the Super Admin can correct when a HOITF was delivered.
export default function TafiDeliveryCalendar({ sessionToken, canEditDate = false }) {
	const [rows, setRows] = useState([])
	const [isLoading, setIsLoading] = useState(Boolean(sessionToken))
	const [errorMessage, setErrorMessage] = useState('')
	const [branchFilter, setBranchFilter] = useState('')
	const [editing, setEditing] = useState(null) // delivery record
	const [saved, setSaved] = useState(null) // { date, message, count }

	useEffect(() => {
		let isCurrent = true
		if (!sessionToken) return undefined
		listTafiAdminStockDeliveries(sessionToken).then(({ data, error }) => {
			if (!isCurrent) return
			setIsLoading(false)
			setErrorMessage(error?.message ?? '')
			if (!error) setRows(data ?? [])
		})
		return () => {
			isCurrent = false
		}
	}, [sessionToken, saved])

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
			{saved && <p className="accountant-inventory-notice" role="status">{saved.message}</p>}
			{isLoading
				? <p className="accountant-inventory-empty" role="status">Loading deliveries...</p>
				: (
					// A new key opens the calendar on the corrected day.
					<DeliveryCalendar key={saved?.count ?? 0} records={shown} openDay={saved?.date} onEditDate={canEditDate ? setEditing : undefined} />
				)}
			{editing && (
				<DeliveryDateModal
					record={editing}
					onClose={() => setEditing(null)}
					onSaved={({ date, message }) => {
						setEditing(null)
						setSaved((current) => ({ date, message, count: (current?.count ?? 0) + 1 }))
					}}
				/>
			)}
		</>
	)
}
