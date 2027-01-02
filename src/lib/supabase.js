import { supabase } from './client'
import { signOutWorkspace } from './session'

const roleSessionDurationMs = 12 * 60 * 60 * 1000

function addRoleSessionExpiry(profile) {
  return profile
    ? { ...profile, session_expires_at: new Date(Date.now() + roleSessionDurationMs).toISOString() }
    : null
}

export async function getSupabaseClient() {
  return supabase
}

export async function signInWithEmailPassword(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.auth.signInWithPassword({ email: email.trim(), password })
  } catch (error) {
    return {
      error: error instanceof Error ? error : new Error('Unable to connect to Supabase. Check your network and try again.')
    }
  }
}

export async function verifyTafiAdminCredentials(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    const { data, error } = await supabaseClient.rpc('tafi_admin_login', {
      p_email: email.trim(),
      p_password: password
    })

    return { profile: addRoleSessionExpiry(data?.[0] ?? null), error }
  } catch (error) {
    return {
      profile: null,
      error: error instanceof Error ? error : new Error('Unable to connect to the TAFI Admin login service.')
    }
  }
}

// Newest Branch Admin per branch, for the signatories on printed forms.
export async function listTafiAdminBranchAdminNames(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_branch_admin_names', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the branch admin names.')
    }
  }
}

export async function listTafiAdminBranches(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_branches', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branches.')
    }
  }
}

export async function listTafiAdminFaceEnrollmentEmployees(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_face_enrollment_employees', {
      p_session_token: sessionToken,
      p_branch_id: branchId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employees for face enrollment.')
    }
  }
}

export async function listTafiAdminFaceEnrollments(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_face_enrollments', {
      p_session_token: sessionToken,
      p_branch_id: branchId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load face enrollments.')
    }
  }
}

export async function listTafiAdminFacialAttendanceProgress(sessionToken, branchId, attendanceDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_facial_attendance_progress', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_attendance_date: attendanceDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load facial attendance progress.')
    }
  }
}

export async function createTafiAdminFacialEnrollmentRequest(
  sessionToken,
  branchId,
  employeeCode,
  consent
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_facial_enrollment_request', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: employeeCode,
      p_consent: consent
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to request tablet face enrollment.')
    }
  }
}

export async function deleteTafiAdminFaceTemplate(sessionToken, branchId, employeeCode) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_face_template', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: employeeCode
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to remove the face enrollment.')
    }
  }
}

async function callTafiAdminBranchSalesRpc(rpcName, sessionToken, branchId, parameters, fallbackMessage) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc(rpcName, {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      ...parameters
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error(fallbackMessage)
    }
  }
}

async function listTafiAdminBranchSalesRows(rpcName, sessionToken, branchId, fallbackMessage) {
  const rows = []
  const pageSize = 500
  let offset = 0

  while (true) {
    const { data, error } = await callTafiAdminBranchSalesRpc(
      rpcName,
      sessionToken,
      branchId,
      { p_offset: offset, p_limit: pageSize },
      fallbackMessage
    )
    if (error) return { data: null, error }

    const page = data ?? []
    rows.push(...page)
    if (page.length < pageSize) break
    offset += pageSize
  }

  return { data: rows, error: null }
}

export async function createTafiAdminBranchCashReceiptsJournalEntry(sessionToken, branchId, entry) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_create_branch_cash_receipts_journal_entry',
    sessionToken,
    branchId,
    {
      p_total_sales: entry.totalSales,
      p_consigment_sales: entry.consigmentSales,
      p_discount: entry.discount,
      p_returns: entry.returns,
      p_food_panda: entry.foodPanda,
      p_gcash: entry.gcash,
      p_creditable_withholding_tax: entry.creditableWithholdingTax,
      p_cash_float: entry.cashFloat,
      p_expense: entry.expense,
      p_cash_count: entry.cashCount
    },
    'Unable to save the Cash Receipts Journal entry.'
  )
}

export async function updateTafiAdminBranchCashReceiptsJournalEntry(sessionToken, branchId, entryId, entry) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_update_branch_cash_receipts_journal_entry',
    sessionToken,
    branchId,
    {
      p_entry_id: entryId,
      p_total_sales: entry.totalSales,
      p_consigment_sales: entry.consigmentSales,
      p_discount: entry.discount,
      p_returns: entry.returns,
      p_food_panda: entry.foodPanda,
      p_gcash: entry.gcash,
      p_creditable_withholding_tax: entry.creditableWithholdingTax,
      p_cash_float: entry.cashFloat,
      p_expense: entry.expense,
      p_cash_count: entry.cashCount
    },
    'Unable to update the Cash Receipts Journal entry.'
  )
}

export async function listTafiAdminBranchCashReceiptsJournalEntries(sessionToken, branchId) {
  return listTafiAdminBranchSalesRows(
    'tafi_admin_list_branch_cash_receipts_journal_entries',
    sessionToken,
    branchId,
    'Unable to load Cash Receipts Journal entries.'
  )
}

export async function updateAccountantBranchCashReceiptsJournalEntry(sessionToken, branchId, entryId, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_update_branch_cash_receipts_journal_entry', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_entry_id: entryId,
      p_si_no: entry.siNo,
      p_date: entry.date,
      p_total_sales: entry.totalSales,
      p_consigment_sales: entry.consigmentSales,
      p_discount: entry.discount,
      p_returns: entry.returns,
      p_food_panda: entry.foodPanda,
      p_gcash: entry.gcash,
      p_creditable_withholding_tax: entry.creditableWithholdingTax,
      p_cash_float: entry.cashFloat,
      p_expense: entry.expense,
      p_cash_count: entry.cashCount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the Cash Receipts Journal entry.')
    }
  }
}

export async function deleteAccountantBranchCashReceiptsJournalEntry(sessionToken, branchId, entryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_delete_branch_cash_receipts_journal_entry', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_entry_id: entryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the Cash Receipts Journal entry.')
    }
  }
}

export async function listTafiAdminBranchSalesTargets(sessionToken, branchId) {
  return listTafiAdminBranchSalesRows(
    'tafi_admin_list_branch_sales_targets',
    sessionToken,
    branchId,
    'Unable to load sales targets.'
  )
}

export async function setTafiAdminBranchSalesTarget(sessionToken, branchId, targetDate, targetSales) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_set_branch_sales_target',
    sessionToken,
    branchId,
    { p_date: targetDate, p_target_sales: targetSales },
    'Unable to save the daily sales target.'
  )
}

export async function createTafiAdminBranchSalesDiscount(sessionToken, branchId, discount) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_create_branch_sales_discount',
    sessionToken,
    branchId,
    {
      p_date: discount.date,
      p_type: discount.type,
      p_name: discount.name.trim() || null,
      p_sales_invoice: discount.salesInvoice.trim() || null,
      p_billing: discount.billing.trim() || null,
      p_consigment: discount.consigment.trim() || null,
      p_gross: discount.gross,
      p_customer_count_per_order: discount.customerCountPerOrder,
      p_no_person_granted_discount: discount.noPersonGrantedDiscount
    },
    'Unable to save the sales discount.'
  )
}

export async function listTafiAdminBranchSalesDiscounts(sessionToken, branchId) {
  return listTafiAdminBranchSalesRows(
    'tafi_admin_list_branch_sales_discounts',
    sessionToken,
    branchId,
    'Unable to load sales discounts.'
  )
}

export async function listTafiAdminBranchDailySummaryCRJ(sessionToken, branchId) {
  return listTafiAdminBranchSalesRows(
    'tafi_admin_list_branch_daily_summary_crj',
    sessionToken,
    branchId,
    'Unable to load the Cash Receipts Journal summary.'
  )
}

export async function createTafiAdminBranchDeposit(sessionToken, branchId, deposit) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_create_branch_deposit',
    sessionToken,
    branchId,
    {
      p_date_deposit: deposit.dateDeposit,
      p_deposit_am: deposit.depositAm,
      p_deposit_pm: deposit.depositPm
    },
    'Unable to save the deposit.'
  )
}

// TAFI Admin and Accountant correct branch transaction and discount rows (only the branch adds them).
const trimmedOrNull = (value) => String(value ?? '').trim() || null

export async function updateSalesStaffBranchGcashTransaction(sessionToken, branchId, transactionId, transaction) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_update_branch_gcash_transaction',
    sessionToken,
    branchId,
    {
      p_transaction_id: transactionId,
      p_date: transaction.date,
      p_gcash_time: trimmedOrNull(transaction.gcashTime),
      p_reference_no: trimmedOrNull(transaction.referenceNo),
      p_sales_invoice: trimmedOrNull(transaction.salesInvoice),
      p_amount: transaction.amount,
      p_reference: trimmedOrNull(transaction.reference)
    },
    'Unable to update the GCash transaction.'
  )
}

export async function updateSalesStaffBranchFoodPandaTransaction(sessionToken, branchId, transactionId, transaction) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_update_branch_food_panda_transaction',
    sessionToken,
    branchId,
    {
      p_transaction_id: transactionId,
      p_date: transaction.date,
      p_food_panda: trimmedOrNull(transaction.foodPanda),
      p_reference_no: trimmedOrNull(transaction.referenceNo),
      p_sales_invoice_order_slip_no: trimmedOrNull(transaction.salesInvoiceOrderSlipNo),
      p_invoice: trimmedOrNull(transaction.invoice),
      p_amount: transaction.amount,
      p_reference: trimmedOrNull(transaction.reference)
    },
    'Unable to update the Food Panda transaction.'
  )
}

export async function updateSalesStaffBranchSalesDiscount(sessionToken, branchId, discountId, discount) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_update_branch_sales_discount',
    sessionToken,
    branchId,
    {
      p_discount_id: discountId,
      p_date: discount.date,
      p_type: discount.type,
      p_name: trimmedOrNull(discount.name),
      p_sales_invoice: trimmedOrNull(discount.salesInvoice),
      p_billing: trimmedOrNull(discount.billing),
      p_consigment: trimmedOrNull(discount.consigment),
      p_gross: discount.gross,
      p_customer_count_per_order: discount.customerCountPerOrder,
      p_no_person_granted_discount: discount.noPersonGrantedDiscount
    },
    'Unable to update the sales discount.'
  )
}

export async function updateTafiAdminBranchDeposit(sessionToken, branchId, depositId, deposit) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_update_branch_deposit',
    sessionToken,
    branchId,
    {
      p_deposit_id: depositId,
      p_date_deposit: deposit.dateDeposit,
      p_deposit_am: deposit.depositAm,
      p_deposit_pm: deposit.depositPm
    },
    'Unable to update the deposit.'
  )
}

export async function listTafiAdminBranchDeposits(sessionToken, branchId) {
  return listTafiAdminBranchSalesRows(
    'tafi_admin_list_branch_deposits',
    sessionToken,
    branchId,
    'Unable to load deposits.'
  )
}

export async function createTafiAdminBranchGcashTransaction(sessionToken, branchId, transaction) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_create_branch_gcash_transaction',
    sessionToken,
    branchId,
    {
      p_date: transaction.date,
      p_gcash_time: transaction.gcashTime.trim() || null,
      p_reference_no: transaction.referenceNo.trim() || null,
      p_sales_invoice: transaction.salesInvoice.trim() || null,
      p_amount: transaction.amount,
      p_reference: transaction.reference.trim() || null
    },
    'Unable to save the GCash transaction.'
  )
}

export async function listTafiAdminBranchGcashTransactions(sessionToken, branchId) {
  return listTafiAdminBranchSalesRows(
    'tafi_admin_list_branch_gcash_transactions',
    sessionToken,
    branchId,
    'Unable to load GCash transactions.'
  )
}

export async function createTafiAdminBranchFoodPandaTransaction(sessionToken, branchId, transaction) {
  return callTafiAdminBranchSalesRpc(
    'tafi_admin_create_branch_food_panda_transaction',
    sessionToken,
    branchId,
    {
      p_date: transaction.date,
      p_food_panda: transaction.foodPanda.trim() || null,
      p_reference_no: transaction.referenceNo.trim() || null,
      p_sales_invoice_order_slip_no: transaction.salesInvoiceOrderSlipNo.trim() || null,
      p_invoice: transaction.invoice.trim() || null,
      p_amount: transaction.amount,
      p_reference: transaction.reference.trim() || null
    },
    'Unable to save the Food Panda transaction.'
  )
}

export async function listTafiAdminBranchFoodPandaTransactions(sessionToken, branchId) {
  return listTafiAdminBranchSalesRows(
    'tafi_admin_list_branch_food_panda_transactions',
    sessionToken,
    branchId,
    'Unable to load Food Panda transactions.'
  )
}

export async function listTafiAdminBranchCDJEntries(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    const entries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('tafi_admin_list_branch_cdj_entries', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      entries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: entries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the branch Cash Disbursement Journal.')
    }
  }
}

export async function listTafiAdminBranchDailySummaryCDJ(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    const summaries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('tafi_admin_list_branch_daily_summary_cdj', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      summaries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: summaries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the branch daily Cash Disbursement Journal summary.')
    }
  }
}

export async function createTafiAdminTafiCDJEntry(sessionToken, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_tafi_cdj_entry', {
      p_session_token: sessionToken,
      p_ref_no: entry.refNo,
      p_disbursement_voucher_no: entry.disbursementVoucherNo,
      p_description: entry.description,
      p_account_titles: entry.accountTitle,
      p_payee_supplier: entry.payeeSupplier,
      p_tin: entry.tin,
      p_cash: entry.cash,
      p_bank_transfer: entry.bankTransfer,
      p_gcash: entry.gcash,
      p_cwt: entry.cwt
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the TAFI Cash Disbursement Journal entry.')
    }
  }
}

export async function listTafiAdminTafiCDJEntries(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const entries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('tafi_admin_list_tafi_cdj_entries', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      entries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: entries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the TAFI Cash Disbursement Journal.')
    }
  }
}

export async function listTafiAdminBranchInventoryUsageHistory(sessionToken, branchId, usageDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_branch_inventory_usage_history', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_usage_date: usageDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branch inventory usage history.')
    }
  }
}

export async function listTafiAdminBranchInventoryMonthlyUsage(sessionToken, branchId, monthStart) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_branch_inventory_monthly_usage', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_month_start: monthStart
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branch monthly inventory usage.')
    }
  }
}

export async function listTafiAdminBranchDailyInventoryAccess(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_branch_daily_inventory_access', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee daily inventory access.')
    }
  }
}

export async function listTafiAdminEmployeeOperationsAccess(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employee_operations_access', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee operations access.')
    }
  }
}

export async function setTafiAdminBranchDailyInventoryAccess(
  sessionToken,
  employeeAccountId,
  canUseDailyInventoryLog
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_set_branch_daily_inventory_access', {
      p_session_token: sessionToken,
      p_employee_account_id: employeeAccountId,
      p_can_use_daily_inventory_log: canUseDailyInventoryLog
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update employee daily inventory access.')
    }
  }
}

export async function setTafiAdminBranchCrjReceiptUploadAccess(
  sessionToken,
  employeeAccountId,
  canUploadCrjReceipts
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_set_branch_crj_receipt_upload_access', {
      p_session_token: sessionToken,
      p_employee_account_id: employeeAccountId,
      p_can_upload_crj_receipts: canUploadCrjReceipts
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update employee CRJ upload access.')
    }
  }
}

export async function listTafiAdminInventoryInformation(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_inventory_information_with_visibility', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load inventory information.')
    }
  }
}

export async function setTafiAdminInventoryBranchVisibility(sessionToken, inventoryId, isVisible) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_set_inventory_branch_visibility', {
      p_session_token: sessionToken,
      p_inventory_id: inventoryId,
      p_is_visible_to_branches: isVisible
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update branch visibility.')
    }
  }
}

export async function setTafiAdminInventoryRequestable(sessionToken, inventoryIds, isRequestable) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_set_inventory_requestable', {
      p_session_token: sessionToken,
      p_inventory_ids: inventoryIds,
      p_is_requestable: isRequestable
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update which items branches can request.')
    }
  }
}

export async function createTafiAdminInventoryInformation(sessionToken, item) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_inventory_information', {
      p_session_token: sessionToken,
      p_stock_no: item.stockNo,
      p_category: item.category,
      p_item_description: item.itemDescription,
      p_unit_of_measure: item.unitOfMeasure,
      p_supplier: item.supplier
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the inventory item.')
    }
  }
}

export async function updateTafiAdminInventoryInformation(sessionToken, inventoryId, item) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_inventory_information', {
      p_session_token: sessionToken,
      p_inventory_id: inventoryId,
      p_stock_no: item.stockNo,
      p_category: item.category,
      p_item_description: item.itemDescription,
      p_unit_of_measure: item.unitOfMeasure,
      p_supplier: item.supplier
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the inventory item.')
    }
  }
}

export async function deleteTafiAdminInventoryInformation(sessionToken, inventoryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_inventory_information', {
      p_session_token: sessionToken,
      p_inventory_id: inventoryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the inventory item.')
    }
  }
}

export async function listTafiAdminStockInventory(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_stock_inventory', {
    	p_session_token: sessionToken
    })
  } catch (error) {
    return {
    	data: null,
    	error: error instanceof Error ? error : new Error('Unable to load stock inventory.')
    }
  }
}

