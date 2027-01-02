import { supabase } from './client'

// Super Admin control center. Every call is authorized in the database from the signed-in
// Supabase Auth user; no password or token is sent from the browser.
async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

export const controlApi = {
  overview: () => call('sa_overview'),
  // A TAFI Admin session of the Super Admin's own, for the TAFI pages: { session_token, expires_at }.
  openTafiSession: () => call('sa_open_tafi_session', { p_user_agent: navigator.userAgent }),
  // The branch's own Request Stock page (migration 20261228250000_super_admin_branch_request_stock).
  openBranchStockSession: (branchId) => call('sa_open_branch_stock_session', { p_branch_id: branchId, p_user_agent: navigator.userAgent }),
  listAccounts: () => call('sa_list_accounts'),
  createAccount: ({ role, fullName, email, password, branchId, employeeId }) =>
    call('sa_create_account', {
      p_role: role, p_full_name: fullName, p_email: email, p_password: password,
      p_branch_id: role === 'employee' ? null : branchId || null,
      p_employee_id: ['employee', 'store_manager', 'branch_admin', 'tafi_admin', 'accountant', 'super_admin'].includes(role) ? employeeId || null : null,
    }),
  listEmployees: () => call('sa_list_employees'),
  linkEmployee: (userId, employeeId) => call('sa_link_account_employee', { p_user: userId, p_employee_id: employeeId }),
  updateAccount: ({ userId, fullName, email, branchId }) =>
    call('sa_update_account', { p_user: userId, p_full_name: fullName, p_email: email, p_branch_id: branchId || null }),
  setActive: (userId, active) => call('sa_set_account_active', { p_user: userId, p_active: active }),
  resetPassword: (userId, password) => call('sa_reset_password', { p_user: userId, p_new_password: password }),
  revokeSessions: (userId) => call('sa_revoke_sessions', { p_user: userId }),
  deleteAccount: (userId) => call('sa_delete_account', { p_user: userId }),
  listSessions: () => call('sa_list_sessions'),
  listBranches: () => call('sa_list_branches'),
  createLoginCodes: (userIds, minutes) => call('sa_create_login_codes', { p_user_ids: userIds, p_valid_minutes: minutes }),
  listLoginCodes: () => call('sa_list_login_codes'),
  revokeLoginCodes: (userId) => call('sa_revoke_login_codes', { p_user: userId }),
  setLoginCodeOn: (userId, on) => call('sa_set_login_code_on', { p_user: userId, p_on: on }),
  saveBranch: ({ branchId, name, location }) =>
    call('sa_save_branch', { p_branch_id: branchId || null, p_name: name, p_location: location }),
  auditLog: (limit = 300) => call('sa_audit_log', { p_limit: limit }),
  phoneAttendance: () => call('sa_list_phone_face_attendance'),
  savePhoneAttendance: ({ branchId, enabled, startTime, endTime }) =>
    call('sa_save_phone_face_attendance', { p_branch_id: branchId, p_enabled: enabled, p_start_time: startTime, p_end_time: endTime }),
  storeWifi: () => call('sa_list_store_wifi'),
  saveStoreWifiRule: ({ branchId, required, followTablet }) =>
    call('sa_save_store_wifi_rule', { p_branch_id: branchId, p_required: required, p_follow_tablet: followTablet }),
  // network null = the connection this device is on now
  setStoreWifi: ({ branchId, network, accept }) =>
    call('sa_set_store_wifi', { p_branch_id: branchId, p_network: network ?? null, p_accept: accept }),
  workspaceHiddenPages: () => call('sa_list_workspace_hidden_pages'),
  inventoryItems: () => call('sa_list_inventory_items'),
  updateInventoryItem: ({ inventoryId, stockNo, category, itemDescription, unitOfMeasure, supplier, isVisibleToBranches, isRequestable }) =>
    call('sa_update_inventory_item', {
      p_inventory_id: inventoryId, p_stock_no: stockNo, p_category: category, p_item_description: itemDescription,
      p_unit_of_measure: unitOfMeasure, p_supplier: supplier, p_is_visible_to_branches: isVisibleToBranches,
      p_is_requestable: isRequestable,
    }),
  updateTafiStockLevels: (stockInventoryId, manualAvailable, reOrderLevel) =>
    call('sa_update_tafi_stock_levels', { p_stock_inventory_id: stockInventoryId, p_manual_available: manualAvailable, p_re_order_level: reOrderLevel }),
  tafiBarcodes: () => call('sa_list_tafi_barcodes'),
  setTafiBarcodeCount: (barcode, count) => call('sa_set_tafi_barcode_count', { p_barcode: barcode, p_count: count }),
  checkTafiBarcodeDelete: (barcode) => call('sa_check_tafi_barcode_delete', { p_barcode: barcode }),
  deleteTafiBarcode: (barcode, count) => call('sa_delete_tafi_barcode', { p_barcode: barcode, p_count: count }),
  tafiStockBatches: (barcode) => call('sa_list_tafi_stock_batches', { p_barcode: barcode }),
  updateTafiStockBatch: (batchId, unitCost, reference, note) =>
    call('sa_update_tafi_stock_batch', { p_batch_id: batchId, p_unit_cost: unitCost, p_reference: reference, p_note: note }),
  branchInventory: () => call('sa_list_branch_inventory'),
  updateBranchInventory: ({ branchInventoryId, available, reOrderLevel, stockNo, category, itemDescription, unitOfMeasure }) =>
    call('sa_update_branch_inventory', {
      p_branch_inventory_id: branchInventoryId, p_available: available, p_re_order_level: reOrderLevel,
      p_local_stock_no: stockNo ?? null, p_local_category: category ?? null,
      p_local_item_description: itemDescription ?? null, p_local_unit_of_measure: unitOfMeasure ?? null,
    }),
  setWorkspacePagesHidden: (workspace, pageNames, hidden) =>
    call('sa_set_workspace_pages_hidden', { p_workspace: workspace, p_page_names: pageNames, p_hidden: hidden }),
  managerFaceEnroll: () => call('sa_list_manager_face_enroll'),
  saveManagerFaceEnroll: (branchIds, enabled) => call('sa_save_manager_face_enroll', { p_branch_ids: branchIds, p_enabled: enabled }),
  branchShifts: () => call('sa_list_branch_shifts'),
  saveBranchShift: ({ branchId, oldCode, firstStart, firstEnd, secondStart, secondEnd }) =>
    call('sa_save_branch_shift', {
      p_branch_id: branchId, p_old_code: oldCode || null, p_first_start: firstStart, p_first_end: firstEnd,
      p_second_start: secondStart || null, p_second_end: secondEnd || null,
    }),
  removeBranchShift: (branchId, code) => call('sa_remove_branch_shift', { p_branch_id: branchId, p_code: code }),
  copyBranchShifts: (fromBranchId) => call('sa_copy_branch_shifts', { p_from_branch_id: fromBranchId }),
  employeeShifts: () => call('sa_list_employee_shifts'),
  setEmployeeShift: (employeeIds, shift) => call('sa_set_employee_shift', { p_employee_ids: employeeIds, p_shift: shift || null }),
  shiftLocks: () => call('sa_list_shift_locks'),
  setShiftLock: (branchId, hours) => call('sa_set_shift_lock', { p_branch_id: branchId, p_hours: hours }),
  denyShiftUnlock: (requestId) => call('sa_deny_shift_unlock', { p_request_id: requestId }),
  scanRules: () => call('get_attendance_scan_rules'),
  saveScanRules: ({ inOpens, inCloses, outOpens, breakOutCloses, lastOutUntil }) =>
    call('sa_save_attendance_scan_rules', {
      p_in_opens_minutes: inOpens, p_in_closes_minutes: inCloses, p_out_opens_minutes: outOpens,
      p_break_out_closes_minutes: breakOutCloses, p_last_out_until: lastOutUntil,
    }),
  overtimeScans: (date, branchId) => call('sa_list_face_overtime', { p_date: date, p_branch_id: branchId || null }),
  deleteOvertime: (overtimeId) => call('sa_delete_face_overtime', { p_overtime_id: overtimeId }),
  attendanceScans: (date, branchId) => call('sa_list_attendance_scans', { p_date: date, p_branch_id: branchId || null }),
  faceEnrollment: (branchId) => call('sa_list_face_enrollment', { p_branch_id: branchId }),
  enrolledFaces: (branchId) => call('sa_list_enrolled_faces', { p_branch_id: branchId }),
  cameraPhotos: ({ branchId = null, dateFrom = null, dateTo = null, before = null, limit = 60 } = {}) =>
    call('sa_list_camera_photos', { p_branch_id: branchId, p_date_from: dateFrom, p_date_to: dateTo, p_before: before, p_limit: limit }),
  getCameraPhoto: (photoId) => call('sa_get_camera_photo', { p_photo_id: photoId }),
  deleteCameraPhoto: (photoId) => call('sa_delete_camera_photo', { p_photo_id: photoId }),
  tabletEnrollmentStatus: (branchId) => call('sa_tablet_enrollment_status', { p_branch_id: branchId }),
  requestFaceEnrollment: (branchId, employeeCode, consent, slot) =>
    call('sa_create_facial_enrollment_request', { p_branch_id: branchId, p_employee_code: employeeCode, p_consent: consent, p_profile_slot: slot }),
  deleteFaceEnrollment: (branchId, employeeCode, slot) =>
    call('sa_delete_face_enrollment', { p_branch_id: branchId, p_employee_code: employeeCode, p_profile_slot: slot }),
  cancelFaceEnrollment: (requestId) => call('sa_cancel_facial_enrollment_request', { p_request_id: requestId }),
  changeDeliveryDate: (preparationId, date) => call('sa_change_delivery_date', { p_preparation_id: preparationId, p_date: date }),
  changeStockReceivedDate: (batchIds, date) => call('sa_change_stock_received_date', { p_batch_ids: batchIds, p_date: date }),
  dayShift: (branchId, date, employeeCode) =>
    call('sa_get_day_shift', { p_branch_id: branchId, p_attendance_date: date, p_employee_code: employeeCode }),
  changeDayShift: ({ branchId, date, employeeCode, shift, makeUsual }) =>
    call('sa_change_day_shift', { p_branch_id: branchId, p_attendance_date: date, p_employee_code: employeeCode, p_shift: shift, p_make_usual: makeUsual }),
  timeOutEmployee: ({ branchId, date, employeeCode, time, reason }) =>
    call('sa_time_out_employee', { p_branch_id: branchId, p_attendance_date: date, p_employee_code: employeeCode, p_time: time, p_reason: reason }),
  deleteFacialPunch: (branchId, date, employeeCode, punchNumber) =>
    call('sa_delete_facial_punch', { p_branch_id: branchId, p_attendance_date: date, p_employee_code: employeeCode, p_punch_number: punchNumber }),
}

// Strong random password that meets the server rule (10+ chars, letters and numbers).
export function generatePassword(length = 14) {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz'
  const digits = '23456789'
  const symbols = '!@#$%*?'
  const all = letters + digits + symbols
  const pick = (set) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length]
  const chars = [pick(letters), pick(letters.toLowerCase()), pick(digits), pick(symbols)]
  while (chars.length < length) chars.push(pick(all))
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

export function passwordProblem(password) {
  if (!password || password.length < 10) return 'At least 10 characters.'
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'Include both letters and numbers.'
  return ''
}
