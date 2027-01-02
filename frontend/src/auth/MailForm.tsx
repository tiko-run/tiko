import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { mailCode } from '@/api/sign-in'
import { codeMessage } from '@/auth/CodeForm'
import { flowKey } from '@/auth/FlowSignIn'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type Props = {
  invite?: string
  /** Alone on the page, with a label and the main button; otherwise one way among others. */
  alone?: boolean
  onSent: (flow: string) => void
}

/** The address a code goes to. */
export function MailForm({ invite, alone = false, onSent }: Props) {
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const ask = useMutation({
    mutationFn: () => mailCode(email.trim(), invite),
    onSuccess: (step) => {
      queryClient.setQueryData(flowKey(step.flow), step)
      onSent(step.flow)
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    ask.mutate()
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="sign-in-email" className={alone ? undefined : 'sr-only'}>
          E-mail
        </Label>
        <Input
          id="sign-in-email"
          type="email"
          autoComplete="email"
          placeholder={alone ? undefined : 'name@example.com'}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          maxLength={254}
          required
          autoFocus={alone}
        />
        {alone && (
          <p className="text-muted-foreground text-ui">
            {invite ? 'We send a code to it.' : 'The one in your profile. We send a code to it.'}
          </p>
        )}
      </div>
      <Button type="submit" variant={alone ? 'default' : 'outline'} disabled={ask.isPending}>
        {!alone && <Mail strokeWidth={1.75} />}
        {alone ? 'Send the code' : 'Continue with e-mail'}
      </Button>
      {ask.isError && (
        <p role="alert" className="text-destructive text-ui">
          {codeMessage(ask.error)}
        </p>
      )}
    </form>
  )
}