export async function listTafiAdminManualStockInventoryHistory(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_manual_stock_inventory_history', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load manual stock addition history.')
    }
  }
}

export async function listTafiAdminBranchInventory(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_branch_inventory_with_reorder_level', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branch inventory stock.')
    }
  }
}

export async function updateTafiAdminBranchInventoryReorderLevel(
  sessionToken,
  branchInventoryId,
  reorderLevel
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_branch_inventory_re_order_level', {
      p_session_token: sessionToken,
      p_branch_inventory_id: branchInventoryId,
      p_re_order_level: reorderLevel
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the branch re-order level.')
    }
  }
}

export async function setTafiAdminBranchInventoryAvailable(sessionToken, branchInventoryId, available) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_set_branch_inventory_available', {
      p_session_token: sessionToken,
      p_branch_inventory_id: branchInventoryId,
      p_available: available
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update branch inventory availability.')
    }
  }
}

export async function createTafiAdminStockInventory(sessionToken, inventoryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_stock_inventory', {
      p_session_token: sessionToken,
      p_inventory_id: inventoryId
    })
  } catch (error) {
    return {
    	data: null,
    	error: error instanceof Error ? error : new Error('Unable to add the stock item.')
    }
  }
}

export async function updateTafiAdminStockReorderLevel(sessionToken, stockInventoryId, reorderLevel) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_stock_inventory_re_order_level', {
      p_session_token: sessionToken,
      p_stock_inventory_id: stockInventoryId,
      p_re_order_level: reorderLevel
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the TAFI stock re-order level.')
    }
  }
}

export async function listTafiAdminStockInScans(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_stock_in_scans', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load barcode inventory.')
    }
  }
}

export async function deleteTafiAdminStockInScan(sessionToken, barcode) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_stock_in_scan', {
      p_session_token: sessionToken,
      p_barcode: barcode
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the zero-count barcode.')
    }
  }
}

export async function updateTafiAdminStockBarcodeTotalPrice(sessionToken, barcode, totalPrice) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_stock_in_scan_total_price', {
      p_session_token: sessionToken,
      p_barcode: barcode,
      p_total_price: totalPrice
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the barcode total price.')
    }
  }
}

export async function updateTafiAdminStockBarcodePricesByStockNo(sessionToken, stockNo, unitPrice) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_stock_in_scan_prices_by_stock_no', {
      p_session_token: sessionToken,
      p_stock_no: stockNo,
      p_unit_price: unitPrice
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update barcode prices for this stock number.')
    }
  }
}

export async function listTafiAdminStockInRecords(sessionToken, month = null, day = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_stock_in_records', {
      p_session_token: sessionToken,
      p_month: month ? `${month}-01` : null,
      p_date: day || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load stock-in records.')
    }
  }
}

export async function listTafiAdminSummaryStockRecords(sessionToken, month = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_summary_stock_records', {
      p_session_token: sessionToken,
      p_month: month ? `${month}-01` : null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the stock record summary.')
    }
  }
}

function getLocalDateString() {
  const date = new Date()
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export async function recordTafiAdminStockOutScan(
  sessionToken,
  barcode,
  quantity = 1,
  stockOutDate = getLocalDateString()
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_record_stock_out_scan', {
      p_session_token: sessionToken,
      p_barcode: barcode,
      p_quantity: quantity,
      p_date: stockOutDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to deduct the barcode item.')
    }
  }
}

export async function listTafiAdminStockOutRecords(sessionToken, month = null, day = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_stock_out_records', {
      p_session_token: sessionToken,
      p_month: month ? `${month}-01` : null,
      p_date: day || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load stock-out records.')
    }
  }
}

export async function listTafiAdminStockRequests(sessionToken) {
  try {
  	const supabaseClient = await getSupabaseClient()
  	return await supabaseClient.rpc('tafi_admin_list_stock_requests', {
  		p_session_token: sessionToken
  	})
  } catch (error) {
  	return {
  		data: null,
  		error: error instanceof Error ? error : new Error('Unable to load stock requests.')
  	}
  }
}

export async function listTafiAdminPendingStockRequestBranches(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_pending_stock_request_branches', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load pending stock requests.')
    }
  }
}

export async function startTafiAdminStockRequestPreparation(sessionToken, requestIds) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_start_stock_request_preparation', {
      p_session_token: sessionToken,
      p_request_ids: requestIds
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to start stock request preparation.')
    }
  }
}

export async function updateTafiAdminStockRequestPreparationQuantity(
  sessionToken,
  preparationId,
  stockInventoryId,
  requestedQuantity
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_stock_request_preparation_quantity', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId,
      p_stock_inventory_id: stockInventoryId,
      p_requested_quantity: requestedQuantity
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the requested stock quantity.')
    }
  }
}

export async function addTafiAdminStockRequestPreparationItem(
  sessionToken,
  preparationId,
  stockInventoryId,
  requestedQuantity
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_add_stock_request_preparation_item', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId,
      p_stock_inventory_id: stockInventoryId,
      p_quantity_requested: requestedQuantity
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to add the stock request item.')
    }
  }
}

export async function removeTafiAdminStockRequestPreparationItem(
  sessionToken,
  preparationId,
  stockInventoryId
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_remove_stock_request_preparation_item', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId,
      p_stock_inventory_id: stockInventoryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to remove the requested stock item.')
    }
  }
}

export async function lookupTafiAdminStockRequestBarcode(sessionToken, preparationId, barcode) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_lookup_stock_request_barcode', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId,
      p_barcode: barcode
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to look up this barcode.')
    }
  }
}

export async function saveTafiAdminStockRequestPreparationItem(
  sessionToken,
  preparationId,
  barcode,
  quantity,
  unitPrice
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_stock_request_preparation_item', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId,
      p_barcode: barcode,
      p_quantity: quantity,
      p_unit_price: unitPrice
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the prepared item.')
    }
  }
}

export async function deleteTafiAdminStockRequestPreparationItem(
  sessionToken,
  preparationId,
  itemId
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_stock_request_preparation_item', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId,
      p_item_id: itemId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to remove the prepared item.')
    }
  }
}

export async function clearTafiAdminStockRequestPreparationItems(sessionToken, preparationId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_clear_stock_request_preparation_items', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to reset the stock request preparation.')
    }
  }
}

export async function listTafiAdminStockRequestPreparationItems(sessionToken, preparationId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_stock_request_preparation_items', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load prepared items.')
    }
  }
}

export async function getTafiAdminNextHoitfNumber(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_next_hoitf_number', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the next HOITF No.')
    }
  }
}

export async function setTafiAdminNextHoitfNumber(sessionToken, year, sequence) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_set_next_hoitf_number', {
      p_session_token: sessionToken,
      p_hoitf_year: year,
      p_hoitf_sequence: sequence
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to set the next HOITF No.')
    }
  }
}

export async function getOrAssignTafiAdminHoitfNumber(sessionToken, preparationId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_or_assign_hoitf_number', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load or assign the HOITF No.')
    }
  }
}

export async function listTafiAdminHoitfNumbers(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_hoitf_numbers', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load HOITF No. history.')
    }
  }
}

export async function completeTafiAdminStockRequestPreparation(sessionToken, preparationId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_complete_stock_request_preparation', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to mark the prepared stock delivered.')
    }
  }
}

export async function autoPrepareTafiAdminStockRequest(
  sessionToken,
  preparationId,
  excludedStockInventoryIds = []
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_auto_prepare_stock_request', {
      p_session_token: sessionToken,
      p_preparation_id: preparationId,
      p_excluded_stock_inventory_ids: excludedStockInventoryIds
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to auto-prepare the stock request.')
    }
  }
}

export async function deliverTafiAdminStockRequest(sessionToken, requestId, quantityDelivered) {
  try {
  	const supabaseClient = await getSupabaseClient()
  	return await supabaseClient.rpc('tafi_admin_deliver_stock_request', {
  		p_session_token: sessionToken,
  		p_request_id: requestId,
  		p_quantity_delivered: quantityDelivered
  	})
  } catch (error) {
  	return {
  		data: null,
  		error: error instanceof Error ? error : new Error('Unable to mark the stock request as delivered.')
  	}
  }
}

export async function deliverTafiAdminStockRequests(sessionToken, requestIds) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_deliver_stock_requests', {
      p_session_token: sessionToken,
      p_request_ids: requestIds
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to mark the stock requests as delivered.')
    }
  }
}

export async function listTafiAdminEmployeeContributions(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employee_contributions', {
      p_session_token: sessionToken,
      p_branch_id: branchId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee contributions.')
    }
  }
}

export async function saveTafiAdminEmployeeContribution(sessionToken, branchId, contribution) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_employee_contribution', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: contribution.employeeCode,
      p_sss: contribution.sss,
      p_philhealth: contribution.philhealth,
      p_pagibig: contribution.pagibig
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save employee contributions.')
    }
  }
}

export async function getTafiAdminContributionPeriodSettings(sessionToken, monthStart) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_contribution_period_settings', {
      p_session_token: sessionToken,
      p_month_start: monthStart
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load contribution period settings.')
    }
  }
}

export async function saveTafiAdminContributionPeriodSettings(
  sessionToken,
  monthStart,
  enabledPeriodStarts
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_contribution_period_settings', {
      p_session_token: sessionToken,
      p_month_start: monthStart,
      p_enabled_period_starts: enabledPeriodStarts
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save contribution period settings.')
    }
  }
}

export async function getTafiAdminWeeklyPayrollData(sessionToken, branchId, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_weekly_payroll_data', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: periodStart,
      p_period_end: periodEnd
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load weekly payroll data.')
    }
  }
}

export async function getGuestWeeklyPayrollData(sessionToken, branchId, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_get_weekly_payroll_data', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: periodStart,
      p_period_end: periodEnd
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load weekly payroll data.')
    }
  }
}

export async function listTafiAdminEmployees(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employees', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employees.')
    }
  }
}

export async function listTafiAdminEmployeeRankings(sessionToken, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employee_rankings', {
      p_session_token: sessionToken,
      p_start_date: startDate,
      p_end_date: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee rankings.')
    }
  }
}

export async function listTafiAdminAttendance(sessionToken, branchId, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_attendance', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_start_date: startDate,
      p_end_date: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load attendance records.')
    }
  }
}

export async function listTafiAdminMissingDailyInputs(sessionToken, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_missing_daily_inputs', {
      p_session_token: sessionToken,
      p_start_date: startDate,
      p_end_date: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load missing branch daily entries.')
    }
  }
}

export async function listTafiAdminAttendanceSubmissionHistory(sessionToken, offset = 0, limit = 100) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_attendance_submission_history', {
      p_session_token: sessionToken,
      p_offset: offset,
      p_limit: limit
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load attendance submission history.')
    }
  }
}

export async function listTafiAdminAttendancePeriodControls(sessionToken, branchId, periodStarts) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_attendance_period_controls', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_starts: periodStarts
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load attendance period controls.')
    }
  }
}

export async function setTafiAdminAttendancePeriodLock(
  sessionToken,
  branchId,
  periodStart,
  periodEnd,
  isLocked
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_set_attendance_period_lock', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: periodStart,
      p_period_end: periodEnd,
      p_is_locked: isLocked
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the attendance period lock.')
    }
  }
}

export async function getTafiAdminAttendancePeriodAccessMode(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_attendance_period_access_mode', {
      p_session_token: sessionToken,
      p_branch_id: branchId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the attendance access mode.')
    }
  }
}

export async function setTafiAdminAttendancePeriodAccessMode(sessionToken, branchId, accessMode) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_set_attendance_period_access_mode', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_access_mode: accessMode
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the attendance access mode.')
    }
  }
}

export async function getTafiAdminManualAttendanceEnabled(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_manual_attendance_enabled', {
      p_session_token: sessionToken,
      p_branch_id: branchId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the manual attendance setting.')
    }
  }
}

export async function setTafiAdminManualAttendanceEnabled(sessionToken, branchId, enabled) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_set_manual_attendance_enabled', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_enabled: enabled
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the manual attendance setting.')
    }
  }
}

export async function listTafiAdminOvertimeHours(sessionToken, branchId, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_overtime_hours', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: startDate,
      p_period_end: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load overtime hours.')
    }
  }
}

export async function listTafiAdminPayrollAdditions(sessionToken, branchId, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    const additions = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('tafi_admin_list_other_additions', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_period_start: startDate,
        p_period_end: endDate,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      additions.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }
    return { data: additions, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load payroll additions.')
    }
  }
}

export async function saveTafiAdminPayrollAddition(sessionToken, branchId, addition) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_other_addition', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: addition.employeeCode,
      p_period_start: addition.periodStart,
      p_period_end: addition.periodEnd,
      p_addition_type: addition.additionType,
      p_amount: addition.amount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save payroll addition.')
    }
  }
}

export async function listTafiAdminOvertimeHistory(sessionToken, branchId, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_other_overtime_hours', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: startDate,
      p_period_end: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load overtime hours.')
    }
  }
}

export async function saveTafiAdminOvertimeHours(sessionToken, branchId, overtime) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_other_overtime_hours', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: overtime.employeeCode,
      p_period_start: overtime.periodStart,
      p_period_end: overtime.periodEnd,
      p_daily_hours: overtime.dailyHours
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save overtime hours.')
    }
  }
}

export async function listTafiAdminHolidayPay(sessionToken, branchId, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_other_holiday_pay', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: startDate,
      p_period_end: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load holiday pay entries.')
    }
  }
}

export async function listTafiAdminHolidayPayRules(sessionToken, branchId, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_other_holiday_pay_rules', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: startDate,
      p_period_end: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load holiday pay rules.')
    }
  }
}

export async function saveTafiAdminHolidayPay(sessionToken, branchId, holidayPay) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_other_holiday_pay', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: holidayPay.periodStart,
      p_period_end: holidayPay.periodEnd,
      p_holiday_date: holidayPay.holidayDate,
      p_addition_type: holidayPay.additionType,
      p_percentage: holidayPay.percentage,
      p_eligible_classifications: holidayPay.eligibleClassifications
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save holiday pay.')
    }
  }
}

export async function deleteTafiAdminSpecialNonworkingHolidayPay(sessionToken, holidayPayId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_special_nonworking_holiday_pay', {
      p_session_token: sessionToken,
      p_holiday_pay_id: holidayPayId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete special non-working holiday pay.')
    }
  }
}

export async function deleteTafiAdminHolidayPay(sessionToken, holidayPayId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_holiday_pay', {
      p_session_token: sessionToken,
      p_holiday_pay_id: holidayPayId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete holiday pay.')
    }
  }
}

export async function listTafiAdminUndertimeDeductions(sessionToken, branchId, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_undertime_deductions', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: startDate,
      p_period_end: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load undertime deductions.')
    }
  }
}

export async function createTafiAdminHdmfLoan(sessionToken, branchId, loan) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_hdmf_loan', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: loan.employeeCode,
      p_loan_amount: loan.loanAmount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the HDMF loan.')
    }
  }
}

export async function listTafiAdminHdmfLoans(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_hdmf_loans', {
      p_session_token: sessionToken,
      p_branch_id: branchId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load HDMF loans.')
    }
  }
}

export async function createTafiAdminHdmfPayment(sessionToken, branchId, payment) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_hdmf_payment', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_loan_id: payment.loanId,
      p_period_start: payment.periodStart,
      p_period_end: payment.periodEnd,
      p_amount: payment.amount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the HDMF repayment.')
    }
  }
}

export async function listTafiAdminHdmfPayments(sessionToken, branchId, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_hdmf_payments', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: periodStart,
      p_period_end: periodEnd
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load HDMF repayment records.')
    }
  }
}

export async function listTafiAdminUndertimeRecords(sessionToken, branchId, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    const deductions = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('tafi_admin_list_undertime_records', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      deductions.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: deductions, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load undertime deductions.')
    }
  }
}

export async function saveTafiAdminUndertimeMinutes(sessionToken, branchId, undertime) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_undertime_minutes', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: undertime.employeeCode,
      p_undertime_date: undertime.undertimeDate,
      p_minutes: undertime.minutes
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save undertime minutes.')
    }
  }
}

export async function listTafiAdminOtherDeductions(sessionToken, branchId, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    const deductions = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('tafi_admin_list_other_deductions', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      deductions.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: deductions, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load other deductions.')
    }
  }
}

export async function createTafiAdminOtherDeduction(sessionToken, branchId, deduction) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_other_deduction', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: deduction.employeeCode,
      p_period_start: deduction.periodStart,
      p_period_end: deduction.periodEnd,
      p_description: deduction.description,
      p_amount: deduction.amount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the other deduction.')
    }
  }
}

export async function listTafiAdminEmployeeLeaveCredits(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employee_leave_credits', {
      p_session_token: sessionToken,
      p_branch_id: branchId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee leave credits.')
    }
  }
}

export async function listTafiAdminEmployeeLeaveCreditSummary(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employee_leave_credit_summary', {
      p_session_token: sessionToken,
      p_branch_id: branchId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee leave-credit details.')
    }
  }
}

