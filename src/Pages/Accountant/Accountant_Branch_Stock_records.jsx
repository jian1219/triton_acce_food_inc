import TafiBranchStockRecords from '../TAFI_Admin/TAFI_Branch_Stock_Records'
import { listAccountantInventoryBranches } from '../../lib/supabase'

export default function AccountantBranchStockRecords({ sessionToken }) {
	return <TafiBranchStockRecords sessionToken={sessionToken} listBranches={listAccountantInventoryBranches} roleLabel="Accountant" />
}
