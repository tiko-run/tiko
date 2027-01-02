import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { mailCode } from '@/api/sign-in'
import { CodeForm, codeMessage } from '@/auth/CodeForm'
import { DoorCard } from '@/auth/DoorCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** Signing in with a code from a letter instead of a password. */
export function MailSignIn({ onSignedIn, onBack }: { onSignedIn: () => void; onBack: () => void }) {
  const [email, setEmail] = useState('')
  const ask = useMutation({ mutationFn: mailCode })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    ask.mutate(email.trim())
  }
  const back = (label: string, go: () => void) => (
    <p className="text-ui">
      <Button type="button" variant="link" size="inline" onClick={go}>
        {label}
      </Button>
    </p>
  )
  if (ask.data) {
    return (
      <DoorCard>
        <div className="flex flex-col gap-1">
          <h2 className="text-title font-medium">Check your e-mail</h2>
          <p className="text-muted-foreground text-body">
            If <span className="text-foreground font-medium break-all">{ask.data.email}</span> has
            an account here, a code is on its way.
          </p>
        </div>
        <CodeForm step={ask.data} onDone={onSignedIn} />
        {back('Use another address', ask.reset)}
      </DoorCard>
    )
  }
  return (
    <DoorCard>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="sign-in-email">E-mail</Label>
          <Input
            id="sign-in-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            maxLength={254}
            required
            autoFocus
          />
          <p className="text-muted-foreground text-ui">
            The one in your profile. We send a code to it.
          </p>
        </div>
        <Button type="submit" disabled={ask.isPending}>
          Send the code
        </Button>
        {ask.isError && (
          <p role="alert" className="text-destructive text-ui">
            {codeMessage(ask.error)}
          </p>
        )}
      </form>
      {back('Use a password', onBack)}
    </DoorCard>
  )
}
