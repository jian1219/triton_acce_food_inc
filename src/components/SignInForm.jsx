import { useState } from 'react'
import { LogIn, Mail } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { Alert, Button, Field, Input, PasswordInput } from './ui'

// Email + password sign-in through Supabase Auth. `allowedRoles` limits which accounts may
// use the screen (e.g. only scanner phones on /scanner).
export default function SignInForm({ allowedRoles, onSignedIn, submitLabel = 'Sign in', notice }) {
  const { signIn, error: sessionError } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const result = await signIn(email, password, allowedRoles)
    setBusy(false)
    if (result.error) {
      setError(result.error)
      setPassword('')
      return
    }
    onSignedIn?.(result.workspace)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      <Alert tone="amber">{!error && (notice || sessionError)}</Alert>
      <Alert>{error}</Alert>
      <Field label="Email address" htmlFor="sign-in-email">
        <div className="relative">
          <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input
            id="sign-in-email"
            type="email"
            autoComplete="username"
            inputMode="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@tritonacce.com"
            className="pl-10"
          />
        </div>
      </Field>
      <Field label="Password" htmlFor="sign-in-password">
        <PasswordInput
          id="sign-in-password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Enter your password"
        />
      </Field>
      <Button type="submit" tone="brand" loading={busy} icon={LogIn} className="w-full py-3" disabled={!email || !password}>
        {busy ? 'Verifying…' : submitLabel}
      </Button>
    </form>
  )
}