export async function addTafiAdminEmployeeLeaveCredits(sessionToken, branchId, credit) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_add_employee_leave_credits', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: credit.employeeCode,
      p_credit_days: credit.creditDays,
      p_reason: credit.reason
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to add employee leave credits.')
    }
  }
}

export async function listTafiAdminEmployeeLeaveRequests(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employee_leave_requests', {
      p_session_token: sessionToken,
      p_branch_id: branchId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee leave requests.')
    }
  }
}

export async function updateTafiAdminEmployeeLeaveRequestStatus(sessionToken, branchId, requestId, status) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_employee_leave_request_status', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_request_id: requestId,
      p_status: status
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the employee leave request.')
    }
  }
}

export async function updateTafiAdminEmployeeLeaveRequestType(sessionToken, branchId, requestId, leaveType) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_employee_leave_request_type', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_request_id: requestId,
      p_leave_type: leaveType
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the employee leave type.')
    }
  }
}

export async function fileTafiAdminEmployeeLeaveRequest(sessionToken, branchId, request) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_file_employee_leave_request', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: request.employeeCode,
      p_start_date: request.startDate,
      p_end_date: request.endDate,
      p_leave_type: request.leaveType,
      p_reason: request.reason,
      p_attachments: request.attachments.map((attachment) => ({
        file_name: attachment.fileName,
        content_type: attachment.contentType,
        file_base64: attachment.fileBase64
      }))
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to file the employee leave request.')
    }
  }
}

export async function getTafiAdminEmployeeLeaveRequestAttachment(sessionToken, attachmentId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_employee_leave_request_attachment', {
      p_session_token: sessionToken,
      p_attachment_id: attachmentId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the leave attachment.')
    }
  }
}

export async function saveTafiAdminAttendance(sessionToken, branchId, attendanceDate, records) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_attendance', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_attendance_date: attendanceDate,
      p_records: records
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save attendance.')
    }
  }
}

export async function createTafiAdminEmployee(sessionToken, employee) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_employee', {
      p_session_token: sessionToken,
      p_branch_id: employee.branchId,
      p_employee_code: employee.employeeCode,
      p_name: employee.name,
      p_position: employee.position
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to add the employee.')
    }
  }
}

export async function updateTafiAdminEmployeeProfile(sessionToken, employeeId, profile) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_employee_profile', {
      p_session_token: sessionToken,
      p_employee_id: employeeId,
      p_address: profile.address,
      p_gender: profile.gender || null,
      p_civil_status: profile.civilStatus || null,
      p_birthday: profile.birthday || null,
      p_email: profile.email || null,
      p_phone: profile.phone || null,
      p_emergency_contact_name: profile.emergencyContactName || null,
      p_emergency_contact_number: profile.emergencyContactNumber || null,
      p_emergency_contact_relationship: profile.emergencyContactRelationship || null,
      p_hire_date: profile.hireDate || null,
      p_probationary_start_date: profile.probationaryDate || null,
      p_regular_start_date: profile.regularDate || null,
      p_tin_number: profile.tinNumber,
      p_sss_number: profile.sssNumber,
      p_pagibig_number: profile.pagibigNumber,
      p_philhealth_number: profile.philhealthNumber,
      p_employment_classification: profile.employmentClassification,
      p_place_of_birth: profile.placeOfBirth?.trim() || null,
      p_employment_status: profile.employmentStatus,
      p_employment_status_date: profile.employmentStatusDate || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the employee profile.')
    }
  }
}

export async function saveTafiAdminEmployeePhoto(sessionToken, employeeId, contentType, photoBase64, thumbBase64 = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_employee_photo', {
      p_session_token: sessionToken,
      p_employee_id: employeeId,
      p_content_type: contentType,
      p_photo_base64: photoBase64,
      p_thumb_base64: thumbBase64
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the employee photo.')
    }
  }
}

// Small employee faces for the employee list (migration 20261218410000).
export async function listTafiAdminEmployeePhotoThumbs(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employee_photo_thumbs', { p_session_token: sessionToken })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the employee photos.')
    }
  }
}

export async function getTafiAdminEmployeePhoto(sessionToken, employeeId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_employee_photo', {
      p_session_token: sessionToken,
      p_employee_id: employeeId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the employee photo.')
    }
  }
}

export async function listTafiAdminEmployeeDocuments(sessionToken, employeeId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employee_documents', {
      p_session_token: sessionToken,
      p_employee_id: employeeId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee documents.')
    }
  }
}

export async function uploadTafiAdminEmployeeDocument(
  sessionToken,
  employeeId,
  documentType,
  fileName,
  contentType,
  fileBase64
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_upload_employee_document', {
      p_session_token: sessionToken,
      p_employee_id: employeeId,
      p_document_type: documentType,
      p_file_name: fileName,
      p_content_type: contentType,
      p_file_base64: fileBase64
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to upload the employee document.')
    }
  }
}

export async function getTafiAdminEmployeeDocument(sessionToken, documentId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_employee_document', {
      p_session_token: sessionToken,
      p_document_id: documentId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to download the employee document.')
    }
  }
}

export async function deleteTafiAdminEmployeeDocument(sessionToken, documentId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_employee_document', {
      p_session_token: sessionToken,
      p_document_id: documentId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the employee document.')
    }
  }
}

export async function listTafiAdminAnnouncements(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_announcements', {
      p_session_token: sessionToken,
      p_limit: 100
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load announcements.')
    }
  }
}

export async function createTafiAdminAnnouncement(sessionToken, announcement) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_announcement', {
      p_session_token: sessionToken,
      p_body: announcement.body,
      p_attachment_name: announcement.attachmentName,
      p_attachment_content_type: announcement.attachmentContentType,
      p_attachment_base64: announcement.attachmentBase64,
      p_publish_at: announcement.publishAt
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to publish the announcement.')
    }
  }
}

export async function getTafiAdminAnnouncementAttachment(sessionToken, announcementId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_announcement_attachment', {
      p_session_token: sessionToken,
      p_announcement_id: announcementId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the announcement attachment.')
    }
  }
}

export async function deleteTafiAdminAnnouncement(sessionToken, announcementId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_announcement', {
      p_session_token: sessionToken,
      p_announcement_id: announcementId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the announcement.')
    }
  }
}

export async function listTafiAdminMemos(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_memos', {
      p_session_token: sessionToken,
      p_limit: 200
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load memos.')
    }
  }
}

export async function createTafiAdminMemo(sessionToken, memo) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_memo', {
      p_session_token: sessionToken,
      p_subject: memo.subject,
      p_body: memo.body,
      p_attachment_name: memo.attachmentName,
      p_attachment_content_type: memo.attachmentContentType,
      p_attachment_base64: memo.attachmentBase64
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to post the memo.')
    }
  }
}

export async function getTafiAdminMemoAttachment(sessionToken, memoId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_memo_attachment', {
      p_session_token: sessionToken,
      p_memo_id: memoId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the memo file.')
    }
  }
}

export async function deleteTafiAdminMemo(sessionToken, memoId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_memo', {
      p_session_token: sessionToken,
      p_memo_id: memoId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the memo.')
    }
  }
}

export async function listTafiAdminEmployeeFeedPosts(sessionToken, offset = 0, limit = 50) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employee_feed_posts', {
      p_session_token: sessionToken,
      p_offset: offset,
      p_limit: limit
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee posts.')
    }
  }
}

export async function getTafiAdminEmployeeFeedPostImage(sessionToken, postId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_get_employee_feed_post_image', {
      p_session_token: sessionToken,
      p_post_id: postId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the post image.')
    }
  }
}

export async function deleteTafiAdminEmployeeFeedPost(sessionToken, postId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_employee_feed_post', {
      p_session_token: sessionToken,
      p_post_id: postId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the employee post.')
    }
  }
}

export async function listTafiAdminBoardDirectors(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_board_directors', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load board directors.')
    }
  }
}

export async function createTafiAdminBoardDirector(sessionToken, director) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_board_director', {
      p_session_token: sessionToken,
      p_name: director.name,
      p_position: director.position,
      p_description: director.description,
      p_profile_image_png_base64: director.profileImageBase64,
      p_display_order: director.displayOrder
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to create the board director.')
    }
  }
}

export async function updateTafiAdminBoardDirector(sessionToken, directorId, director) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_board_director', {
      p_session_token: sessionToken,
      p_director_id: directorId,
      p_name: director.name,
      p_position: director.position,
      p_description: director.description,
      p_profile_image_png_base64: director.profileImageBase64,
      p_display_order: director.displayOrder
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the board director.')
    }
  }
}

export async function deleteTafiAdminBoardDirector(sessionToken, directorId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_board_director', {
      p_session_token: sessionToken,
      p_director_id: directorId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the board director.')
    }
  }
}

export async function listTafiConnectEmployeeAccounts(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_connect_employee_accounts', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee accounts.')
    }
  }
}

export async function listTafiAdminEmployeeCashAdvanceRequests(sessionToken, employeeAccountId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_employee_cash_advance_requests', {
      p_session_token: sessionToken,
      p_employee_account_id: employeeAccountId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee cash advance requests.')
    }
  }
}

export async function updateTafiAdminEmployeeCashAdvanceRequest(
  sessionToken,
  employeeAccountId,
  requestId,
  request
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_employee_cash_advance_request', {
      p_session_token: sessionToken,
      p_employee_account_id: employeeAccountId,
      p_request_id: requestId,
      p_payee: request.payee,
      p_advance_date: request.advanceDate,
      p_release_date: request.releaseDate || null,
      p_ca_no: request.caNo,
      p_department: request.department,
      p_amount: request.amount,
      p_purpose: request.purpose
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the cash advance request.')
    }
  }
}

export async function resolveTafiAdminEmployeeCashAdvanceRequest(
  sessionToken,
  employeeAccountId,
  requestId,
  action
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_resolve_employee_cash_advance_request', {
      p_session_token: sessionToken,
      p_employee_account_id: employeeAccountId,
      p_request_id: requestId,
      p_action: action
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to resolve the cash advance request.')
    }
  }
}

export async function listGuestEmployeeDocuments(sessionToken, employeeId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_list_employee_documents', {
      p_session_token: sessionToken,
      p_employee_id: employeeId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee records.')
    }
  }
}

export async function getGuestEmployeeDocument(sessionToken, documentId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_get_employee_document', {
      p_session_token: sessionToken,
      p_document_id: documentId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the employee record.')
    }
  }
}

export async function listGuestEmployeeBranches(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_list_employee_branches', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branches.')
    }
  }
}

export async function listGuestBranchSelectorOptions(sessionToken) {
  const result = await listGuestEmployeeBranches(sessionToken)
  if (result.error || !Array.isArray(result.data)) return result

  return {
    ...result,
    data: result.data.filter(
      (branch) => branch.branch_name?.trim().toLowerCase() !== 'tafi - ho'
    )
  }
}

async function callGuestBranchSalesRpc(rpcName, sessionToken, branchId, parameters, fallbackMessage) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc(rpcName, {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      ...parameters
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error(fallbackMessage)
    }
  }
}

async function listGuestBranchSalesRows(rpcName, sessionToken, branchId, fallbackMessage) {
  const rows = []
  const pageSize = 500
  let offset = 0

  while (true) {
    const { data, error } = await callGuestBranchSalesRpc(
      rpcName,
      sessionToken,
      branchId,
      { p_offset: offset, p_limit: pageSize },
      fallbackMessage
    )
    if (error) return { data: null, error }

    const page = data ?? []
    rows.push(...page)
    if (page.length < pageSize) break
    offset += pageSize
  }

  return { data: rows, error: null }
}

export async function listGuestBranchCashReceiptsJournalEntries(sessionToken, branchId) {
  return listGuestBranchSalesRows(
    'guest_list_branch_cash_receipts_journal_entries',
    sessionToken,
    branchId,
    'Unable to load Cash Receipts Journal entries.'
  )
}

export async function listGuestBranchSalesTargets(sessionToken, branchId) {
  return listGuestBranchSalesRows(
    'guest_list_branch_sales_targets',
    sessionToken,
    branchId,
    'Unable to load sales targets.'
  )
}

export async function listGuestBranchSalesDiscounts(sessionToken, branchId) {
  return listGuestBranchSalesRows(
    'guest_list_branch_sales_discounts',
    sessionToken,
    branchId,
    'Unable to load sales discounts.'
  )
}

export async function listGuestBranchDailySummaryCRJ(sessionToken, branchId) {
  return listGuestBranchSalesRows(
    'guest_list_branch_daily_summary_crj',
    sessionToken,
    branchId,
    'Unable to load the Cash Receipts Journal summary.'
  )
}

export async function listGuestBranchDeposits(sessionToken, branchId) {
  return listGuestBranchSalesRows(
    'guest_list_branch_deposits',
    sessionToken,
    branchId,
    'Unable to load deposits.'
  )
}

export async function listGuestBranchGcashTransactions(sessionToken, branchId) {
  return listGuestBranchSalesRows(
    'guest_list_branch_gcash_transactions',
    sessionToken,
    branchId,
    'Unable to load GCash transactions.'
  )
}

export async function listGuestBranchFoodPandaTransactions(sessionToken, branchId) {
  return listGuestBranchSalesRows(
    'guest_list_branch_food_panda_transactions',
    sessionToken,
    branchId,
    'Unable to load Food Panda transactions.'
  )
}

export async function listGuestBranchCDJEntries(sessionToken, branchId) {
  return listGuestBranchSalesRows(
    'guest_list_branch_cdj_entries',
    sessionToken,
    branchId,
    'Unable to load Branch Cash Disbursement Journal entries.'
  )
}

export async function listGuestBranchDailySummaryCDJ(sessionToken, branchId) {
  return listGuestBranchSalesRows(
    'guest_list_branch_daily_summary_cdj',
    sessionToken,
    branchId,
    'Unable to load the Branch Cash Disbursement Journal summary.'
  )
}

export async function listGuestTafiCDJEntries(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const entries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('guest_list_tafi_cdj_entries', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      entries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: entries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the TAFI Cash Disbursement Journal.')
    }
  }
}

export async function listGuestTafiAPSubsidiaryLedger(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_list_tafi_ap_subsidiary_ledger', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the AP Subsidiary Ledger.')
    }
  }
}

export async function listGuestEmployees(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_list_employees', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employees.')
    }
  }
}

export async function listGuestEmployeeRankings(sessionToken, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_list_employee_rankings', {
      p_session_token: sessionToken,
      p_start_date: startDate,
      p_end_date: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee rankings.')
    }
  }
}

// Small employee faces for the employee list (migration 20261218410000).
export async function listGuestEmployeePhotoThumbs(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_list_employee_photo_thumbs', { p_session_token: sessionToken })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the employee photos.')
    }
  }
}

export async function getGuestEmployeePhoto(sessionToken, employeeId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_get_employee_photo', {
      p_session_token: sessionToken,
      p_employee_id: employeeId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the employee photo.')
    }
  }
}

export async function listGuestEmployeeAttendance(sessionToken, branchId, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_list_employee_attendance', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_start_date: startDate,
      p_end_date: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load attendance records.')
    }
  }
}

export async function listGuestOvertimeHours(sessionToken, branchId, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_list_overtime_hours', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: startDate,
      p_period_end: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load overtime hours.')
    }
  }
}

export async function listGuestUndertimeDeductions(sessionToken, branchId, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_list_undertime_deductions', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_period_start: startDate,
      p_period_end: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load undertime deductions.')
    }
  }
}

export async function listGuestEmployeeContributions(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('guest_list_employee_contributions', {
      p_session_token: sessionToken,
      p_branch_id: branchId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee contributions.')
    }
  }
}

export async function listGuestCashAdvanceLoans(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    const advances = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('guest_list_cash_advance_loans', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      advances.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: advances, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load cash advance records.')
    }
  }
}

export async function listGuestCashAdvancePayments(
  sessionToken,
  branchId,
  periodStart = null,
  periodEnd = null
) {
  try {
    const supabaseClient = await getSupabaseClient()
    const payments = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('guest_list_cash_advance_payments', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      payments.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: payments, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load cash advance repayments.')
    }
  }
}

export async function updateTafiAdminEmployeeIdentity(sessionToken, employeeId, identity) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_employee_identity', {
      p_session_token: sessionToken,
      p_employee_id: employeeId,
      p_employee_code: identity.employeeCode,
      p_name: identity.name,
      p_position: identity.position
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update employee information.')
    }
  }
}

export async function updateTafiAdminEmployeeDailyRate(sessionToken, employeeId, dailyRate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_employee_daily_rate', {
      p_session_token: sessionToken,
      p_employee_id: employeeId,
      p_daily_rate: dailyRate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the employee daily rate.')
    }
  }
}

export async function revokeTafiAdminSession(sessionToken) {
  return signOutWorkspace(sessionToken)
}

export async function verifySuperAdminCredentials(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    const { data, error } = await supabaseClient.rpc('super_admin_login', {
      p_email: email.trim(),
      p_password: password
    })

    return { profile: data?.[0] ?? null, error }
  } catch (error) {
    return {
      profile: null,
      error: error instanceof Error ? error : new Error('Unable to connect to the Super Admin login service.')
    }
  }
}

export async function listSuperAdminBranches(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_list_branches', {
      p_super_admin_email: email.trim(),
      p_super_admin_password: password
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branches.')
    }
  }
}

