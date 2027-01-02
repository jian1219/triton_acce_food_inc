import { useEffect, useState } from 'react'

// The session that lets one role work in another role's pages (the Super Admin and the Owner in the
// TAFI pages): opened with `open`, and again before it runs out.
export default function useSideSession(open) {
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    let timer
    open()
      .then((data) => {
        if (!active) return
        setSession((current) => (current?.session_token === data.session_token ? current : data))
        const left = new Date(data.expires_at).getTime() - Date.now()
        timer = window.setTimeout(() => setAttempt((count) => count + 1), Math.max(60_000, left - 60 * 60_000))
      })
      .catch((err) => active && setError(err.message))
    return () => { active = false; window.clearTimeout(timer) }
  }, [open, attempt])

  return { session, error, retry: () => { setError(''); setAttempt((count) => count + 1) } }
}
