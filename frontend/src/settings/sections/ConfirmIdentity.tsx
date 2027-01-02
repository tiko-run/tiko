import { useMutation } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'
import { signOut } from '@/api/auth'
import { ApiError } from '@/api/client'
import { confirmByMail, confirmByPassword, type Step } from '@/api/sign-in'
import { CodeForm, codeMessage } from '@/auth/CodeForm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export const needsConfirm = (error: Error | null) =>
  error instanceof ApiError && error.code === 'confirm_sign_in'

export function Problem({ error }: { error: Error | null }) {
  return (
    error && (
      <p role="alert" className="text-destructive text-ui">
        {codeMessage(error)}
      </p>
    )
  )
}

export function Sent({ step, onDone }: { step: Step; onDone: () => void }) {
  return (
    <div className="flex max-w-80 flex-col gap-3">
      <p className="text-ui">
        Enter the code we sent to <span className="font-medium break-all">{step.email}</span>.
      </p>
      <CodeForm step={step} onDone={() => onDone()} />
    </div>
  )
}

type Confirm = { email: string | null; hasPassword: boolean; onDone: () => void }

/** Asked before a change of how the person signs in, when they signed in a while ago. */
export function ConfirmIdentity({ email, hasPassword, onDone }: Confirm) {
  const id = useId()
  const [password, setPassword] = useState('')
  const byPassword = useMutation({
    mutationFn: () => confirmByPassword(password),
    onSuccess: onDone,
  })
  const byMail = useMutation({ mutationFn: confirmByMail })
  const leave = useMutation({ mutationFn: signOut, onSuccess: () => window.location.reload() })
  if (byMail.data) return <Sent step={byMail.data} onDone={onDone} />
  const submit = (event: FormEvent) => {
    event.preventDefault()
    byPassword.mutate()
  }
  if (!hasPassword && !email)
    return (
      <div className="flex max-w-80 flex-col gap-3">
        <p className="text-ui">
          You signed in a while ago. Sign out and sign in again, then come back here: that confirms
          it is you.
        </p>
        <Problem error={leave.error} />
        <div>
          <Button type="button" disabled={leave.isPending} onClick={() => leave.mutate()}>
            Sign out
          </Button>
        </div>
      </div>
    )
  if (!hasPassword)
    return (
      <div className="flex max-w-80 flex-col gap-3">
        <p className="text-ui">
          Confirm it is you: we send a code to <span className="font-medium">{email}</span>.
        </p>
        <Problem error={byMail.error} />
        <div>
          <Button type="button" disabled={byMail.isPending} onClick={() => byMail.mutate()}>
            Send the code
          </Button>
        </div>
      </div>
    )
  return (
    <form onSubmit={submit} className="flex max-w-80 flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>Confirm it is you</Label>
        <Input
          id={id}
          type="password"
          placeholder="Your password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          maxLength={1024}
          required
          autoFocus
        />
      </div>
      <Problem error={byPassword.error ?? byMail.error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={byPassword.isPending}>
          Confirm
        </Button>
        {email && (
          <Button
            type="button"
            variant="ghost"
            disabled={byMail.isPending}
            onClick={() => byMail.mutate()}
          >
            Send a code instead
          </Button>
        )}
      </div>
    </form>
  )
}