export async function listSuperAdminEmployeeStaff(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_list_employee_staff', {
      p_super_admin_email: email.trim(),
      p_super_admin_password: password
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee staff accounts.')
    }
  }
}

export async function saveSuperAdminEmployeeAccount({
  superAdminEmail,
  superAdminPassword,
  employeeId,
  accountEmail,
  newPassword
}) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_save_employee_account', {
      p_super_admin_email: superAdminEmail.trim(),
      p_super_admin_password: superAdminPassword,
      p_employee_id: employeeId,
      p_account_email: accountEmail,
      p_new_password: newPassword || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the employee account.')
    }
  }
}

export async function listSuperAdminStandaloneEmployeeAccounts(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_list_standalone_employee_accounts', {
      p_super_admin_email: email.trim(),
      p_super_admin_password: password
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load standalone employee accounts.')
    }
  }
}

export async function createSuperAdminStandaloneEmployeeAccount({
  superAdminEmail,
  superAdminPassword,
  accountName,
  accountEmail,
  accountPassword
}) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_create_standalone_employee_account', {
      p_super_admin_email: superAdminEmail.trim(),
      p_super_admin_password: superAdminPassword,
      p_account_name: accountName,
      p_account_email: accountEmail,
      p_account_password: accountPassword
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to create the standalone employee account.')
    }
  }
}

export async function saveSuperAdminStandaloneEmployeeAccount({
  superAdminEmail,
  superAdminPassword,
  accountId,
  accountName,
  accountEmail,
  newPassword
}) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_save_standalone_employee_account', {
      p_super_admin_email: superAdminEmail.trim(),
      p_super_admin_password: superAdminPassword,
      p_account_id: accountId,
      p_account_name: accountName,
      p_account_email: accountEmail,
      p_new_password: newPassword || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the standalone employee account.')
    }
  }
}

export async function createBranchWithAdmin({
  superAdminEmail,
  superAdminPassword,
  branchName,
  branchLocation,
  adminName,
  adminEmail,
  adminPassword
}) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_create_branch', {
      p_super_admin_email: superAdminEmail.trim(),
      p_super_admin_password: superAdminPassword,
      p_branch_name: branchName,
      p_branch_location: branchLocation,
      p_admin_name: adminName,
      p_admin_email: adminEmail,
      p_admin_password: adminPassword
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to create the branch.')
    }
  }
}

export async function listTafiAdmins(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_list_tafi_admins', {
      p_super_admin_email: email.trim(),
      p_super_admin_password: password
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load TAFI Admin accounts.')
    }
  }
}

export async function createTafiAdmin({
  superAdminEmail,
  superAdminPassword,
  adminName,
  adminEmail,
  adminPassword
}) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_create_tafi_admin', {
      p_super_admin_email: superAdminEmail.trim(),
      p_super_admin_password: superAdminPassword,
      p_admin_name: adminName,
      p_admin_email: adminEmail,
      p_admin_password: adminPassword
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to create the TAFI Admin account.')
    }
  }
}

export async function listAccountants(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_list_accountants', {
      p_super_admin_email: email.trim(),
      p_super_admin_password: password
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load Accountant accounts.')
    }
  }
}

export async function createAccountant({
  superAdminEmail,
  superAdminPassword,
  accountantName,
  accountantEmail,
  accountantPassword
}) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_create_accountant', {
      p_super_admin_email: superAdminEmail.trim(),
      p_super_admin_password: superAdminPassword,
      p_accountant_name: accountantName,
      p_accountant_email: accountantEmail,
      p_accountant_password: accountantPassword
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to create the Accountant account.')
    }
  }
}

export async function listGuestAccounts(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_list_guest_accounts', {
      p_super_admin_email: email.trim(),
      p_super_admin_password: password
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load Guest accounts.')
    }
  }
}

export async function createGuestAccount({
  superAdminEmail,
  superAdminPassword,
  guestName,
  guestEmail,
  guestPassword
}) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_create_guest_account', {
      p_super_admin_email: superAdminEmail.trim(),
      p_super_admin_password: superAdminPassword,
      p_guest_name: guestName,
      p_guest_email: guestEmail,
      p_guest_password: guestPassword
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to create the Guest account.')
    }
  }
}

export async function getSuperAdminExportData(email, password, moduleName, monthStart = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('super_admin_export_data', {
      p_super_admin_email: email.trim(),
      p_super_admin_password: password,
      p_module: moduleName,
      p_month_start: monthStart
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to export Super Admin data.')
    }
  }
}

export async function verifyAccountantCredentials(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    const { data, error } = await supabaseClient.rpc('accountant_login', {
      p_email: email.trim(),
      p_password: password
    })

    return { profile: addRoleSessionExpiry(data?.[0] ?? null), error }
  } catch (error) {
    return {
      profile: null,
      error: error instanceof Error ? error : new Error('Unable to connect to the Accountant login service.')
    }
  }
}

export async function revokeAccountantSession(sessionToken) {
  return signOutWorkspace(sessionToken)
}

export async function verifyGuestCredentials(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    const { data, error } = await supabaseClient.rpc('guest_login', {
      p_email: email.trim(),
      p_password: password
    })

    return { profile: addRoleSessionExpiry(data?.[0] ?? null), error }
  } catch (error) {
    return {
      profile: null,
      error: error instanceof Error ? error : new Error('Unable to connect to the Guest login service.')
    }
  }
}

export async function revokeGuestSession(sessionToken) {
  return signOutWorkspace(sessionToken)
}

export async function listAccountantInventoryInformation(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_inventory_information', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load inventory information.')
    }
  }
}

export async function listAccountantPendingStockRequestBranches(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_pending_stock_request_branches', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load pending stock requests.')
    }
  }
}

export async function listAccountantManualStockInventoryHistory(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_manual_stock_inventory_history', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load manual stock addition history.')
    }
  }
}

export async function listAccountantTafiStockInventory(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_tafi_stock_inventory', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load TAFI stock.')
    }
  }
}

export async function listAccountantTafiBarcodeInventory(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_tafi_barcode_inventory', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load TAFI barcode inventory.')
    }
  }
}

export async function listAccountantTafiStockInRecords(sessionToken, month = null, day = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_tafi_stock_in_records', {
      p_session_token: sessionToken,
      p_month: month ? `${month}-01` : null,
      p_date: day || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load TAFI stock-in records.')
    }
  }
}

export async function listAccountantTafiStockOutRecords(sessionToken, month = null, day = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_tafi_stock_out_records', {
      p_session_token: sessionToken,
      p_month: month ? `${month}-01` : null,
      p_date: day || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load TAFI stock-out records.')
    }
  }
}

export async function listAccountantTafiSummaryStockRecords(sessionToken, month = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_tafi_summary_stock_records', {
      p_session_token: sessionToken,
      p_month: month ? `${month}-01` : null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the stock record summary.')
    }
  }
}

export async function listAccountantInventoryStockCardRecords(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_inventory_stock_card_records', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load Inventory Stock Card records.')
    }
  }
}

export async function updateAccountantInventoryStockCardMetadata(
  sessionToken,
  stockCardRecordIds,
  stockInRecordKeys,
  stockOutRecordKeys,
  reference,
  description
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_update_inventory_stock_card_metadata', {
      p_session_token: sessionToken,
      p_stock_card_record_ids: stockCardRecordIds,
      p_stock_in_barcodes: stockInRecordKeys.map((record) => record.barcode),
      p_stock_in_dates: stockInRecordKeys.map((record) => record.date),
      p_stock_out_barcodes: stockOutRecordKeys.map((record) => record.barcode),
      p_stock_out_dates: stockOutRecordKeys.map((record) => record.date),
      p_reference: reference,
      p_description: description
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the Inventory Stock Card reference and description.')
    }
  }
}

export async function listAccountantBranchStockInventory(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_branch_stock_inventory', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branch stock.')
    }
  }
}

export async function listAccountantBranchStockCardRecords(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_branch_stock_card_records', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load Branch Stock Card records.')
    }
  }
}

export async function listAccountantInventoryBranches(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_inventory_branches', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branches.')
    }
  }
}

export async function listAccountantBranchCDJEntries(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    const entries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('accountant_list_branch_cdj_entries', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      entries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: entries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the branch Cash Disbursement Journal.')
    }
  }
}

export async function createAccountantBranchCDJEntry(sessionToken, branchId, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_create_branch_cdj_entry', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_date: entry.date,
      p_ref_no: entry.refNo,
      p_disbursement_voucher_no: entry.disbursementVoucherNo,
      p_description: entry.description,
      p_account_titles: entry.accountTitle,
      p_payee_supplier: entry.payeeSupplier,
      p_tin: entry.tin,
      p_cash: entry.cash,
      p_bank_transfer: entry.bankTransfer,
      p_gcash: entry.gcash,
      p_cwt: entry.cwt
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to add the branch expense.')
    }
  }
}

export async function updateAccountantBranchCDJEntry(sessionToken, branchId, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_update_branch_cdj_entry', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_entry_id: entry.id,
      p_date: entry.date,
      p_ref_no: entry.refNo,
      p_disbursement_voucher_no: entry.disbursementVoucherNo,
      p_description: entry.description,
      p_account_titles: entry.accountTitle,
      p_payee_supplier: entry.payeeSupplier,
      p_tin: entry.tin,
      p_cash: entry.cash,
      p_bank_transfer: entry.bankTransfer,
      p_gcash: entry.gcash,
      p_cwt: entry.cwt
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the branch Cash Disbursement Journal entry.')
    }
  }
}

export async function deleteAccountantBranchCDJEntry(sessionToken, branchId, entryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_delete_branch_cdj_entry', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_entry_id: entryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the branch Cash Disbursement Journal entry.')
    }
  }
}

export async function listAccountantBranchRefundSummary(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    const entries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('accountant_list_branch_refund_summary', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      entries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: entries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load Branch Refund / Replacement Summary.')
    }
  }
}

export async function createAccountantTafiCDJEntry(sessionToken, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_create_tafi_cdj_entry', {
      p_session_token: sessionToken,
      p_ref_no: entry.refNo,
      p_disbursement_voucher_no: entry.disbursementVoucherNo,
      p_description: entry.description,
      p_account_titles: entry.accountTitle,
      p_payee_supplier: entry.payeeSupplier,
      p_tin: entry.tin,
      p_cash: entry.cash,
      p_bank_transfer: entry.bankTransfer,
      p_gcash: entry.gcash,
      p_cwt: entry.cwt
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the TAFI Cash Disbursement Journal entry.')
    }
  }
}

export async function updateAccountantTafiCDJEntry(sessionToken, entryId, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_update_tafi_cdj_entry', {
      p_session_token: sessionToken,
      p_entry_id: entryId,
      p_date: entry.date,
      p_ref_no: entry.refNo,
      p_disbursement_voucher_no: entry.disbursementVoucherNo,
      p_description: entry.description,
      p_account_titles: entry.accountTitle,
      p_payee_supplier: entry.payeeSupplier,
      p_tin: entry.tin,
      p_cash: entry.cash,
      p_bank_transfer: entry.bankTransfer,
      p_gcash: entry.gcash,
      p_cwt: entry.cwt
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the TAFI Cash Disbursement Journal entry.')
    }
  }
}

export async function deleteAccountantTafiCDJEntry(sessionToken, entryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_delete_tafi_cdj_entry', {
      p_session_token: sessionToken,
      p_entry_id: entryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the TAFI Cash Disbursement Journal entry.')
    }
  }
}

export async function listAccountantTafiCDJEntries(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const entries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('accountant_list_tafi_cdj_entries', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      entries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: entries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the TAFI Cash Disbursement Journal.')
    }
  }
}

export async function listAccountantAPSubsidiaryLedger(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_ap_subsidiary_ledger', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the AP Subsidiary Ledger.')
    }
  }
}

export async function saveAccountantAPSubsidiaryLedgerEntry(sessionToken, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_save_ap_subsidiary_ledger_entry', {
      p_session_token: sessionToken,
      p_ledger_id: entry.ledger_id || null,
      p_delivery_date: entry.delivery_date || null,
      p_po_no: entry.po_no || null,
      p_dv_no: entry.dv_no || null,
      p_coverage_period: entry.coverage_period || null,
      p_billing_invoice: entry.billing_invoice || null,
      p_description: entry.description || null,
      p_payee_supplier_name: entry.payee_supplier_name || null,
      p_terms: entry.terms || null,
      p_amount: entry.amount || null,
      p_discount: entry.discount || null,
      p_wth: entry.wth || null,
      p_net_amount: entry.net_amount || null,
      p_payment_made: entry.payment_made || null,
      p_check_no: entry.check_no || null,
      p_check_date: entry.check_date || null,
      p_invoice_no_ref_no: entry.invoice_no_ref_no || null,
      p_date_payment: entry.date_payment || null,
      p_balance_due: entry.balance_due || null,
      p_status: entry.status,
      p_remarks: entry.remarks || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the AP Subsidiary Ledger entry.')
    }
  }
}

export async function listTafiAdminAPSubsidiaryLedger(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_ap_subsidiary_ledger', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the AP Subsidiary Ledger.')
    }
  }
}

export async function saveTafiAdminAPSubsidiaryLedgerEntry(sessionToken, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_ap_subsidiary_ledger_entry', {
      p_session_token: sessionToken,
      p_ledger_id: entry.ledger_id || null,
      p_delivery_date: entry.delivery_date || null,
      p_po_no: entry.po_no || null,
      p_dv_no: entry.dv_no || null,
      p_coverage_period: entry.coverage_period || null,
      p_billing_invoice: entry.billing_invoice || null,
      p_description: entry.description || null,
      p_payee_supplier_name: entry.payee_supplier_name || null,
      p_terms: entry.terms || null,
      p_amount: entry.amount || null,
      p_discount: entry.discount || null,
      p_wth: entry.wth || null,
      p_net_amount: entry.net_amount || null,
      p_payment_made: entry.payment_made || null,
      p_check_no: entry.check_no || null,
      p_check_date: entry.check_date || null,
      p_invoice_no_ref_no: entry.invoice_no_ref_no || null,
      p_date_payment: entry.date_payment || null,
      p_balance_due: entry.balance_due || null,
      p_status: entry.status,
      p_remarks: entry.remarks || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the AP Subsidiary Ledger entry.')
    }
  }
}

export async function deleteTafiAdminAPSubsidiaryLedgerEntry(sessionToken, ledgerId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_ap_subsidiary_ledger_entry', {
      p_session_token: sessionToken,
      p_ledger_id: ledgerId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the AP Subsidiary Ledger entry.')
    }
  }
}

export async function listAccountantAPSuppliers(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_ap_supplier_masterlist', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load AP suppliers.')
    }
  }
}

export async function createAccountantAPSupplier(sessionToken, supplier) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_create_ap_supplier', {
      p_session_token: sessionToken,
      p_supplier_name: supplier.supplier_name,
      p_contact_person: supplier.contact_person || null,
      p_contact_no: supplier.contact_no || null,
      p_address: supplier.address || null,
      p_product_category: supplier.product_category || null,
      p_payment_terms: supplier.payment_terms || null,
      p_tin: supplier.tin || null,
      p_bank_details: supplier.bank_details || null,
      p_credit_limit: supplier.credit_limit === '' ? null : supplier.credit_limit,
      p_delivery_lead_time: supplier.delivery_lead_time || null,
      p_terms: supplier.terms || null,
      p_notes: supplier.notes || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to create the AP supplier.')
    }
  }
}

export async function updateAccountantAPSupplier(sessionToken, supplierId, supplier) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_update_ap_supplier', {
      p_session_token: sessionToken,
      p_supplier_id: supplierId,
      p_supplier_name: supplier.supplier_name,
      p_contact_person: supplier.contact_person || null,
      p_contact_no: supplier.contact_no || null,
      p_address: supplier.address || null,
      p_product_category: supplier.product_category || null,
      p_payment_terms: supplier.payment_terms || null,
      p_tin: supplier.tin || null,
      p_bank_details: supplier.bank_details || null,
      p_credit_limit: supplier.credit_limit === '' ? null : supplier.credit_limit,
      p_delivery_lead_time: supplier.delivery_lead_time || null,
      p_terms: supplier.terms || null,
      p_notes: supplier.notes || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the AP supplier.')
    }
  }
}

export async function deleteAccountantAPSupplier(sessionToken, supplierId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_delete_ap_supplier', {
      p_session_token: sessionToken,
      p_supplier_id: supplierId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the AP supplier.')
    }
  }
}

export async function listTafiAdminAPSuppliers(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_list_ap_supplier_masterlist', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load AP suppliers.')
    }
  }
}

export async function createTafiAdminAPSupplier(sessionToken, supplier) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_ap_supplier', {
      p_session_token: sessionToken,
      p_supplier_name: supplier.supplier_name,
      p_contact_person: supplier.contact_person || null,
      p_contact_no: supplier.contact_no || null,
      p_address: supplier.address || null,
      p_product_category: supplier.product_category || null,
      p_payment_terms: supplier.payment_terms || null,
      p_tin: supplier.tin || null,
      p_bank_details: supplier.bank_details || null,
      p_credit_limit: supplier.credit_limit === '' ? null : supplier.credit_limit,
      p_delivery_lead_time: supplier.delivery_lead_time || null,
      p_terms: supplier.terms || null,
      p_notes: supplier.notes || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to create the AP supplier.')
    }
  }
}

