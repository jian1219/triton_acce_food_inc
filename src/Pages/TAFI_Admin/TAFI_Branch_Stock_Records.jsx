import { useCallback, useEffect, useState } from 'react'
import { StockMovementsReport } from '../../components/stockMovements'
import { withoutHeadOffice } from '../../lib/branches'
import { listFinanceBranchStockMovements, listTafiAdminBranches } from '../../lib/supabase'

/** Branch stock in / consumption for TAFI Admin and the Accountant. */
export default function TafiBranchStockRecords({ sessionToken, listBranches = listTafiAdminBranches, roleLabel = 'TAFI Admin' }) {
	const [branchState, setBranchState] = useState({ loaded: false, branches: [] })

	useEffect(() => {
		let cancelled = false
		listBranches(sessionToken).then(({ data }) => {
			if (!cancelled) setBranchState({ loaded: true, branches: withoutHeadOffice(data ?? []) })
		})
		return () => { cancelled = true }
	}, [listBranches, sessionToken])

	const load = useCallback(
		(from, to, branchId) => listFinanceBranchStockMovements(sessionToken, branchId, from, to),
		[sessionToken]
	)

	return (
		<StockMovementsReport
			eyebrow={`${roleLabel} · All branches`}
			load={load}
			branches={branchState.branches}
			isLoadingBranches={!branchState.loaded}
			fileLabel="Branches"
		/>
	)
}
