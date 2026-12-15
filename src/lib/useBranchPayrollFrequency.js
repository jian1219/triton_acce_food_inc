import { useEffect, useState } from 'react'
import { getBranchAdminPayrollFrequency } from './supabase'
import { normalizePayrollFrequency } from './payrollPeriods'

const weeklyWithoutSession = { frequency: 'weekly', status: 'ready', error: '' }

// The signed-in Branch Admin's payroll frequency ('weekly' or 'semi_monthly'), set by TAFI Admin.
// Without a session token it reports weekly, so a caller can opt out by passing null.
export function useBranchPayrollFrequency(sessionToken) {
  const [loaded, setLoaded] = useState({ token: null, frequency: 'weekly', status: 'loading', error: '' })

  useEffect(() => {
    if (!sessionToken) return undefined
    let isCurrent = true

    getBranchAdminPayrollFrequency(sessionToken).then(({ data, error }) => {
      if (!isCurrent) return
      setLoaded(error
        ? { token: sessionToken, frequency: 'weekly', status: 'error', error: error.message }
        : { token: sessionToken, frequency: normalizePayrollFrequency(data), status: 'ready', error: '' })
    })
    return () => {
      isCurrent = false
    }
  }, [sessionToken])

  if (!sessionToken) return weeklyWithoutSession
  if (loaded.token !== sessionToken) return { frequency: 'weekly', status: 'loading', error: '' }
  return loaded
}