export async function updateTafiAdminAPSupplier(sessionToken, supplierId, supplier) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_update_ap_supplier', {
      p_session_token: sessionToken,
      p_supplier_id: supplierId,
      p_supplier_name: supplier.supplier_name,
      p_contact_person: supplier.contact_person || null,
      p_contact_no: supplier.contact_no || null,
      p_address: supplier.address || null,
      p_product_category: supplier.product_category || null,
      p_payment_terms: supplier.payment_terms || null,
      p_tin: supplier.tin || null,
      p_bank_details: supplier.bank_details || null,
      p_credit_limit: supplier.credit_limit === '' ? null : supplier.credit_limit,
      p_delivery_lead_time: supplier.delivery_lead_time || null,
      p_terms: supplier.terms || null,
      p_notes: supplier.notes || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the AP supplier.')
    }
  }
}

export async function deleteTafiAdminAPSupplier(sessionToken, supplierId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_delete_ap_supplier', {
      p_session_token: sessionToken,
      p_supplier_id: supplierId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the AP supplier.')
    }
  }
}

export async function listAccountantBranchDailySummaryCDJ(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    const summaries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('accountant_list_branch_daily_summary_cdj', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      summaries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: summaries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the branch daily Cash Disbursement Journal summary.')
    }
  }
}

export async function listAccountantBranchInventoryUsageHistory(sessionToken, branchId, usageDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_branch_inventory_usage_history', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_usage_date: usageDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branch inventory usage history.')
    }
  }
}

export async function listAccountantBranchInventoryMonthlyUsage(sessionToken, branchId, monthStart) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_list_branch_inventory_monthly_usage', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_month_start: monthStart
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branch monthly inventory usage.')
    }
  }
}

export async function createAccountantInventoryInformation(sessionToken, item) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_create_inventory_information', {
      p_session_token: sessionToken,
      p_stock_no: item.stockNo,
      p_category: item.category,
      p_item_description: item.itemDescription,
      p_unit_of_measure: item.unitOfMeasure,
      p_supplier: item.supplier
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the inventory item.')
    }
  }
}

export async function updateAccountantInventoryInformation(sessionToken, inventoryId, item) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('accountant_update_inventory_information', {
      p_session_token: sessionToken,
      p_inventory_id: inventoryId,
      p_stock_no: item.stockNo,
      p_category: item.category,
      p_item_description: item.itemDescription,
      p_unit_of_measure: item.unitOfMeasure,
      p_supplier: item.supplier
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the inventory item.')
    }
  }
}

export async function verifyBranchAdminCredentials(email, password) {
  try {
    const supabaseClient = await getSupabaseClient()
    const { data, error } = await supabaseClient.rpc('branch_admin_login', {
      p_email: email.trim(),
      p_password: password
    })

    return { profile: addRoleSessionExpiry(data?.[0] ?? null), error }
  } catch (error) {
    return {
      profile: null,
      error: error instanceof Error ? error : new Error('Unable to connect to the Branch Admin login service.')
    }
  }
}

export async function listBranchTafiStockItems(sessionToken) {
  try {
  	const supabaseClient = await getSupabaseClient()
  	return await supabaseClient.rpc('branch_admin_list_tafi_stock_items', {
  		p_session_token: sessionToken
  	})
  } catch (error) {
  	return {
  		data: null,
  		error: error instanceof Error ? error : new Error('Unable to load TAFI stock items.')
  	}
  }
}

export async function listBranchInventory(sessionToken) {
  try {
  	const supabaseClient = await getSupabaseClient()
  	return await supabaseClient.rpc('branch_admin_list_inventory', {
  		p_session_token: sessionToken
  	})
  } catch (error) {
  	return {
  		data: null,
  		error: error instanceof Error ? error : new Error('Unable to load branch inventory.')
  	}
  }
}

async function callBranchSalesInventoryRpc(rpcName, args, fallbackMessage) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc(rpcName, args)
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error(fallbackMessage)
    }
  }
}

export function listBranchSalesIngredients(sessionToken) {
  return callBranchSalesInventoryRpc(
    'branch_admin_list_sales_ingredients',
    { p_session_token: sessionToken },
    'Unable to load sales ingredients.'
  )
}

export function createBranchSalesIngredient(sessionToken, branchInventoryId, quantity) {
  return callBranchSalesInventoryRpc(
    'branch_admin_create_sales_ingredient',
    {
      p_session_token: sessionToken,
      p_branch_inventory_id: branchInventoryId,
      p_quantity: quantity,
      p_unit: 'g'
    },
    'Unable to add sales ingredient.'
  )
}

export function updateBranchSalesIngredient(
  sessionToken,
  ingredientId,
  branchInventoryId,
  quantity
) {
  return callBranchSalesInventoryRpc(
    'branch_admin_update_sales_ingredient',
    {
      p_session_token: sessionToken,
      p_ingredient_id: ingredientId,
      p_branch_inventory_id: branchInventoryId,
      p_quantity: quantity,
      p_unit: 'g'
    },
    'Unable to update sales ingredient.'
  )
}

export function deleteBranchSalesIngredient(sessionToken, ingredientId) {
  return callBranchSalesInventoryRpc(
    'branch_admin_delete_sales_ingredient',
    {
      p_session_token: sessionToken,
      p_ingredient_id: ingredientId
    },
    'Unable to delete sales ingredient.'
  )
}

export function listBranchSalesRecipes(sessionToken) {
  return callBranchSalesInventoryRpc(
    'branch_admin_list_sales_recipes',
    { p_session_token: sessionToken },
    'Unable to load sales recipes.'
  )
}

export function saveBranchSalesRecipe(sessionToken, recipeId, name, value, ingredients) {
  return callBranchSalesInventoryRpc(
    'branch_admin_save_sales_recipe',
    {
      p_session_token: sessionToken,
      p_recipe_id: recipeId,
      p_name: name,
      p_value: value,
      p_ingredients: ingredients
    },
    'Unable to save sales recipe.'
  )
}

export function deleteBranchSalesRecipe(sessionToken, recipeId) {
  return callBranchSalesInventoryRpc(
    'branch_admin_delete_sales_recipe',
    {
      p_session_token: sessionToken,
      p_recipe_id: recipeId
    },
    'Unable to delete sales recipe.'
  )
}

export function listBranchSalesDailyDishSales(sessionToken, saleDate) {
  return callBranchSalesInventoryRpc(
    'branch_admin_list_daily_dish_sales',
    {
      p_session_token: sessionToken,
      p_sale_date: saleDate
    },
    'Unable to load daily dish sales.'
  )
}

export function listBranchSalesDailyIngredientUsage(sessionToken, saleDate) {
  return callBranchSalesInventoryRpc(
    'branch_admin_list_daily_ingredient_usage',
    {
      p_session_token: sessionToken,
      p_sale_date: saleDate
    },
    'Unable to load daily ingredient usage.'
  )
}

export function saveBranchSalesDailyDishSale(sessionToken, saleDate, recipeId, salesCount) {
  return callBranchSalesInventoryRpc(
    'branch_admin_save_daily_dish_sales',
    {
      p_session_token: sessionToken,
      p_sale_date: saleDate,
      p_recipe_id: recipeId,
      p_sales_count: salesCount
    },
    'Unable to save daily dish sales.'
  )
}

export function deleteBranchSalesDailyDishSale(sessionToken, saleId) {
  return callBranchSalesInventoryRpc(
    'branch_admin_delete_daily_dish_sales',
    {
      p_session_token: sessionToken,
      p_sale_id: saleId
    },
    'Unable to delete daily dish sales.'
  )
}

export async function listBranchInventoryRef(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_inventory_ref', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branch reference inventory.')
    }
  }
}

export async function listBranchInventoryRefHistory(sessionToken, limit, offset, day = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_inventory_ref_history', {
      p_session_token: sessionToken,
      p_limit: limit,
      p_offset: offset,
      p_day: day
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load Ref Inventory Stock Out history.')
    }
  }
}

export async function listBranchInventoryRefStockOutTotals(sessionToken, day) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_inventory_ref_stock_out_totals', {
      p_session_token: sessionToken,
      p_day: day
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load daily Ref Stock Out totals.')
    }
  }
}

export async function listBranchInventoryRefStockOutMonthlyTotals(sessionToken, month) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_inventory_ref_stock_out_monthly_totals', {
      p_session_token: sessionToken,
      p_month: `${month}-01`
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load monthly Ref Stock Out totals.')
    }
  }
}

export async function listBranchInventoryRefStockInHistory(sessionToken, limit, offset) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_inventory_ref_stock_in_history', {
      p_session_token: sessionToken,
      p_limit: limit,
      p_offset: offset
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load Ref Inventory Stock In history.')
    }
  }
}

export async function addBranchInventoryRefItem(sessionToken, stockInventoryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_add_inventory_ref_item', {
      p_session_token: sessionToken,
      p_stock_inventory_id: stockInventoryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to add stock to branch reference inventory.')
    }
  }
}

export async function deleteBranchInventoryRefItem(sessionToken, stockInventoryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_inventory_ref_item', {
      p_session_token: sessionToken,
      p_stock_inventory_id: stockInventoryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the Ref Inventory item.')
    }
  }
}

export async function updateBranchInventoryRefBarcode(sessionToken, stockInventoryId, barcode) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_inventory_ref_barcode', {
      p_session_token: sessionToken,
      p_stock_inventory_id: stockInventoryId,
      p_barcode: barcode
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the reference inventory barcode.')
    }
  }
}

export async function scanBranchInventoryOut(sessionToken, barcode, quantity) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_scan_counter_inventory_out', {
      p_session_token: sessionToken,
      p_barcode: barcode,
      p_quantity: quantity
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to record the scanned branch stock-out.')
    }
  }
}

export async function scanBranchInventoryIn(sessionToken, barcode, quantity) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_scan_counter_inventory_in', {
      p_session_token: sessionToken,
      p_barcode: barcode,
      p_quantity: quantity
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to record the scanned branch stock-in.')
    }
  }
}

export async function addBranchInventoryItem(sessionToken, stockInventoryId, available) {
  try {
  	const supabaseClient = await getSupabaseClient()
  	return await supabaseClient.rpc('branch_admin_add_inventory_item', {
  		p_session_token: sessionToken,
  		p_stock_inventory_id: stockInventoryId,
  		p_available: available
  	})
  } catch (error) {
  	return {
  		data: null,
  		error: error instanceof Error ? error : new Error('Unable to add the branch inventory item.')
  	}
  }
}

export async function addBranchLocalInventoryItem(sessionToken, item) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_add_local_inventory_item', {
      p_session_token: sessionToken,
      p_stock_no: item.stockNo,
      p_category: item.category,
      p_item_description: item.itemDescription,
      p_unit_of_measure: item.unitOfMeasure,
      p_available: item.available
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to add the branch-only inventory item.')
    }
  }
}

export async function deleteBranchInventoryItem(sessionToken, branchInventoryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_inventory_item', {
      p_session_token: sessionToken,
      p_branch_inventory_id: branchInventoryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the branch inventory item.')
    }
  }
}

export async function listBranchAdminInventoryDailyLog(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_inventory_daily_log', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the daily inventory log.')
    }
  }
}

export async function listBranchAdminInventoryUsageDates(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_inventory_usage_dates', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load inventory usage history dates.')
    }
  }
}

export async function listBranchAdminInventoryUsageHistory(sessionToken, usageDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_inventory_usage_history', {
      p_session_token: sessionToken,
      p_usage_date: usageDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load inventory usage history.')
    }
  }
}

export async function listBranchAdminInventoryMonthlyUsage(sessionToken, monthStart) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_inventory_monthly_usage', {
      p_session_token: sessionToken,
      p_month_start: monthStart
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load monthly inventory usage.')
    }
  }
}

export async function recordBranchAdminInventoryDailyUsage(sessionToken, branchInventoryId, usageQuantity) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_record_inventory_daily_usage', {
      p_session_token: sessionToken,
      p_branch_inventory_id: branchInventoryId,
      p_usage_quantity: usageQuantity
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save daily inventory usage.')
    }
  }
}

export async function listBranchStockRequests(sessionToken) {
  try {
  	const supabaseClient = await getSupabaseClient()
  	return await supabaseClient.rpc('branch_admin_list_stock_requests', {
  		p_session_token: sessionToken
  	})
  } catch (error) {
  	return {
  		data: null,
  		error: error instanceof Error ? error : new Error('Unable to load stock requests.')
  	}
  }
}

export async function createBranchStockRequest(sessionToken, stockInventoryId, quantityRequested) {
  try {
  	const supabaseClient = await getSupabaseClient()
  	return await supabaseClient.rpc('branch_admin_create_stock_request', {
  		p_session_token: sessionToken,
  		p_stock_inventory_id: stockInventoryId,
  		p_quantity_requested: quantityRequested
  	})
  } catch (error) {
  	return {
  		data: null,
  		error: error instanceof Error ? error : new Error('Unable to submit the stock request.')
  	}
  }
}

export async function createBranchStockRequestBatch(sessionToken, items) {
  try {
  	const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_stock_request_batch', {
      p_session_token: sessionToken,
      p_items: items.map((item) => ({
        stock_inventory_id: item.stockInventoryId,
        quantity_requested: item.quantityRequested,
        quantity_buffer: item.quantityBuffer
      }))
    })
  } catch (error) {
  	return {
  		data: null,
  		error: error instanceof Error ? error : new Error('Unable to submit the stock request.')
  	}
  }
}

export async function listBranchStockReceiptHistory(sessionToken) {
  try {
  	const supabaseClient = await getSupabaseClient()
  	return await supabaseClient.rpc('branch_admin_list_stock_receipt_history', {
  		p_session_token: sessionToken
  	})
  } catch (error) {
  	return {
  		data: null,
  		error: error instanceof Error ? error : new Error('Unable to load stock receipt history.')
  	}
  }
}

export async function listBranchStockInRecords(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_stock_in_records', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branch stock-in records.')
    }
  }
}

export async function listBranchStockCardRecords(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_stock_card_records', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load Branch Stock Card records.')
    }
  }
}

export async function receiveBranchStockRequest(sessionToken, requestId, quantityReceived) {
  try {
  	const supabaseClient = await getSupabaseClient()
  	return await supabaseClient.rpc('branch_admin_receive_stock_request', {
  		p_session_token: sessionToken,
  		p_request_id: requestId,
  		p_quantity_received: quantityReceived
  	})
  } catch (error) {
  	return {
  		data: null,
  		error: error instanceof Error ? error : new Error('Unable to receive the stock order.')
  	}
  }
}

export async function receiveBranchStockRequestBatch(sessionToken, requestIds) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_receive_stock_requests_batch', {
      p_session_token: sessionToken,
      p_request_ids: requestIds
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to receive the delivered stock orders.')
    }
  }
}

async function callStockFlowRpc(name, params, fallbackMessage) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc(name, params)
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error(fallbackMessage) }
  }
}

// decisions: [{ request_id, action: 'approve' | 'reject', quantity, note }]
export function reviewTafiAdminStockRequests(sessionToken, decisions) {
  return callStockFlowRpc('tafi_admin_review_stock_requests', {
    p_session_token: sessionToken,
    p_decisions: decisions
  }, 'Unable to save the stock request review.')
}

// Deletes a branch request that is still waiting for review. Returns the number of lines deleted.
// Cancel a preparation (preparationId), or take back approved lines (requestIds): they wait in Review Requests again.
export function returnTafiAdminStockRequestsToReview(sessionToken, { preparationId = null, requestIds = null }) {
  return callStockFlowRpc('tafi_admin_return_requests_to_review', {
    p_session_token: sessionToken,
    p_preparation_id: preparationId,
    p_request_ids: requestIds
  }, 'Unable to send the request back to review.')
}

export function deleteTafiAdminStockRequests(sessionToken, requestIds) {
  return callStockFlowRpc('tafi_admin_delete_stock_requests', {
    p_session_token: sessionToken,
    p_request_ids: requestIds
  }, 'Unable to delete the stock request.')
}

// action: 'redeliver' | 'write_off'
export function resolveTafiAdminStockDeliveryDiscrepancy(sessionToken, requestId, action, note) {
  return callStockFlowRpc('tafi_admin_resolve_stock_delivery_discrepancy', {
    p_session_token: sessionToken,
    p_request_id: requestId,
    p_action: action,
    p_note: note || null
  }, 'Unable to save the decision on the missing items.')
}

// items: [{ request_id, quantity_received, note }] for every delivered line of the HOITF
export function confirmBranchStockDelivery(sessionToken, preparationId, items) {
  return callStockFlowRpc('branch_admin_confirm_stock_delivery', {
    p_session_token: sessionToken,
    p_preparation_id: preparationId,
    p_items: items
  }, 'Unable to confirm the delivery.')
}

export function listBranchStockDeliveries(sessionToken) {
  return callStockFlowRpc('branch_admin_list_stock_deliveries', {
    p_session_token: sessionToken
  }, 'Unable to load the HOITF records.')
}

