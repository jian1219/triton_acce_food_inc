import { useEffect, useMemo, useState } from 'react'
import {
  createTafiAdminBranchDeposit,
  listTafiAdminBranches,
  listTafiAdminBranchCashReceiptsJournalEntries,
  listTafiAdminBranchDailySummaryCRJ,
  listTafiAdminBranchDeposits,
  listTafiAdminBranchFoodPandaTransactions,
  listTafiAdminBranchGcashTransactions,
  listTafiAdminBranchSalesDiscounts,
  listTafiAdminBranchSalesTargets,
  setTafiAdminBranchSalesTarget,
  updateTafiAdminBranchCashReceiptsJournalEntry,
  updateTafiAdminBranchDeposit,
  updateSalesStaffBranchFoodPandaTransaction,
  updateSalesStaffBranchGcashTransaction,
  updateSalesStaffBranchSalesDiscount
} from '../../lib/supabase'
import BranchCashReceiptsJournal from '../Branch_admin/Branch_cash_receipts_journal'
import BranchAdminDiscounts from '../Branch_admin/Branch_admin_discounts'
import BranchAdminSummaryCRJ from '../Branch_admin/Branch_admin_summary_crj'
import BranchDeposit from '../Branch_admin/Branch_Deposit'
import BranchTransactions from '../Branch_admin/Branch_transactions'
import { withoutHeadOffice } from '../../lib/branches'
import { Receipt } from 'lucide-react'
import { FinanceBranchHero, SALES_SECTION_TITLES, SalesSnapshot } from '../../components/financeWorkspace'
import { SalesMonthlySummary } from '../../components/monthlySummary'
import { useViewOnly } from '../../lib/viewOnly'

const defaultSalesApi = {}

