import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import {
  changeEmail,
  confirmByMail,
  confirmByPassword,
  getMySignIn,
  type CodeStep,
} from '@/api/sign-in'
import { CodeForm, codeMessage } from '@/auth/CodeForm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Fold } from '@/settings/sections/Section'

const KEY = ['my-sign-in']

function Problem({ error }: { error: Error | null }) {
  return (
    error && (
      <p role="alert" className="text-destructive text-ui">
        {codeMessage(error)}
      </p>
    )
  )
}

function Sent({ step, onDone }: { step: CodeStep; onDone: () => void }) {
  return (
    <div className="flex max-w-80 flex-col gap-3">
      <p className="text-ui">
        Enter the code we sent to <span className="font-medium break-all">{step.email}</span>.
      </p>
      <CodeForm step={step} onDone={onDone} />
    </div>
  )
}

/** Asked before a change of how the person signs in, when they signed in a while ago. */
function Confirm({ email, onDone }: { email: string | null; onDone: () => void }) {
  const [password, setPassword] = useState('')
  const byPassword = useMutation({
    mutationFn: () => confirmByPassword(password),
    onSuccess: onDone,
  })
  const byMail = useMutation({ mutationFn: confirmByMail })
  if (byMail.data) return <Sent step={byMail.data} onDone={onDone} />
  const submit = (event: FormEvent) => {
    event.preventDefault()
    byPassword.mutate()
  }
  return (
    <form onSubmit={submit} className="flex max-w-80 flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="confirm-password">Confirm it is you</Label>
        <Input
          id="confirm-password"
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

function EmailForm({ now, onDone }: { now: string | null; onDone: () => void }) {
  const [email, setEmail] = useState('')
  const change = useMutation({ mutationFn: () => changeEmail(email.trim()) })
  if (change.data) return <Sent step={change.data} onDone={onDone} />
  if (change.error instanceof ApiError && change.error.code === 'confirm_sign_in')
    return <Confirm email={now} onDone={() => change.mutate()} />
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
  const mine = useQuery({ queryKey: KEY, queryFn: getMySignIn })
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
        onDone={() => {
          setOpen(false)
          toast.success(email ? 'E-mail changed' : 'E-mail added')
          void queryClient.invalidateQueries({ queryKey: KEY })
        }}
      />
    </Fold>
  )
}
