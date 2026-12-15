import { useEffect, useMemo, useState } from 'react'
import {
  listAccountantInventoryBranches,
  listTafiAdminBranchCashReceiptsJournalEntries,
  listTafiAdminBranchDeposits,
  listTafiAdminBranchFoodPandaTransactions,
  listTafiAdminBranchGcashTransactions,
  listTafiAdminBranchDailySummaryCRJ,
  listTafiAdminBranchSalesDiscounts,
  listTafiAdminBranchSalesTargets,
  updateAccountantBranchCashReceiptsJournalEntry,
  deleteAccountantBranchCashReceiptsJournalEntry,
  updateSalesStaffBranchFoodPandaTransaction,
  updateSalesStaffBranchGcashTransaction,
  updateSalesStaffBranchSalesDiscount
} from '../../lib/supabase'
import BranchCashReceiptsJournal from '../Branch_admin/Branch_cash_receipts_journal'
import BranchAdminDiscounts from '../Branch_admin/Branch_admin_discounts'
import BranchAdminSummaryCRJ from '../Branch_admin/Branch_admin_summary_crj'
import BranchDeposit from '../Branch_admin/Branch_Deposit'
import BranchTransactions from '../Branch_admin/Branch_transactions'
import { Receipt } from 'lucide-react'
import { FinanceBranchHero, SALES_SECTION_TITLES, SalesSnapshot } from '../../components/financeWorkspace'
import { SalesMonthlySummary } from '../../components/monthlySummary'

export default function AccountantSales({
  sessionToken,
  section,
  selectedBranchId,
  onSelectedBranchChange
}) {
  const [branches, setBranches] = useState([])
  const [isLoadingBranches, setIsLoadingBranches] = useState(true)
  const [branchError, setBranchError] = useState('')
  const selectedBranch = branches.find((branch) => branch.branch_id === selectedBranchId)

  const api = useMemo(() => ({
    listBranchCashReceiptsJournalEntries: (token) => (
      listTafiAdminBranchCashReceiptsJournalEntries(token, selectedBranchId)
    ),
    updateBranchCashReceiptsJournalEntry: (token, entryId, entry) => (
      updateAccountantBranchCashReceiptsJournalEntry(token, selectedBranchId, entryId, entry)
    ),
    deleteBranchCashReceiptsJournalEntry: (token, entryId) => (
      deleteAccountantBranchCashReceiptsJournalEntry(token, selectedBranchId, entryId)
    ),
    listBranchSalesDiscounts: (token) => (
      listTafiAdminBranchSalesDiscounts(token, selectedBranchId)
    ),
    updateBranchSalesDiscount: (token, discountId, discount) => (
      updateSalesStaffBranchSalesDiscount(token, selectedBranchId, discountId, discount)
    ),
    updateBranchGcashTransaction: (token, transactionId, transaction) => (
      updateSalesStaffBranchGcashTransaction(token, selectedBranchId, transactionId, transaction)
    ),
    updateBranchFoodPandaTransaction: (token, transactionId, transaction) => (
      updateSalesStaffBranchFoodPandaTransaction(token, selectedBranchId, transactionId, transaction)
    ),
    listBranchDailySummaryCRJ: (token) => (
      listTafiAdminBranchDailySummaryCRJ(token, selectedBranchId)
    ),
    listBranchSalesTargets: (token) => (
      listTafiAdminBranchSalesTargets(token, selectedBranchId)
    ),
    listBranchDeposits: (token) => listTafiAdminBranchDeposits(token, selectedBranchId),
    listBranchGcashTransactions: (token) => (
      listTafiAdminBranchGcashTransactions(token, selectedBranchId)
    ),
    listBranchFoodPandaTransactions: (token) => (
      listTafiAdminBranchFoodPandaTransactions(token, selectedBranchId)
    )
  }), [selectedBranchId])

  useEffect(() => {
    let isCurrent = true

    const loadBranches = async () => {
      if (!sessionToken) {
        setBranchError('Accountant session is unavailable. Please sign in again.')
        setIsLoadingBranches(false)
        return
      }

      const { data, error } = await listAccountantInventoryBranches(sessionToken)
      if (!isCurrent) return
      setIsLoadingBranches(false)
      if (error) {
        setBranchError(error.message)
        return
      }

      const branchList = (data ?? []).filter((branch) => branch.branch_name !== 'TAFI - HO')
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
  }, [onSelectedBranchChange, sessionToken])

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
        canEditEntries
        canDeleteEntries
      />
    : section === 'sales-discounts'
      ? <BranchAdminDiscounts
          key={selectedBranchId}
          branchName={selectedBranch?.branch_name}
          branchAdmin={{ session_token: sessionToken }}
          api={api}
          canManageDiscounts={false}
          canEditOnly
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
          canManageDeposits={false}
        />
      : <BranchTransactions
          key={selectedBranchId}
          branchName={selectedBranch?.branch_name}
          branchAdmin={{ session_token: sessionToken }}
          api={api}
          canManageTransactions={false}
          canEditOnly
        />

  const [title, subtitle] = SALES_SECTION_TITLES[section] ?? SALES_SECTION_TITLES['sales-crj']

  return (
    <section className="finance-skin">
      <FinanceBranchHero
        eyebrow={`${'Accountant'} · Sales`}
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