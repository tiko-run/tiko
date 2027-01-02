import { useQuery } from '@tanstack/react-query'
import { readFlow } from '@/api/sign-in'
import { CodeForm } from '@/auth/CodeForm'
import { DoorCard } from '@/auth/DoorCard'
import { serviceTitle } from '@/auth/services'
import { Button } from '@/components/ui/button'

type Props = { flow: string; onSignedIn: () => void; onBack: () => void }

/** Back from a service whose address may have an account here: a code shows it is one person. */
export function FlowSignIn({ flow, onSignedIn, onBack }: Props) {
  const step = useQuery({ queryKey: ['flow', flow], queryFn: () => readFlow(flow), retry: false })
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
  const { email, service } = step.data
  const address = <span className="text-foreground font-medium break-all">{email}</span>
  return (
    <DoorCard>
      <div className="flex flex-col gap-1">
        <h2 className="text-title font-medium">Check your e-mail</h2>
        <p className="text-muted-foreground text-body">
          {service ? (
            <>
              {address} already has an account here. Enter the code we sent there to add{' '}
              {serviceTitle(service)} to it. Only this once.
            </>
          ) : (
            <>If {address} has an account here, a code is on its way. Only this once.</>
          )}
        </p>
      </div>
      <CodeForm step={step.data} onDone={onSignedIn} />
      {back}
    </DoorCard>
  )
}
