import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { giveName, readFlow, type Step } from '@/api/sign-in'
import { CodeForm, codeMessage } from '@/auth/CodeForm'
import { DoorCard } from '@/auth/DoorCard'
import { serviceTitle } from '@/auth/services'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export const flowKey = (flow: string) => ['flow', flow]

function NameForm({ flow, onDone }: { flow: string; onDone: () => void }) {
  const [name, setName] = useState('')
  const give = useMutation({ mutationFn: () => giveName(flow, name.trim()), onSuccess: onDone })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim()) give.mutate()
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Input
        aria-label="Name"
        autoComplete="name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={64}
        required
        autoFocus
      />
      <Button type="submit" disabled={give.isPending}>
        Continue
      </Button>
      {give.isError && (
        <p role="alert" className="text-destructive text-ui">
          {codeMessage(give.error)}
        </p>
      )}
    </form>
  )
}

function Words({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-title font-medium">{title}</h2>
      <p className="text-muted-foreground text-body">{children}</p>
    </div>
  )
}

type Props = {
  flow: string
  /** Somebody new may come, so a code is sent to every address. */
  open: boolean
  onSignedIn: () => void
  onBack: () => void
}

/** What is left of a sign-in: the code from a letter, and a name from somebody new. */
export function FlowSignIn({ flow, open, onSignedIn, onBack }: Props) {
  const queryClient = useQueryClient()
  const step = useQuery({
    queryKey: flowKey(flow),
    queryFn: () => readFlow(flow),
    retry: false,
    staleTime: Infinity,
  })
  const back = (
    <p className="text-ui">
      <Button type="button" variant="link" size="inline" onClick={onBack}>
        Use another way
      </Button>
    </p>
  )
  if (step.isPending)
    return (
      <DoorCard>
        <p className="late text-muted-foreground text-body">One moment…</p>
      </DoorCard>
    )
  if (step.isError)
    return (
      <DoorCard>
        <p className="text-body">{step.error.message}</p>
        {back}
      </DoorCard>
    )
  const next = (to: Step | null) => {
    if (to) queryClient.setQueryData(flowKey(flow), to)
    else onSignedIn()
  }
  const { email, service } = step.data
  const address = <span className="text-foreground font-medium break-all">{email}</span>
  if (step.data.step === 'name')
    return (
      <DoorCard>
        <Words title="What should people call you?">Others see this name on shared boards.</Words>
        <NameForm flow={flow} onDone={() => next(null)} />
        {back}
      </DoorCard>
    )
  return (
    <DoorCard>
      <Words title="Check your e-mail">
        {service ? (
          <>
            {address} already has an account here. Enter the code we sent there to add{' '}
            {serviceTitle(service)} to it. Only this once.
          </>
        ) : open ? (
          <>We sent a code to {address}.</>
        ) : (
          <>If {address} has an account here, a code is on its way.</>
        )}
      </Words>
      <CodeForm step={step.data} onDone={next} />
      {back}
    </DoorCard>
  )
}