export function listTafiAdminStockDeliveries(sessionToken) {
  return callStockFlowRpc('tafi_admin_list_stock_deliveries', {
    p_session_token: sessionToken
  }, 'Unable to load the branch delivery records.')
}

export function listAccountantHoitfRecords(sessionToken) {
  return callStockFlowRpc('accountant_list_hoitf_records', {
    p_session_token: sessionToken
  }, 'Unable to load the HOITF records.')
}

export function listAccountantStockDeliveries(sessionToken) {
  return callStockFlowRpc('accountant_list_stock_deliveries', {
    p_session_token: sessionToken
  }, 'Unable to load the branch delivery records.')
}

export async function listBranchEmployeeContributions(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_employee_contributions', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee contributions.')
    }
  }
}

export async function getBranchAdminContributionPeriodEnabled(sessionToken, periodStart) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_is_contribution_period_enabled', {
      p_session_token: sessionToken,
      p_period_start: periodStart
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the contribution period setting.')
    }
  }
}

export async function saveBranchEmployeeContribution(sessionToken, contribution) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_save_employee_contribution', {
      p_session_token: sessionToken,
      p_employee_code: contribution.employeeCode,
      p_sss: contribution.sss,
      p_philhealth: contribution.philhealth,
      p_pagibig: contribution.pagibig
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save employee contributions.')
    }
  }
}

export async function createBranchCashAdvance(sessionToken, cashAdvance) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_cash_advance', {
      p_session_token: sessionToken,
      p_employee_code: cashAdvance.employeeCode,
      p_period_start: cashAdvance.periodStart,
      p_period_end: cashAdvance.periodEnd,
      p_advance_amount: cashAdvance.advanceAmount,
      p_weekly_deduction: cashAdvance.weeklyDeduction
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the cash advance.')
    }
  }
}

export async function listBranchCashAdvances(sessionToken, periodStart = null, periodEnd = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    const advances = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_cash_advances', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize,
        p_period_start: periodStart,
        p_period_end: periodEnd
      })
      if (error) return { data: null, error }

      const page = data ?? []
      advances.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: advances, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load cash advance records.')
    }
  }
}

export async function revokeBranchAdminSession(sessionToken) {
  return signOutWorkspace(sessionToken)
}

export async function listBranchEmployees(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_employees', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load branch employees.')
    }
  }
}

export async function listBranchEmployeeDocuments(sessionToken, employeeCode) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_employee_documents', {
      p_session_token: sessionToken,
      p_employee_code: employeeCode
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the employee records.')
    }
  }
}

export async function uploadBranchEmployeeDocument(
  sessionToken,
  employeeCode,
  documentType,
  fileName,
  contentType,
  fileBase64
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_upload_employee_document', {
      p_session_token: sessionToken,
      p_employee_code: employeeCode,
      p_document_type: documentType,
      p_file_name: fileName,
      p_content_type: contentType,
      p_file_base64: fileBase64
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to upload the employee record.')
    }
  }
}

export async function getBranchEmployeeDocument(sessionToken, documentId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_get_employee_document', {
      p_session_token: sessionToken,
      p_document_id: documentId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the employee record.')
    }
  }
}

// Small employee faces for the employee list (migration 20261218410000).
export async function listBranchAdminEmployeePhotoThumbs(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_employee_photo_thumbs', { p_session_token: sessionToken })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the employee photos.')
    }
  }
}

export async function getBranchAdminEmployeePhoto(sessionToken, employeeCode) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_get_employee_photo', {
      p_session_token: sessionToken,
      p_employee_code: employeeCode
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the employee photo.')
    }
  }
}

export async function listBranchEmployeeLeaveCredits(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_employee_leave_credits', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee leave credits.')
    }
  }
}

export async function listBranchEmployeeLeaveRequests(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_employee_leave_requests', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load employee leave requests.')
    }
  }
}

export async function fileBranchEmployeeLeaveRequest(sessionToken, request) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_file_employee_leave_request', {
      p_session_token: sessionToken,
      p_employee_code: request.employeeCode,
      p_start_date: request.startDate,
      p_end_date: request.endDate,
      p_leave_type: request.leaveType,
      p_reason: request.reason,
      p_attachments: request.attachments.map((attachment) => ({
        file_name: attachment.fileName,
        content_type: attachment.contentType,
        file_base64: attachment.fileBase64
      }))
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to file the employee leave request.')
    }
  }
}

export async function getBranchEmployeeLeaveRequestAttachment(sessionToken, attachmentId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_get_employee_leave_request_attachment', {
      p_session_token: sessionToken,
      p_attachment_id: attachmentId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the leave attachment.')
    }
  }
}

export async function updateBranchEmployeeLeaveRequestStatus(sessionToken, requestId, status) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_employee_leave_request_status', {
      p_session_token: sessionToken,
      p_request_id: requestId,
      p_status: status
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the employee leave request.')
    }
  }
}

export async function createBranchEmployee(sessionToken, employee) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_employee', {
      p_session_token: sessionToken,
      p_employee_code: employee.employeeCode,
      p_name: employee.name,
      p_position: employee.position
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to add the employee.')
    }
  }
}

export async function createBranchCashAdvanceLoan(sessionToken, cashAdvance) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_cash_advance_loan', {
      p_session_token: sessionToken,
      p_employee_code: cashAdvance.employeeCode,
      p_advance_date: cashAdvance.advanceDate,
      p_advance_amount: cashAdvance.advanceAmount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the cash advance.')
    }
  }
}

export async function createBranchRefundSummaryEntry(sessionToken, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_refund_summary', {
      p_session_token: sessionToken,
      p_date: entry.date,
      p_refund_replacement: entry.refundReplacement,
      p_refund_replacement_slip_no: entry.refundReplacementSlipNo,
      p_qty: entry.qty,
      p_replacement_item: entry.replacementItem,
      p_total_refund: entry.totalRefund,
      p_reason_for_refund_replacement: entry.reason,
      p_remarks: entry.remarks
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the refund or replacement entry.')
    }
  }
}

export async function updateBranchRefundSummaryEntry(sessionToken, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_refund_summary', {
      p_session_token: sessionToken,
      p_entry_id: entry.id,
      p_date: entry.date,
      p_refund_replacement: entry.refundReplacement,
      p_refund_replacement_slip_no: entry.refundReplacementSlipNo,
      p_qty: entry.qty,
      p_replacement_item: entry.replacementItem,
      p_total_refund: entry.totalRefund,
      p_reason_for_refund_replacement: entry.reason,
      p_remarks: entry.remarks
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the refund or replacement entry.')
    }
  }
}

export async function deleteBranchRefundSummaryEntry(sessionToken, entryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_refund_summary', {
      p_session_token: sessionToken,
      p_entry_id: entryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the refund or replacement entry.')
    }
  }
}

export async function listBranchRefundSummary(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const entries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_refund_summary', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      entries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: entries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load refund or replacement entries.')
    }
  }
}

export async function createBranchCDJEntry(sessionToken, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_cdj_entry_with_date', {
      p_session_token: sessionToken,
      p_date: entry.date,
      p_ref_no: entry.refNo,
      p_disbursement_voucher_no: entry.disbursementVoucherNo,
      p_description: entry.description,
      p_account_titles: entry.accountTitle,
      p_payee_supplier: entry.payeeSupplier,
      p_tin: entry.tin,
      p_cash: entry.cash,
      p_bank_transfer: entry.bankTransfer,
      p_gcash: entry.gcash,
      p_cwt: entry.cwt
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the Cash Disbursement Journal entry.')
    }
  }
}

export async function updateBranchCDJEntry(sessionToken, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_cdj_entry_with_date', {
      p_session_token: sessionToken,
      p_entry_id: entry.id,
      p_date: entry.date,
      p_ref_no: entry.refNo,
      p_disbursement_voucher_no: entry.disbursementVoucherNo,
      p_description: entry.description,
      p_account_titles: entry.accountTitle,
      p_payee_supplier: entry.payeeSupplier,
      p_tin: entry.tin,
      p_cash: entry.cash,
      p_bank_transfer: entry.bankTransfer,
      p_gcash: entry.gcash,
      p_cwt: entry.cwt
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the Cash Disbursement Journal entry.')
    }
  }
}

export async function deleteBranchCDJEntry(sessionToken, entryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_cdj_entry', {
      p_session_token: sessionToken,
      p_entry_id: entryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the Cash Disbursement Journal entry.')
    }
  }
}

export async function listBranchCDJEntries(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const entries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_cdj_entries', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      entries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: entries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load Cash Disbursement Journal entries.')
    }
  }
}

export async function createBranchCashReceiptsJournalEntry(sessionToken, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_cash_receipts_journal_entry_with_si_no', {
      p_session_token: sessionToken,
      p_si_no: entry.siNo,
      p_total_sales: entry.totalSales,
      p_consigment_sales: entry.consigmentSales,
      p_discount: entry.discount,
      p_returns: entry.returns,
      p_food_panda: entry.foodPanda,
      p_gcash: entry.gcash,
      p_creditable_withholding_tax: entry.creditableWithholdingTax,
      p_cash_float: entry.cashFloat,
      p_expense: entry.expense,
      p_cash_count: entry.cashCount,
      p_date: entry.date
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the Cash Receipts Journal entry.')
    }
  }
}

export async function updateBranchCashReceiptsJournalEntry(sessionToken, entryId, entry) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_cash_receipts_journal_entry_with_si_no', {
      p_session_token: sessionToken,
      p_entry_id: entryId,
      p_si_no: entry.siNo,
      p_total_sales: entry.totalSales,
      p_consigment_sales: entry.consigmentSales,
      p_discount: entry.discount,
      p_returns: entry.returns,
      p_food_panda: entry.foodPanda,
      p_gcash: entry.gcash,
      p_creditable_withholding_tax: entry.creditableWithholdingTax,
      p_cash_float: entry.cashFloat,
      p_expense: entry.expense,
      p_cash_count: entry.cashCount,
      p_date: entry.date
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the Cash Receipts Journal entry.')
    }
  }
}

export async function deleteBranchCashReceiptsJournalEntry(sessionToken, entryId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_cash_receipts_journal_entry', {
      p_session_token: sessionToken,
      p_entry_id: entryId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the Cash Receipts Journal entry.')
    }
  }
}

export async function listBranchCashReceiptsJournalEntries(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const entries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc(
        'branch_admin_list_cash_receipts_journal_entries',
        {
          p_session_token: sessionToken,
          p_offset: offset,
          p_limit: pageSize
        }
      )
      if (error) return { data: null, error }

      const page = data ?? []
      entries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: entries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error
        ? error
        : new Error('Unable to load Cash Receipts Journal entries.')
    }
  }
}

export async function listBranchSalesTargets(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const targets = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_sales_targets', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      targets.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: targets, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load sales targets.')
    }
  }
}

export async function createBranchSalesDiscount(sessionToken, discount) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_sales_discount', {
      p_session_token: sessionToken,
      p_date: discount.date,
      p_type: discount.type,
      p_name: discount.name.trim() || null,
      p_sales_invoice: discount.salesInvoice.trim() || null,
      p_billing: discount.billing.trim() || null,
      p_consigment: discount.consigment.trim() || null,
      p_gross: discount.gross,
      p_customer_count_per_order: discount.customerCountPerOrder,
      p_no_person_granted_discount: discount.noPersonGrantedDiscount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the sales discount.')
    }
  }
}

export async function updateBranchSalesDiscount(sessionToken, discountId, discount) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_sales_discount', {
      p_session_token: sessionToken,
      p_discount_id: discountId,
      p_date: discount.date,
      p_type: discount.type,
      p_name: discount.name.trim() || null,
      p_sales_invoice: discount.salesInvoice.trim() || null,
      p_billing: discount.billing.trim() || null,
      p_consigment: discount.consigment.trim() || null,
      p_gross: discount.gross,
      p_customer_count_per_order: discount.customerCountPerOrder,
      p_no_person_granted_discount: discount.noPersonGrantedDiscount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the sales discount.')
    }
  }
}

export async function deleteBranchSalesDiscount(sessionToken, discountId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_sales_discount', {
      p_session_token: sessionToken,
      p_discount_id: discountId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the sales discount.')
    }
  }
}

export async function listBranchSalesDiscounts(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const discounts = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_sales_discounts', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      discounts.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: discounts, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load sales discounts.')
    }
  }
}

export async function listBranchDailySummaryCRJ(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const summaries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_daily_summary_crj', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      summaries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: summaries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the Cash Receipts Journal summary.')
    }
  }
}

export async function createBranchGcashTransaction(sessionToken, transaction) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_gcash_transaction', {
      p_session_token: sessionToken,
      p_date: transaction.date,
      p_gcash_time: transaction.gcashTime.trim() || null,
      p_reference_no: transaction.referenceNo.trim() || null,
      p_sales_invoice: transaction.salesInvoice.trim() || null,
      p_amount: transaction.amount,
      p_reference: transaction.reference.trim() || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the GCash transaction.')
    }
  }
}

export async function updateBranchGcashTransaction(sessionToken, transactionId, transaction) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_gcash_transaction', {
      p_session_token: sessionToken,
      p_transaction_id: transactionId,
      p_date: transaction.date,
      p_gcash_time: transaction.gcashTime.trim() || null,
      p_reference_no: transaction.referenceNo.trim() || null,
      p_sales_invoice: transaction.salesInvoice.trim() || null,
      p_amount: transaction.amount,
      p_reference: transaction.reference.trim() || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the GCash transaction.')
    }
  }
}

export async function deleteBranchGcashTransaction(sessionToken, transactionId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_gcash_transaction', {
      p_session_token: sessionToken,
      p_transaction_id: transactionId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the GCash transaction.')
    }
  }
}

export async function listBranchGcashTransactions(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const transactions = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_gcash_transactions', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      transactions.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: transactions, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load GCash transactions.')
    }
  }
}

export async function createBranchFoodPandaTransaction(sessionToken, transaction) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_food_panda_transaction', {
      p_session_token: sessionToken,
      p_date: transaction.date,
      p_food_panda: transaction.foodPanda.trim() || null,
      p_reference_no: transaction.referenceNo.trim() || null,
      p_sales_invoice_order_slip_no: transaction.salesInvoiceOrderSlipNo.trim() || null,
      p_invoice: transaction.invoice.trim() || null,
      p_amount: transaction.amount,
      p_reference: transaction.reference.trim() || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the Food Panda transaction.')
    }
  }
}

export async function updateBranchFoodPandaTransaction(sessionToken, transactionId, transaction) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_food_panda_transaction', {
      p_session_token: sessionToken,
      p_transaction_id: transactionId,
      p_date: transaction.date,
      p_food_panda: transaction.foodPanda.trim() || null,
      p_reference_no: transaction.referenceNo.trim() || null,
      p_sales_invoice_order_slip_no: transaction.salesInvoiceOrderSlipNo.trim() || null,
      p_invoice: transaction.invoice.trim() || null,
      p_amount: transaction.amount,
      p_reference: transaction.reference.trim() || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the Food Panda transaction.')
    }
  }
}

export async function deleteBranchFoodPandaTransaction(sessionToken, transactionId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_food_panda_transaction', {
      p_session_token: sessionToken,
      p_transaction_id: transactionId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the Food Panda transaction.')
    }
  }
}

export async function listBranchFoodPandaTransactions(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const transactions = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc(
        'branch_admin_list_food_panda_transactions',
        {
          p_session_token: sessionToken,
          p_offset: offset,
          p_limit: pageSize
        }
      )
      if (error) return { data: null, error }

      const page = data ?? []
      transactions.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: transactions, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load Food Panda transactions.')
    }
  }
}

export async function createBranchDeposit(sessionToken, deposit) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_deposit', {
      p_session_token: sessionToken,
      p_date_deposit: deposit.dateDeposit,
      p_deposit_am: deposit.depositAm,
      p_deposit_pm: deposit.depositPm
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the deposit.')
    }
  }
}

export async function updateBranchDeposit(sessionToken, depositId, deposit) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_deposit', {
      p_session_token: sessionToken,
      p_deposit_id: depositId,
      p_date_deposit: deposit.dateDeposit,
      p_deposit_am: deposit.depositAm,
      p_deposit_pm: deposit.depositPm
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the deposit.')
    }
  }
}

export async function uploadBranchCRJReceiptImage(sessionToken, receipt) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_upload_crj_receipt_image', {
      p_session_token: sessionToken,
      p_receipt_date: receipt.receiptDate,
      p_file_name: receipt.fileName,
      p_content_type: receipt.contentType,
      p_file_base64: receipt.fileBase64
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to upload the CRJ receipt image.')
    }
  }
}

export async function listBranchCRJReceiptUploads(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const receipts = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_crj_receipt_uploads', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      receipts.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: receipts, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load CRJ receipt images.')
    }
  }
}

export async function getBranchCRJReceiptImage(sessionToken, receiptId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_get_crj_receipt_image', {
      p_session_token: sessionToken,
      p_receipt_id: receiptId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the CRJ receipt image.')
    }
  }
}

export async function listBranchDeposits(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const deposits = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_deposits', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      deposits.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: deposits, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load deposits.')
    }
  }
}

