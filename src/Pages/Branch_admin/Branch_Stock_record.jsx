import { useCallback } from 'react'
import { StockMovementsReport } from '../../components/stockMovements'
import { listBranchAdminStockMovements } from '../../lib/supabase'

export default function BranchStockRecord({ branchName = 'Branch', branchAdmin }) {
	const sessionToken = branchAdmin?.session_token
	const load = useCallback((from, to) => listBranchAdminStockMovements(sessionToken, from, to), [sessionToken])

	return <StockMovementsReport eyebrow={branchName} load={load} fileLabel={branchName} />
}
