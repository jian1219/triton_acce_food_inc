import { useCallback, useEffect, useState } from 'react'
import { Store } from 'lucide-react'
import { Alert, Select } from '../../components/ui'
import SalesUsageReport from '../../components/SalesUsageReport'
import { withoutHeadOffice } from '../../lib/branches'
import { listTafiAdminBranches } from '../../lib/supabase'
import { menuApi } from '../../lib/menuApi'

// TAFI Admin: menu sold vs stock used, one branch at a time.
export default function TafiMenuSalesUsage({ sessionToken }) {
  const [branches, setBranches] = useState([])
  const [branchId, setBranchId] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    listTafiAdminBranches(sessionToken).then(({ data, error: loadError }) => {
      if (!active) return
      if (loadError) return setError(loadError.message)
      const list = withoutHeadOffice(data ?? [])
      setBranches(list)
      setBranchId((current) => current || list[0]?.branch_id || '')
    })
    return () => { active = false }
  }, [sessionToken])

  const loadSummary = useCallback((start, end) => menuApi.tafiSalesSummary(sessionToken, branchId, start, end), [sessionToken, branchId])
  const loadUsage = useCallback((start, end) => menuApi.tafiUsageReport(sessionToken, branchId, start, end), [sessionToken, branchId])
  const branch = branches.find((row) => row.branch_id === branchId)

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-600">{branch?.branch_name ?? 'Branch'}</p>
        <p className="text-2xl font-semibold tracking-tight text-slate-900">Sales vs Usage</p>
        <p className="text-sm text-slate-500">Menu sold (from the branch's daily sales) compared with the stock it took out.</p>
      </div>
      <Alert>{error}</Alert>
      <SalesUsageReport
        key={branchId}
        loadSummary={branchId ? loadSummary : null}
        loadUsage={branchId ? loadUsage : null}
        branchLabel={(branch?.branch_name ?? 'branch').replace(/\s+/g, '-').toLowerCase()}
        toolbar={(
          <label className="flex items-center gap-2">
            <Store className="size-4 text-slate-400" aria-hidden="true" />
            <Select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="w-auto py-2" aria-label="Branch">
              {branches.length === 0 && <option value="">No branches</option>}
              {branches.map((row) => <option key={row.branch_id} value={row.branch_id}>{row.branch_name}</option>)}
            </Select>
          </label>
        )}
      />
    </div>
  )
}