export async function listBranchDailySummaryCDJ(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const summaries = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_daily_summary_cdj', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      summaries.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: summaries, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the daily Cash Disbursement Journal summary.')
    }
  }
}

export async function updateBranchDailySummaryCDJReferences(sessionToken, summaryDate, references) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_daily_summary_cdj_refs', {
      p_session_token: sessionToken,
      p_date: summaryDate,
      p_check_ref_no: references.checkRefNo,
      p_disbursement_voucher_no: references.disbursementVoucherNo
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the daily summary references.')
    }
  }
}

export async function listBranchCashAdvanceLoans(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const advances = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_cash_advance_loans', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      advances.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: advances, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load cash advance records.')
    }
  }
}

export async function updateBranchCashAdvanceLoanAmount(sessionToken, advanceId, advanceAmount) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_cash_advance_loan_amount', {
      p_session_token: sessionToken,
      p_advance_id: advanceId,
      p_advance_amount: advanceAmount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the cash advance amount.')
    }
  }
}

export async function listBranchCashAdvancePayments(sessionToken, periodStart = null, periodEnd = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    const payments = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_cash_advance_payments', {
        p_session_token: sessionToken,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      payments.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: payments, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load cash advance repayments.')
    }
  }
}

export async function saveBranchCashAdvanceWeeklyDeductions(sessionToken, advanceId, payments) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_save_cash_advance_weekly_deductions', {
      p_session_token: sessionToken,
      p_advance_id: advanceId,
      p_payments: payments.map((payment) => ({
        period_start: payment.periodStart,
        period_end: payment.periodEnd,
        amount: payment.amount
      }))
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save weekly cash advance deductions.')
    }
  }
}

export async function createTafiAdminCashAdvanceLoan(sessionToken, branchId, cashAdvance) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_create_cash_advance_loan', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_employee_code: cashAdvance.employeeCode,
      p_advance_date: cashAdvance.advanceDate,
      p_advance_amount: cashAdvance.advanceAmount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the cash advance.')
    }
  }
}

export async function listTafiAdminCashAdvanceLoans(sessionToken, branchId) {
  try {
    const supabaseClient = await getSupabaseClient()
    const advances = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('tafi_admin_list_cash_advance_loans', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      advances.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: advances, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load cash advance records.')
    }
  }
}

export async function listTafiAdminCashAdvancePayments(
  sessionToken,
  branchId,
  periodStart = null,
  periodEnd = null
) {
  try {
    const supabaseClient = await getSupabaseClient()
    const payments = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('tafi_admin_list_cash_advance_payments', {
        p_session_token: sessionToken,
        p_branch_id: branchId,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      payments.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: payments, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load cash advance repayments.')
    }
  }
}

export async function saveTafiAdminCashAdvanceWeeklyDeductions(
  sessionToken,
  branchId,
  advanceId,
  payments
) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('tafi_admin_save_cash_advance_weekly_deductions', {
      p_session_token: sessionToken,
      p_branch_id: branchId,
      p_advance_id: advanceId,
      p_payments: payments.map((payment) => ({
        period_start: payment.periodStart,
        period_end: payment.periodEnd,
        amount: payment.amount
      }))
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save weekly cash advance deductions.')
    }
  }
}

export async function createBranchHdmfLoan(sessionToken, loan) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_hdmf_loan', {
      p_session_token: sessionToken,
      p_employee_code: loan.employeeCode,
      p_loan_amount: loan.loanAmount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the HDMF loan.')
    }
  }
}

export async function listBranchHdmfLoans(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_hdmf_loans', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load HDMF loans.')
    }
  }
}

export async function createBranchHdmfPayment(sessionToken, payment) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_hdmf_payment', {
      p_session_token: sessionToken,
      p_loan_id: payment.loanId,
      p_period_start: payment.periodStart,
      p_period_end: payment.periodEnd,
      p_amount: payment.amount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the HDMF repayment.')
    }
  }
}

export async function listBranchHdmfPayments(sessionToken, periodStart = null, periodEnd = null) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_hdmf_payments', {
      p_session_token: sessionToken,
      p_period_start: periodStart,
      p_period_end: periodEnd
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load HDMF repayment records.')
    }
  }
}

export async function listBranchUndertimeDeductions(sessionToken, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    const deductions = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_undertime_deductions', {
        p_session_token: sessionToken,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      deductions.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: deductions, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load undertime deductions.')
    }
  }
}

export async function saveBranchUndertimeMinutes(sessionToken, undertime) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_save_undertime_minutes', {
      p_session_token: sessionToken,
      p_employee_code: undertime.employeeCode,
      p_undertime_date: undertime.undertimeDate,
      p_minutes: undertime.minutes
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save undertime minutes.')
    }
  }
}

export async function listBranchOtherDeductions(sessionToken, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    const deductions = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_other_deductions', {
        p_session_token: sessionToken,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      deductions.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: deductions, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load other deductions.')
    }
  }
}

export async function createBranchOtherDeduction(sessionToken, deduction) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_other_deduction', {
      p_session_token: sessionToken,
      p_employee_code: deduction.employeeCode,
      p_period_start: deduction.periodStart,
      p_period_end: deduction.periodEnd,
      p_description: deduction.description,
      p_amount: deduction.amount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the other deduction.')
    }
  }
}

export async function updateBranchOtherDeduction(sessionToken, deductionId, deduction) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_update_other_deduction', {
      p_session_token: sessionToken,
      p_deduction_id: deductionId,
      p_employee_code: deduction.employeeCode,
      p_period_start: deduction.periodStart,
      p_period_end: deduction.periodEnd,
      p_description: deduction.description,
      p_amount: deduction.amount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to update the other deduction.')
    }
  }
}

export async function deleteBranchOtherDeduction(sessionToken, deductionId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_other_deduction', {
      p_session_token: sessionToken,
      p_deduction_id: deductionId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the other deduction.')
    }
  }
}

export async function listBranchPayrollAdditions(sessionToken, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    const additions = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_payroll_additions', {
        p_session_token: sessionToken,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      additions.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: additions, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load payroll additions.')
    }
  }
}

export async function saveBranchPayrollAddition(sessionToken, addition) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_save_payroll_addition', {
      p_session_token: sessionToken,
      p_employee_code: addition.employeeCode,
      p_period_start: addition.periodStart,
      p_period_end: addition.periodEnd,
      p_addition_type: addition.additionType,
      p_amount: addition.amount
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the payroll addition.')
    }
  }
}

export async function listBranchOvertimeHours(sessionToken, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_overtime_hours', {
      p_session_token: sessionToken,
      p_period_start: periodStart,
      p_period_end: periodEnd
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load daily overtime hours.')
    }
  }
}

export async function saveBranchOvertimeHours(sessionToken, overtime) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_save_overtime_hours', {
      p_session_token: sessionToken,
      p_employee_code: overtime.employeeCode,
      p_period_start: overtime.periodStart,
      p_period_end: overtime.periodEnd,
      p_daily_hours: overtime.dailyHours
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save daily overtime hours.')
    }
  }
}

export async function deleteBranchOvertimeHours(sessionToken, overtime) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_overtime_hours', {
      p_session_token: sessionToken,
      p_employee_code: overtime.employeeCode,
      p_period_start: overtime.periodStart,
      p_period_end: overtime.periodEnd
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete daily overtime hours.')
    }
  }
}

async function callFaceOvertime(rpcName, args, message) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc(rpcName, args)
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error(message) }
  }
}

// Overtime time in / time out from the face attendance
export const listBranchFaceOvertime = (sessionToken, startDate, endDate) =>
  callFaceOvertime('branch_admin_list_face_overtime', {
    p_session_token: sessionToken, p_start_date: startDate, p_end_date: endDate
  }, 'Unable to load the face attendance overtime.')

export const deleteBranchFaceOvertime = (sessionToken, overtimeId) =>
  callFaceOvertime('branch_admin_delete_face_overtime', {
    p_session_token: sessionToken, p_overtime_id: overtimeId
  }, 'Unable to delete the overtime.')

export const listTafiAdminFaceOvertime = (sessionToken, branchId, startDate, endDate) =>
  callFaceOvertime('tafi_admin_list_face_overtime', {
    p_session_token: sessionToken, p_branch_id: branchId, p_start_date: startDate, p_end_date: endDate
  }, 'Unable to load the face attendance overtime.')

export async function listBranchHolidayPay(sessionToken, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_holiday_pay', {
      p_session_token: sessionToken,
      p_period_start: periodStart,
      p_period_end: periodEnd
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load holiday pay entries.')
    }
  }
}

export async function listBranchHolidayPayRules(sessionToken, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_holiday_pay_rules', {
      p_session_token: sessionToken,
      p_period_start: periodStart,
      p_period_end: periodEnd
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load holiday pay rules.')
    }
  }
}

export async function saveBranchHolidayPay(sessionToken, holidayPay) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_save_holiday_pay', {
      p_session_token: sessionToken,
      p_period_start: holidayPay.periodStart,
      p_period_end: holidayPay.periodEnd,
      p_holiday_date: holidayPay.holidayDate,
      p_addition_type: holidayPay.additionType,
      p_percentage: holidayPay.percentage,
      p_eligible_classifications: holidayPay.eligibleClassifications
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save holiday pay.')
    }
  }
}

export async function listBranchAttendance(sessionToken, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_attendance', {
      p_session_token: sessionToken,
      p_start_date: startDate,
      p_end_date: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load attendance records.')
    }
  }
}

export async function listBranchMissingDailyInputs(sessionToken, startDate, endDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_missing_daily_inputs', {
      p_session_token: sessionToken,
      p_start_date: startDate,
      p_end_date: endDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load missing daily entries.')
    }
  }
}

export async function markBranchDateNoOperation(sessionToken, operationDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_mark_date_no_operation', {
      p_session_token: sessionToken,
      p_operation_date: operationDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to mark the branch date as closed/no operation.')
    }
  }
}

export async function getBranchAttendancePeriodControl(sessionToken, attendanceDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    const { data, error } = await supabaseClient.rpc('branch_admin_get_attendance_period_control', {
      p_session_token: sessionToken,
      p_attendance_date: attendanceDate
    })
    return { data: data?.[0] ?? null, error }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to check the attendance period lock.')
    }
  }
}

export async function requestBranchAttendancePeriodUnlock(sessionToken, attendanceDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_request_attendance_period_unlock', {
      p_session_token: sessionToken,
      p_attendance_date: attendanceDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to request an attendance period unlock.')
    }
  }
}

export async function listBranchAttendanceHistory(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const history = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_attendance_history', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      history.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: history, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load attendance history.')
    }
  }
}

export async function saveBranchWeeklyPayrollSnapshot(sessionToken, periodStart, periodEnd) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_save_weekly_payroll_snapshot', {
      p_session_token: sessionToken,
      p_period_start: periodStart,
      p_period_end: periodEnd
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the weekly payroll snapshot.')
    }
  }
}

export async function listBranchWeeklyPayrollSnapshots(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    const snapshots = []
    const pageSize = 500
    let offset = 0

    while (true) {
      const { data, error } = await supabaseClient.rpc('branch_admin_list_weekly_payroll_snapshots', {
        p_session_token: sessionToken,
        p_offset: offset,
        p_limit: pageSize
      })
      if (error) return { data: null, error }

      const page = data ?? []
      snapshots.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }

    return { data: snapshots, error: null }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load saved payroll history.')
    }
  }
}

export async function saveBranchAttendance(sessionToken, attendanceDate, records) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_save_attendance', {
      p_session_token: sessionToken,
      p_attendance_date: attendanceDate,
      p_records: records
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save attendance.')
    }
  }
}

export async function getBranchAttendanceMode(sessionToken, attendanceDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_get_attendance_mode', {
      p_session_token: sessionToken,
      p_attendance_date: attendanceDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load the attendance mode.')
    }
  }
}

export async function getBranchManualAttendanceEnabled(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_get_manual_attendance_enabled', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to verify whether manual attendance is enabled.')
    }
  }
}

export async function setBranchAttendanceMode(sessionToken, attendanceDate, mode) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_set_attendance_mode', {
      p_session_token: sessionToken,
      p_attendance_date: attendanceDate,
      p_mode: mode
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to change the attendance mode.')
    }
  }
}

export async function listBranchFaceTemplates(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_face_templates', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load enrolled face templates.')
    }
  }
}

export async function listBranchFaceEnrollments(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_face_enrollments', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load face enrollment records.')
    }
  }
}

export async function saveBranchFaceTemplate(sessionToken, employeeCode, embedding, consent) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_save_face_template', {
      p_session_token: sessionToken,
      p_employee_code: employeeCode,
      p_embedding: embedding,
      p_consent: consent
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the face enrollment.')
    }
  }
}

export async function createBranchFacialEnrollmentRequest(sessionToken, employeeCode, consent) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_create_facial_enrollment_request', {
      p_session_token: sessionToken,
      p_employee_code: employeeCode,
      p_consent: consent
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to request tablet face enrollment.')
    }
  }
}

export async function claimBranchFacialEnrollmentRequest(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_poll_facial_enrollment_request', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to check for tablet face enrollment requests.')
    }
  }
}

export async function cancelBranchFacialEnrollmentRequest(sessionToken, requestId) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_cancel_facial_enrollment_request', {
      p_session_token: sessionToken,
      p_request_id: requestId
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to cancel tablet face enrollment.')
    }
  }
}

export async function saveBranchFaceTemplateForTabletRequest(sessionToken, requestId, embedding, consent) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_save_face_template_for_request', {
      p_session_token: sessionToken,
      p_request_id: requestId,
      p_embedding: embedding,
      p_consent: consent
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the tablet face enrollment.')
    }
  }
}

export async function deleteBranchFaceTemplate(sessionToken, employeeCode) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_face_template', {
      p_session_token: sessionToken,
      p_employee_code: employeeCode
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete the face enrollment.')
    }
  }
}

export async function markBranchFacialAttendance(sessionToken, attendanceDate, employeeCode) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_mark_facial_attendance', {
      p_session_token: sessionToken,
      p_attendance_date: attendanceDate,
      p_employee_code: employeeCode
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to record facial attendance.')
    }
  }
}

export async function deleteBranchFacialPunch(sessionToken, attendanceDate, employeeCode, punchNumber) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_delete_facial_punch', {
      p_session_token: sessionToken,
      p_attendance_date: attendanceDate,
      p_employee_code: employeeCode,
      p_punch_number: punchNumber
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to delete facial attendance punches.')
    }
  }
}

export async function listBranchFacialAttendanceProgress(sessionToken, attendanceDate) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_get_facial_attendance_progress', {
      p_session_token: sessionToken,
      p_attendance_date: attendanceDate
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load facial attendance progress.')
    }
  }
}

// Each employee's usual shift for automatic attendance. Empty = guess from the first scan time.
export async function listBranchEmployeeShifts(sessionToken) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_list_employee_shifts', {
      p_session_token: sessionToken
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to load assigned shifts.')
    }
  }
}

export async function setBranchEmployeeShift(sessionToken, employeeCode, shift) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc('branch_admin_set_employee_shift', {
      p_session_token: sessionToken,
      p_employee_code: employeeCode,
      p_shift: shift || null
    })
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error('Unable to save the assigned shift.')
    }
  }
}
// ---------------------------------------------------------------------------------------------
// Tuna consumption (weekly, entered by the Branch Admin) and monthly royalty fee billing
// ---------------------------------------------------------------------------------------------

async function callRpc(rpcName, parameters, fallbackMessage) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc(rpcName, parameters)
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error(fallbackMessage) }
  }
}

export function listBranchAdminTunaProducts(sessionToken) {
  return callRpc('branch_admin_list_tuna_products', { p_session_token: sessionToken }, 'Unable to load tuna products.')
}

export function listBranchAdminTunaConsumption(sessionToken, year) {
  return callRpc('branch_admin_list_tuna_consumption', { p_session_token: sessionToken, p_year: year }, 'Unable to load tuna consumption.')
}

// items: [{ product_id, quantity_kg }] — replaces the whole day
export function saveBranchAdminTunaConsumptionDay(sessionToken, date, items) {
  return callRpc('branch_admin_save_tuna_consumption_day', {
    p_session_token: sessionToken,
    p_date: date,
    p_items: items
  }, 'Unable to save tuna consumption.')
}

export function listFinanceTunaProducts(sessionToken) {
  return callRpc('tafi_admin_list_tuna_products', { p_session_token: sessionToken }, 'Unable to load the tuna price list.')
}

export function saveFinanceTunaProduct(sessionToken, product) {
  return callRpc('tafi_admin_save_tuna_product', {
    p_session_token: sessionToken,
    p_product_id: product.id ?? null,
    p_name: product.name,
    p_price_per_kg: product.price_per_kg,
    p_sort_order: product.sort_order ?? null,
    p_is_active: product.is_active ?? true
  }, 'Unable to save the tuna product.')
}

export function listFinanceTunaConsumption(sessionToken, year) {
  return callRpc('tafi_admin_list_tuna_consumption', { p_session_token: sessionToken, p_year: year }, 'Unable to load tuna consumption.')
}

export function listFinanceRoyaltyFeeBillings(sessionToken, year) {
  return callRpc('tafi_admin_list_royalty_fee_billings', { p_session_token: sessionToken, p_year: year }, 'Unable to load royalty fee billings.')
}

