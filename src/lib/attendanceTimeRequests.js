import { useCallback, useEffect, useState } from 'react'
import { supabase } from './client'
import { LIVE, useLiveRefresh } from './liveUpdates'

// Time requests: the Branch Admin types the time an employee was really in the store when a scan was
// missed or late, and the TAFI Admin accepts or rejects it. Migration 20270102190000_attendance_time_requests.

const call = async (name, args) => {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw error
  return data
}

export const timeRequestApi = {
  branchList: (sessionToken) => call('branch_admin_list_attendance_time', { p_session_token: sessionToken }),
  branchDay: (sessionToken, employeeCode, date) => call('branch_admin_get_attendance_day', { p_session_token: sessionToken, p_employee_code: employeeCode, p_date: date }),
  // times: ['08:55', '', '', ''] = first time in, first time out, second time in, second time out
  branchSend: (sessionToken, { employeeCode, date, shift, times, reason }) => call('branch_admin_request_attendance_time', {
    p_session_token: sessionToken, p_employee_code: employeeCode, p_date: date, p_reason: reason, p_shift: shift || null,
    p_in_1: times[0] || null, p_out_1: times[1] || null, p_in_2: times[2] || null, p_out_2: times[3] || null,
  }),
  branchCancel: (sessionToken, requestId) => call('branch_admin_cancel_attendance_time', { p_session_token: sessionToken, p_request_id: requestId }),
  tafiList: (sessionToken) => call('tafi_admin_list_attendance_time', { p_session_token: sessionToken }),
  tafiDecide: (sessionToken, requestId, accept, note) => call('tafi_admin_decide_attendance_time', {
    p_session_token: sessionToken, p_request_id: requestId, p_accept: accept, p_note: note || null,
  }),
}

// Requests that stay up to date. load: timeRequestApi.branchList or timeRequestApi.tafiList.
export function useTimeRequests(load, sessionToken) {
  const [state, setState] = useState({ rows: null, error: '' })
  const reload = useCallback(async () => {
    if (!sessionToken) return
    try {
      const rows = await load(sessionToken)
      setState({ rows: rows ?? [], error: '' })
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }))
    }
  }, [load, sessionToken])
  useEffect(() => {
    const timer = window.setTimeout(reload, 0)
    return () => window.clearTimeout(timer)
  }, [reload])
  useLiveRefresh(sessionToken ? [LIVE.timeRequests, LIVE.faceScans] : null, reload)
  return { ...state, reload }
}

export const scanTime = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).format(new Date(value))
// '08:55:00' -> '8:55 AM'
export const clockTime = (value) => new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' }).format(new Date(`2000-01-01T${value.slice(0, 5)}:00Z`))
export const requestDay = (date) => new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`))

// Names of a day's scans: a shift with one part has two, a shift with a break has four.
export const scanLabels = (shift) => (shift && !shift.includes('|') ? ['Time in', 'Time out'] : ['Shift 1 IN', 'Shift 1 OUT', 'Shift 2 IN', 'Shift 2 OUT'])