export default function TafiSales({
  sessionToken,
  section,
  selectedBranchId,
  onSelectedBranchChange,
  listBranches = listTafiAdminBranches,
  sessionRole = 'TAFI Admin',
  // Only the Branch Admin adds CRJ entries, transactions and discounts;
  // TAFI Admin corrects existing rows. The Owner view passes false (read-only).
  canEditBranchEntries = true,
  canManageTargets = true,
  canManageDeposits = true,
  salesApi = defaultSalesApi
}) {
  const viewOnly = useViewOnly()
  const [branches, setBranches] = useState([])
  const [isLoadingBranches, setIsLoadingBranches] = useState(true)
  const [branchError, setBranchError] = useState('')
  const selectedBranch = branches.find((branch) => branch.branch_id === selectedBranchId)

  const api = useMemo(() => ({
    updateBranchCashReceiptsJournalEntry: (token, entryId, entry) => (
      updateTafiAdminBranchCashReceiptsJournalEntry(token, selectedBranchId, entryId, entry)
    ),
    listBranchCashReceiptsJournalEntries: (token) => (
      (salesApi.listBranchCashReceiptsJournalEntries ?? listTafiAdminBranchCashReceiptsJournalEntries)(
        token,
        selectedBranchId
      )
    ),
    updateBranchSalesDiscount: (token, discountId, discount) => (
      updateSalesStaffBranchSalesDiscount(token, selectedBranchId, discountId, discount)
    ),
    listBranchSalesDiscounts: (token) => (
      (salesApi.listBranchSalesDiscounts ?? listTafiAdminBranchSalesDiscounts)(token, selectedBranchId)
    ),
    listBranchDailySummaryCRJ: (token) => (
      (salesApi.listBranchDailySummaryCRJ ?? listTafiAdminBranchDailySummaryCRJ)(token, selectedBranchId)
    ),
    listBranchSalesTargets: (token) => (
      (salesApi.listBranchSalesTargets ?? listTafiAdminBranchSalesTargets)(token, selectedBranchId)
    ),
    setBranchSalesTarget: (token, date, targetSales) => (
      setTafiAdminBranchSalesTarget(token, selectedBranchId, date, targetSales)
    ),
    createBranchDeposit: (token, deposit) => (
      createTafiAdminBranchDeposit(token, selectedBranchId, deposit)
    ),
    updateBranchDeposit: (token, depositId, deposit) => (
      updateTafiAdminBranchDeposit(token, selectedBranchId, depositId, deposit)
    ),
    listBranchDeposits: (token) => (
      (salesApi.listBranchDeposits ?? listTafiAdminBranchDeposits)(token, selectedBranchId)
    ),
    updateBranchGcashTransaction: (token, transactionId, transaction) => (
      updateSalesStaffBranchGcashTransaction(token, selectedBranchId, transactionId, transaction)
    ),
    listBranchGcashTransactions: (token) => (
      (salesApi.listBranchGcashTransactions ?? listTafiAdminBranchGcashTransactions)(token, selectedBranchId)
    ),
    updateBranchFoodPandaTransaction: (token, transactionId, transaction) => (
      updateSalesStaffBranchFoodPandaTransaction(token, selectedBranchId, transactionId, transaction)
    ),
    listBranchFoodPandaTransactions: (token) => (
      (salesApi.listBranchFoodPandaTransactions ?? listTafiAdminBranchFoodPandaTransactions)(
        token,
        selectedBranchId
      )
    )
  }), [salesApi, selectedBranchId])

  useEffect(() => {
    let isCurrent = true

    const loadBranches = async () => {
      if (!sessionToken) {
        setBranchError(`${sessionRole} session is unavailable. Please sign in again.`)
        setIsLoadingBranches(false)
        return
      }

      const { data, error } = await listBranches(sessionToken)
      if (!isCurrent) return
      setIsLoadingBranches(false)
      if (error) {
        setBranchError(error.message)
        return
      }

      const branchList = withoutHeadOffice(data)
      setBranches(branchList)
      onSelectedBranchChange((current) => (
        branchList.some((branch) => branch.branch_id === current)
          ? current
          : branchList[0]?.branch_id ?? ''
      ))
      setBranchError('')
    }

    void loadBranches()
    return () => {
      isCurrent = false
    }
  }, [listBranches, onSelectedBranchChange, sessionRole, sessionToken])

  const [salesRows, setSalesRows] = useState({ branchId: '', rows: [], isLoading: false, error: '' })
  // Rows from another branch are still loading for the selected one.
  const salesView = salesRows.branchId === selectedBranchId ? salesRows : { rows: [], isLoading: true, error: '' }

  useEffect(() => {
    if (!sessionToken || !selectedBranchId) return undefined
    let isCurrent = true
    api.listBranchCashReceiptsJournalEntries(sessionToken).then(({ data, error }) => {
      if (!isCurrent) return
      setSalesRows({ branchId: selectedBranchId, rows: data ?? [], isLoading: false, error: error?.message ?? '' })
    })
    return () => {
      isCurrent = false
    }
  }, [api, selectedBranchId, sessionToken])

  const page = section === 'sales-monthly'
    ? <SalesMonthlySummary
        entries={salesView.rows}
        isLoading={salesView.isLoading}
        error={salesView.error}
        branchName={selectedBranch?.branch_name ?? ''}
      />
    : section === 'sales-crj'
    ? <BranchCashReceiptsJournal
        key={selectedBranchId}
        branchName={selectedBranch?.branch_name}
        branchAdmin={{ session_token: sessionToken }}
        api={api}
        canManageEntries={false}
        canEditEntries={canEditBranchEntries && !viewOnly}
        canManageTargets={canManageTargets && !viewOnly}
      />
    : section === 'sales-discounts'
      ? <BranchAdminDiscounts
          key={selectedBranchId}
          branchName={selectedBranch?.branch_name}
          branchAdmin={{ session_token: sessionToken }}
          api={api}
          canManageDiscounts={false}
          canEditOnly={canEditBranchEntries && !viewOnly}
        />
      : section === 'sales-summary'
        ? <BranchAdminSummaryCRJ
            key={selectedBranchId}
            branchName={selectedBranch?.branch_name}
            branchAdmin={{ session_token: sessionToken }}
            api={api}
          />
    : section === 'sales-deposit'
      ? <BranchDeposit
          key={selectedBranchId}
          branchName={selectedBranch?.branch_name}
          branchAdmin={{ session_token: sessionToken }}
          api={api}
          canManageDeposits={canManageDeposits && !viewOnly}
        />
      : <BranchTransactions
          key={selectedBranchId}
          branchName={selectedBranch?.branch_name}
          branchAdmin={{ session_token: sessionToken }}
          api={api}
          canManageTransactions={false}
          canEditOnly={canEditBranchEntries && !viewOnly}
        />

  const [title, subtitle] = SALES_SECTION_TITLES[section] ?? SALES_SECTION_TITLES['sales-crj']

  return (
    <section className="finance-skin">
      <FinanceBranchHero
        eyebrow={`${sessionRole} · Sales`}
        title={title}
        description={subtitle}
        icon={Receipt}
        tone="sales"
        branches={branches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={onSelectedBranchChange}
        isLoadingBranches={isLoadingBranches}
      >
        {selectedBranch && (
          <SalesSnapshot entries={salesView.rows} isLoading={salesView.isLoading} error={salesView.error} />
        )}
      </FinanceBranchHero>

      {branchError && <p className="cash-advance-message error" role="alert">{branchError}</p>}
      {isLoadingBranches && <p className="cash-advance-message" role="status">Loading branches…</p>}
      {!isLoadingBranches && !branchError && branches.length === 0 && (
        <p className="cash-advance-message" role="status">No branches are available.</p>
      )}
      {!isLoadingBranches && selectedBranch && !branchError && page}
    </section>
  )
}