export function saveFinanceRoyaltyFeeBilling(sessionToken, billing) {
  return callRpc('tafi_admin_save_royalty_fee_billing', {
    p_session_token: sessionToken,
    p_branch_id: billing.branch_id,
    p_billing_month: `${billing.month_key}-01`,
    p_subtotal: billing.subtotal,
    p_royalty_rate: billing.royalty_rate,
    p_check_no: trimmedOrNull(billing.check_no),
    p_check_ref_no: trimmedOrNull(billing.check_ref_no),
    p_check_status: billing.check_status || 'pending',
    p_check_remarks: trimmedOrNull(billing.check_remarks),
    p_cash_check_no: trimmedOrNull(billing.cash_check_no),
    p_cash_ref_no: trimmedOrNull(billing.cash_ref_no),
    p_cash_status: billing.cash_status || 'pending',
    p_cash_remarks: trimmedOrNull(billing.cash_remarks),
    p_notes: trimmedOrNull(billing.notes)
  }, 'Unable to save the royalty fee billing.')
}

export function deleteFinanceRoyaltyFeeBilling(sessionToken, billingId) {
  return callRpc('tafi_admin_delete_royalty_fee_billing', { p_session_token: sessionToken, p_billing_id: billingId }, 'Unable to delete the royalty fee billing.')
}

// Branch stock in (received from TAFI) and stock out (daily consumption), with prices
export function listBranchAdminStockMovements(sessionToken, from, to) {
  return callRpc('branch_admin_list_stock_movements', { p_session_token: sessionToken, p_from: from, p_to: to }, 'Unable to load branch stock records.')
}

export function listFinanceBranchStockMovements(sessionToken, branchId, from, to) {
  return callRpc('tafi_admin_list_branch_stock_movements', { p_session_token: sessionToken, p_branch_id: branchId || null, p_from: from, p_to: to }, 'Unable to load branch stock records.')
}

// Payroll frequency (weekly or semi-monthly) and TAFI Admin payroll corrections.
const callPayrollRpc = async (functionName, params, fallbackMessage) => {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc(functionName, params)
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error : new Error(fallbackMessage)
    }
  }
}

export const listTafiAdminBranchPayrollSettings = (sessionToken) => callPayrollRpc(
  'tafi_admin_list_branch_payroll_settings',
  { p_session_token: sessionToken },
  'Unable to load branch payroll settings.'
)

export const listGuestBranchPayrollSettings = (sessionToken) => callPayrollRpc(
  'guest_list_branch_payroll_settings',
  { p_session_token: sessionToken },
  'Unable to load branch payroll settings.'
)

export const getBranchAdminPayrollFrequency = (sessionToken) => callPayrollRpc(
  'branch_admin_get_payroll_frequency',
  { p_session_token: sessionToken },
  'Unable to load the branch payroll frequency.'
)

export const setTafiAdminBranchPayrollFrequency = (sessionToken, branchId, payrollFrequency) => callPayrollRpc(
  'tafi_admin_set_branch_payroll_frequency',
  { p_session_token: sessionToken, p_branch_id: branchId, p_payroll_frequency: payrollFrequency },
  'Unable to save the branch payroll frequency.'
)

export const getBranchAdminContributionPeriodRangeEnabled = (sessionToken, periodStart, periodEnd) => callPayrollRpc(
  'branch_admin_is_contribution_period_range_enabled',
  { p_session_token: sessionToken, p_period_start: periodStart, p_period_end: periodEnd },
  'Unable to check the contribution schedule.'
)

export const updateTafiAdminOtherDeduction = (sessionToken, branchId, deductionId, deduction) => callPayrollRpc(
  'tafi_admin_update_other_deduction',
  {
    p_session_token: sessionToken,
    p_branch_id: branchId,
    p_deduction_id: deductionId,
    p_employee_code: deduction.employeeCode,
    p_period_start: deduction.periodStart,
    p_period_end: deduction.periodEnd,
    p_description: deduction.description,
    p_amount: deduction.amount
  },
  'Unable to update the other deduction.'
)

export const deleteTafiAdminOtherDeduction = (sessionToken, branchId, deductionId) => callPayrollRpc(
  'tafi_admin_delete_other_deduction',
  { p_session_token: sessionToken, p_branch_id: branchId, p_deduction_id: deductionId },
  'Unable to delete the other deduction.'
)

export const updateTafiAdminCashAdvanceLoan = (sessionToken, branchId, advanceId, advance) => callPayrollRpc(
  'tafi_admin_update_cash_advance_loan',
  {
    p_session_token: sessionToken,
    p_branch_id: branchId,
    p_advance_id: advanceId,
    p_advance_date: advance.advanceDate,
    p_advance_amount: advance.advanceAmount
  },
  'Unable to update the cash advance.'
)

export const deleteTafiAdminCashAdvanceLoan = (sessionToken, branchId, advanceId) => callPayrollRpc(
  'tafi_admin_delete_cash_advance_loan',
  { p_session_token: sessionToken, p_branch_id: branchId, p_advance_id: advanceId },
  'Unable to delete the cash advance.'
)

export const deleteTafiAdminHdmfPayment = (sessionToken, branchId, paymentId) => callPayrollRpc(
  'tafi_admin_delete_hdmf_payment',
  { p_session_token: sessionToken, p_branch_id: branchId, p_payment_id: paymentId },
  'Unable to delete the HDMF repayment.'
)

export const deleteTafiAdminHdmfLoan = (sessionToken, branchId, loanId) => callPayrollRpc(
  'tafi_admin_delete_hdmf_loan',
  { p_session_token: sessionToken, p_branch_id: branchId, p_loan_id: loanId },
  'Unable to delete the HDMF loan.'
)

export const deleteTafiAdminUndertimeRecord = (sessionToken, branchId, deductionId) => callPayrollRpc(
  'tafi_admin_delete_undertime_record',
  { p_session_token: sessionToken, p_branch_id: branchId, p_deduction_id: deductionId },
  'Unable to delete the undertime record.'
)

export const deleteTafiAdminOvertimeHours = (sessionToken, branchId, overtime) => callPayrollRpc(
  'tafi_admin_delete_other_overtime_hours',
  {
    p_session_token: sessionToken,
    p_branch_id: branchId,
    p_employee_code: overtime.employeeCode,
    p_period_start: overtime.periodStart,
    p_period_end: overtime.periodEnd
  },
  'Unable to delete the overtime hours.'
)

export const getTafiAdminContributionSchedule = (sessionToken, monthStart) => callPayrollRpc(
  'tafi_admin_get_contribution_schedule',
  { p_session_token: sessionToken, p_month_start: monthStart },
  'Unable to load the contribution schedule.'
)

export const saveTafiAdminSemiMonthlyContributionSchedule = (sessionToken, monthStart, enabledPeriodStarts) => callPayrollRpc(
  'tafi_admin_save_semi_monthly_contribution_schedule',
  { p_session_token: sessionToken, p_month_start: monthStart, p_enabled_period_starts: enabledPeriodStarts },
  'Unable to save the semi-monthly contribution schedule.'
)

// Royalty fee billing receipt images (TAFI Admin and Accountant).
export function uploadFinanceRoyaltyFeeReceipt(sessionToken, receipt) {
  return callRpc('tafi_admin_upload_royalty_fee_receipt', {
    p_session_token: sessionToken,
    p_billing_id: receipt.billingId,
    p_payment_part: receipt.paymentPart,
    p_file_name: receipt.fileName,
    p_content_type: receipt.contentType,
    p_file_base64: receipt.fileBase64
  }, 'Unable to upload the receipt image.')
}

export function listFinanceRoyaltyFeeReceipts(sessionToken, billingId) {
  return callRpc('tafi_admin_list_royalty_fee_receipts', { p_session_token: sessionToken, p_billing_id: billingId }, 'Unable to load the receipts.')
}

export function countFinanceRoyaltyFeeReceipts(sessionToken, year) {
  return callRpc('tafi_admin_count_royalty_fee_receipts', { p_session_token: sessionToken, p_year: year }, 'Unable to load receipt counts.')
}

export function getFinanceRoyaltyFeeReceipt(sessionToken, receiptId) {
  return callRpc('tafi_admin_get_royalty_fee_receipt', { p_session_token: sessionToken, p_receipt_id: receiptId }, 'Unable to load the receipt image.')
}

export function deleteFinanceRoyaltyFeeReceipt(sessionToken, receiptId) {
  return callRpc('tafi_admin_delete_royalty_fee_receipt', { p_session_token: sessionToken, p_receipt_id: receiptId }, 'Unable to delete the receipt.')
}

// ---- TAFI stock batches (FIFO) and the batch stock card (migration 20261222120000) ----------

async function callTafiStockRpc(fn, args, fallbackMessage) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc(fn, args)
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error(fallbackMessage) }
  }
}

export function receiveTafiAdminStock(sessionToken, { barcode, quantity, unitCost, reference, note, stockInventoryId }) {
  return callTafiStockRpc('tafi_admin_receive_stock', {
    p_session_token: sessionToken,
    p_barcode: barcode,
    p_quantity: quantity,
    p_unit_cost: unitCost,
    p_reference: reference || null,
    p_note: note || null,
    p_stock_inventory_id: stockInventoryId || null,
  }, 'Unable to receive the stock.')
}

// A delivered HOITF: add an item that went out with the delivery but was not on the form.
// Takes it out of TAFI stock (oldest batch first) and adds it to the branch's inventory.
export function addTafiAdminHoitfDeliveredItem(sessionToken, { preparationId, barcode, quantity, note }) {
  return callTafiStockRpc('tafi_admin_add_hoitf_delivered_item', {
    p_session_token: sessionToken,
    p_preparation_id: preparationId,
    p_barcode: barcode,
    p_quantity: quantity,
    p_note: note || null,
  }, 'Unable to add the item to the HOITF.')
}

// A delivered HOITF for items given to a branch that sent no request. Returns its number.
export function createTafiAdminHoitfWithoutRequest(sessionToken, { id, branchId, items, note }) {
  return callTafiStockRpc('tafi_admin_create_hoitf_without_request', {
    p_session_token: sessionToken,
    p_id: id,
    p_branch_id: branchId,
    p_items: items,
    p_note: note || null,
  }, 'Unable to save the HOITF.')
}

// Undo an added line: stock goes back to TAFI and off the branch's inventory.
export function removeTafiAdminHoitfAddedItem(sessionToken, itemId) {
  return callTafiStockRpc('tafi_admin_remove_hoitf_added_item', {
    p_session_token: sessionToken,
    p_item_id: itemId,
  }, 'Unable to remove the line from the HOITF.')
}

// Receipt photos of received stock (TAFI Admin saves, the Accountant can see them).
export function saveReceiptPhoto(sessionToken, photoId, contentType, fileBase64) {
  return callTafiStockRpc('tafi_admin_save_receipt_photo', {
    p_session_token: sessionToken, p_photo_id: photoId, p_content_type: contentType, p_file_base64: fileBase64,
  }, 'Unable to save the receipt photo.')
}
export function linkReceiptPhotos(sessionToken, batchId, photoIds) {
  return callTafiStockRpc('tafi_admin_link_receipt_photos', {
    p_session_token: sessionToken, p_batch_id: batchId, p_photo_ids: photoIds,
  }, 'Unable to add the receipt photo to the batch.')
}
export function unlinkReceiptPhoto(sessionToken, batchId, photoId) {
  return callTafiStockRpc('tafi_admin_unlink_receipt_photo', {
    p_session_token: sessionToken, p_batch_id: batchId, p_photo_id: photoId,
  }, 'Unable to remove the receipt photo.')
}
export function listReceiptPhotos(sessionToken) {
  return callTafiStockRpc('office_list_receipt_photos', { p_session_token: sessionToken }, 'Unable to load the receipt photos.')
}
export function getReceiptPhoto(sessionToken, photoId) {
  return callTafiStockRpc('office_get_receipt_photo', { p_session_token: sessionToken, p_photo_id: photoId }, 'Unable to open the receipt photo.')
}

export function listTafiAdminStockBatches(sessionToken, includeEmpty = true) {
  return callTafiStockRpc('tafi_admin_list_stock_batches', {
    p_session_token: sessionToken, p_include_empty: includeEmpty,
  }, 'Unable to load the stock batches.')
}

export function listAccountantStockBatches(sessionToken, includeEmpty = true) {
  return callTafiStockRpc('accountant_list_stock_batches', {
    p_session_token: sessionToken, p_include_empty: includeEmpty,
  }, 'Unable to load the stock batches.')
}

export function setAccountantStockBatchCost(sessionToken, batchId, unitCost) {
  return callTafiStockRpc('accountant_set_stock_batch_cost', {
    p_session_token: sessionToken, p_batch_id: batchId, p_unit_cost: unitCost,
  }, 'Unable to save the batch price.')
}

export function setTafiAdminStockBatchCost(sessionToken, batchId, unitCost) {
  return callTafiStockRpc('tafi_admin_set_stock_batch_cost', {
    p_session_token: sessionToken, p_batch_id: batchId, p_unit_cost: unitCost,
  }, 'Unable to save the batch price.')
}

export function updateTafiAdminStockBatchDetails(sessionToken, batchId, reference, note) {
  return callTafiStockRpc('tafi_admin_update_stock_batch_details', {
    p_session_token: sessionToken, p_batch_id: batchId, p_reference: reference, p_note: note,
  }, 'Unable to save the batch details.')
}

export function listTafiAdminStockCardItems(sessionToken) {
  return callTafiStockRpc('tafi_admin_list_stock_card_items', { p_session_token: sessionToken }, 'Unable to load the stock card items.')
}

export function listTafiAdminStockCard(sessionToken, stockNo) {
  return callTafiStockRpc('tafi_admin_list_stock_card', { p_session_token: sessionToken, p_stock_no: stockNo }, 'Unable to load the stock card.')
}

export function listAccountantTafiStockCardItems(sessionToken) {
  return callTafiStockRpc('accountant_list_tafi_stock_card_items', { p_session_token: sessionToken }, 'Unable to load the stock card items.')
}

export function listAccountantTafiStockCard(sessionToken, stockNo) {
  return callTafiStockRpc('accountant_list_tafi_stock_card', { p_session_token: sessionToken, p_stock_no: stockNo }, 'Unable to load the stock card.')
}

// Accountant: Reference / Description of one stock card line ('in' batch or 'out' movement).
// Empty text = back to the automatic text.
export function updateAccountantStockCardEntry(sessionToken, entryType, entryId, reference, description) {
  return callTafiStockRpc('accountant_update_stock_card_entry', {
    p_session_token: sessionToken,
    p_entry_type: entryType,
    p_entry_id: entryId,
    p_reference: reference || null,
    p_description: description || null,
  }, 'Unable to save the stock card line.')
}

// Stock count forms (migration 20261222210000): TAFI sends, the branch counts, TAFI applies.
async function callStockCountRpc(name, params, fallbackMessage) {
  try {
    const supabaseClient = await getSupabaseClient()
    return await supabaseClient.rpc(name, params)
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error(fallbackMessage) }
  }
}

export const sendTafiAdminStockCount = (sessionToken, { branchIds, stockInventoryIds, title, note, dueDate }) => callStockCountRpc(
  'tafi_admin_send_stock_count',
  {
    p_session_token: sessionToken,
    p_branch_ids: branchIds,
    p_stock_inventory_ids: stockInventoryIds,
    p_title: title,
    p_note: note ?? '',
    p_due_date: dueDate || null
  },
  'Unable to send the stock count form.'
)

export const listTafiAdminStockCounts = (sessionToken) => callStockCountRpc(
  'tafi_admin_list_stock_counts', { p_session_token: sessionToken }, 'Unable to load the stock count forms.'
)

export const listTafiAdminStockCountItems = (sessionToken, countId) => callStockCountRpc(
  'tafi_admin_list_stock_count_items', { p_session_token: sessionToken, p_count_id: countId }, 'Unable to load the stock count.'
)

export const applyTafiAdminStockCount = (sessionToken, countId) => callStockCountRpc(
  'tafi_admin_apply_stock_count', { p_session_token: sessionToken, p_count_id: countId }, 'Unable to apply the stock count.'
)

export const updateTafiAdminStockCountStatus = (sessionToken, countId, action, note = '') => callStockCountRpc(
  'tafi_admin_update_stock_count_status',
  { p_session_token: sessionToken, p_count_id: countId, p_action: action, p_note: note },
  'Unable to update the stock count.'
)

export const listBranchStockCounts = (sessionToken) => callStockCountRpc(
  'branch_admin_list_stock_counts', { p_session_token: sessionToken }, 'Unable to load the stock count forms.'
)

export const listBranchStockCountItems = (sessionToken, countId) => callStockCountRpc(
  'branch_admin_list_stock_count_items', { p_session_token: sessionToken, p_count_id: countId }, 'Unable to load the stock count form.'
)

export const saveBranchStockCount = (sessionToken, countId, items, submit = false) => callStockCountRpc(
  'branch_admin_save_stock_count',
  { p_session_token: sessionToken, p_count_id: countId, p_items: items, p_submit: submit },
  'Unable to save the stock count.'
)
