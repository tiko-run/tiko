import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { changeEmail, getMySignIn } from '@/api/sign-in'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ConfirmIdentity, needsConfirm, Problem, Sent } from '@/settings/sections/ConfirmIdentity'
import { Fold } from '@/settings/sections/Section'

export const MY_SIGN_IN = ['my-sign-in']

type Form = { now: string | null; hasPassword: boolean; onDone: () => void }

function EmailForm({ now, hasPassword, onDone }: Form) {
  const [email, setEmail] = useState('')
  const change = useMutation({ mutationFn: () => changeEmail(email.trim()) })
  if (change.data) return <Sent step={change.data} onDone={onDone} />
  if (needsConfirm(change.error))
    return <ConfirmIdentity email={now} hasPassword={hasPassword} onDone={() => change.mutate()} />
  const submit = (event: FormEvent) => {
    event.preventDefault()
    change.mutate()
  }
  return (
    <form onSubmit={submit} className="flex max-w-80 flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-email">{now ? 'New address' : 'Address'}</Label>
        <Input
          id="new-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          maxLength={254}
          required
          autoFocus
        />
      </div>
      <Problem error={change.error} />
      <div>
        <Button type="submit" disabled={change.isPending}>
          Send the code
        </Button>
      </div>
    </form>
  )
}

/** The address codes to sign in go to; only where the server sends mail. */
export function EmailRow() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const mine = useQuery({ queryKey: MY_SIGN_IN, queryFn: getMySignIn })
  if (!mine.data) return null
  const { email } = mine.data
  return (
    <Fold
      title="E-mail"
      hint={email ?? 'Add one to sign in with a code when you do not have your password.'}
      label={email ? 'Change' : 'Add'}
      open={open}
      onOpen={setOpen}
    >
      <EmailForm
        now={email}
        hasPassword={mine.data.has_password}
        onDone={() => {
          setOpen(false)
          toast.success(email ? 'E-mail changed' : 'E-mail added')
          void queryClient.invalidateQueries({ queryKey: MY_SIGN_IN })
        }}
      />
    </Fold>
  )
}
