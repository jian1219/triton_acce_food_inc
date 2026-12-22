import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

const MAX_TIMER_MS = 24 * 60 * 60 * 1000

export default function useRoleSessionExpiry(session, loginPath, storageKey) {
  const navigate = useNavigate()
  const sessionToken = session?.session_token
  const sessionExpiresAt = session?.session_expires_at
  const expiresAt = typeof sessionExpiresAt === 'string'
    ? Date.parse(sessionExpiresAt)
    : Number.NaN
  const hasSession = Boolean(sessionToken && Number.isFinite(expiresAt))

  useEffect(() => {
    const redirectToLogin = () => {
      if (storageKey) {
        try {
          window.sessionStorage.removeItem(storageKey)
        } catch (error) {
          console.error('Unable to clear the expired role session.', error)
        }
      }
      navigate(loginPath, { replace: true })
    }

    if (!hasSession || expiresAt <= Date.now()) {
      redirectToLogin()
      return undefined
    }

    const checkExpiration = () => {
      if (Date.now() >= expiresAt) {
        redirectToLogin()
      }
    }
    // Browsers run a timer longer than about 24.8 days (2^31 - 1 ms) at once. Sessions can last
    // 30 days (migration 20261221130000), and that sent the dashboard straight to /login, which
    // sent it back: an endless blink. So the timer waits at most a day and then checks again.
    let timeoutId
    const schedule = () => {
      const remaining = expiresAt - Date.now()
      if (remaining <= 0) {
        redirectToLogin()
        return
      }
      timeoutId = window.setTimeout(schedule, Math.min(remaining, MAX_TIMER_MS))
    }
    schedule()

    document.addEventListener('visibilitychange', checkExpiration)
    window.addEventListener('focus', checkExpiration)
    return () => {
      window.clearTimeout(timeoutId)
      document.removeEventListener('visibilitychange', checkExpiration)
      window.removeEventListener('focus', checkExpiration)
    }
  }, [expiresAt, hasSession, loginPath, navigate, storageKey])

  return hasSession
}
