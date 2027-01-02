import { useEffect, useRef } from 'react'
import { supabase } from './client'

/*
  Live updates. The database sends a "this table changed" signal on the private Realtime channel
  'app-changes' (migration 20261218270000_live_updates). Screens say which tables they show, and
  quietly reload their own data when one of those changes. The signal carries no data.

  Phones pause the connection while an app is in the background, so coming back to the app (or a
  reconnect) also reloads every live screen once, in case a change was missed meanwhile.
*/

export const LIVE = {
  cashAdvances: 'employee_app_cash_advance_request',
  leaves: 'branch_employee_leave_request',
  announcements: 'tafi_connect_announcement',
  memos: 'tafi_memo',
  inventoryLog: 'branch_inventory_daily_log',
  attendance: 'employee_attendance',
  faceScans: 'branch_facial_attendance_punch',
  overtime: 'branch_facial_overtime',
  timeRequests: 'attendance_time_request',
  shiftLock: 'branch_shift_lock',
  shiftUnlockRequests: 'branch_shift_unlock_request',
  orderSlips: 'branch_order_slip_photo',
  orderSlipReadings: 'branch_order_slip_reading',
  employeePhotos: 'employee_profile_photo',
  faceTemplates: 'branch_employee_face_template',
  managerFaceEnroll: 'manager_face_enroll_setting',
  cameraPhotos: 'app_camera_photo',
  hrFiles: 'hr_file',
}

const EVERYTHING = '*'
const listeners = new Set()
let channel = null
let closeTimer = null
let hadConnection = false
let visibilityHooked = false

const notify = (table) => listeners.forEach((listener) => listener(table))

function onVisible() {
  if (document.visibilityState === 'visible') notify(EVERYTHING)
}

function openChannel() {
  window.clearTimeout(closeTimer)
  if (channel) return
  channel = supabase.channel('app-changes', { config: { private: true } })
  channel.on('broadcast', { event: 'change' }, ({ payload }) => notify(payload?.table))
  supabase.realtime.setAuth().catch(() => {}).finally(() => {
    channel?.subscribe((status) => {
      if (status !== 'SUBSCRIBED') return
      // A reconnect may have missed changes: catch up once.
      if (hadConnection) notify(EVERYTHING)
      hadConnection = true
    })
  })
  if (!visibilityHooked) {
    document.addEventListener('visibilitychange', onVisible)
    visibilityHooked = true
  }
}

// Leave the channel a little after the last live screen closes (not on every tab switch).
function closeChannelSoon() {
  window.clearTimeout(closeTimer)
  closeTimer = window.setTimeout(() => {
    if (listeners.size || !channel) return
    supabase.removeChannel(channel)
    channel = null
    hadConnection = false
  }, 30000)
}

function subscribe(listener) {
  listeners.add(listener)
  openChannel()
  return () => {
    listeners.delete(listener)
    if (!listeners.size) closeChannelSoon()
  }
}

// Calls onChange (debounced) when any of the tables changes. Pass no tables to turn it off.
export function useLiveRefresh(tables, onChange, delay = 600) {
  const callback = useRef(onChange)
  useEffect(() => {
    callback.current = onChange
  })
  const key = (tables ?? []).filter(Boolean).join(',')

  useEffect(() => {
    if (!key) return undefined
    const wanted = new Set(key.split(','))
    let timer = null
    const unsubscribe = subscribe((table) => {
      if (table !== EVERYTHING && !wanted.has(table)) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => callback.current?.(), delay)
    })
    return () => {
      window.clearTimeout(timer)
      unsubscribe()
    }
  }, [key, delay])
}
