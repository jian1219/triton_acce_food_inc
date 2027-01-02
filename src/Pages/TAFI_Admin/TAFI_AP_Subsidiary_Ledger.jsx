import AccountantAPSubsidiaryLedger from '../Accountant/Accountant_AP_Subsidiary_ledger'
import {
  listTafiAdminAPSubsidiaryLedger,
  saveTafiAdminAPSubsidiaryLedgerEntry,
  deleteTafiAdminAPSubsidiaryLedgerEntry,
  listTafiAdminAPSuppliers,
  createTafiAdminAPSupplier,
  updateTafiAdminAPSupplier,
  deleteTafiAdminAPSupplier
} from '../../lib/supabase'
import { useViewOnly } from '../../lib/viewOnly'

export default function TafiAPSubsidiaryLedger({ sessionToken }) {
  return (
    <AccountantAPSubsidiaryLedger
      sessionToken={sessionToken}
      listEntries={listTafiAdminAPSubsidiaryLedger}
      saveEntry={saveTafiAdminAPSubsidiaryLedgerEntry}
      deleteEntry={deleteTafiAdminAPSubsidiaryLedgerEntry}
      listSuppliers={listTafiAdminAPSuppliers}
      createSupplier={createTafiAdminAPSupplier}
      updateSupplier={updateTafiAdminAPSupplier}
      deleteSupplier={deleteTafiAdminAPSupplier}
      sessionRoleLabel="TAFI Admin"
      readOnly={useViewOnly()}
    />
  )
}