import { useShownTab } from '../../lib/hiddenSections'
import { lazy, Suspense } from 'react'
import { Boxes, ClipboardList, Package } from 'lucide-react'
import { cx } from '../../components/ui'
import useSessionStorageState from '../../lib/useSessionStorageState'

const TafiBranchInventoryStock = lazy(() => import('./TAFI_branch_inventory_stock'))
const TafiBranchStockCount = lazy(() => import('./TAFI_Branch_Stock_Count'))
const TafiBranchStockRecords = lazy(() => import('./TAFI_Branch_Stock_Records'))

// Branch Inventory Stock, Branch Stock Count and Branch Stock Records on one page, as tabs.
const tabs = [
	{ id: 'inventory', label: 'Inventory Stock', icon: Package, component: TafiBranchInventoryStock },
	{ id: 'count', label: 'Stock Count', icon: ClipboardList, component: TafiBranchStockCount },
	{ id: 'records', label: 'Stock Records', icon: Boxes, component: TafiBranchStockRecords }
]
const tabIds = tabs.map((tab) => tab.id)

export default function TafiBranchStock({ sessionToken }) {
	const [activeTab, setActiveTab] = useShownTab('branch-stock', useSessionStorageState('tafi-admin-branch-stock-tab', 'inventory', tabIds))
	const ActivePage = (tabs.find((tab) => tab.id === activeTab) ?? tabs[0]).component

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap gap-2" role="tablist" aria-label="Branch stock">
				{tabs.map(({ id, label, icon: Icon }) => (
					<button
						data-part={`branch-stock#${id}`}
						key={id}
						type="button"
						role="tab"
						aria-selected={activeTab === id}
						onClick={() => setActiveTab(id)}
						className={cx(
							'inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium ring-1 transition',
							activeTab === id ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'
						)}
					>
						<Icon className="size-4" aria-hidden="true" />
						{label}
					</button>
				))}
			</div>
			<Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}>
				<div key={activeTab} role="tabpanel">
					<ActivePage sessionToken={sessionToken} />
				</div>
			</Suspense>
		</div>
	)
}
