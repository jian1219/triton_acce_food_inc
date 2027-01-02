import AccountantTafiCDJ from '../Accountant/Accountant_TAFI_cdj'
import {
  createTafiAdminTafiCDJEntry,
  listTafiAdminTafiCDJEntries
} from '../../lib/supabase'
import { useViewOnly } from '../../lib/viewOnly'

export default function TafiTafiCDJ({ sessionToken }) {
  return (
    <AccountantTafiCDJ
      sessionToken={sessionToken}
      createEntry={createTafiAdminTafiCDJEntry}
      listEntries={listTafiAdminTafiCDJEntries}
      sessionRoleLabel="TAFI Admin"
      readOnly={useViewOnly()}
    />
  )
}