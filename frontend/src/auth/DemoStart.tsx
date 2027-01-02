import { useMutation } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import { ApiError } from '@/api/client'
import { startDemo } from '@/api/auth'
import { DoorCard } from '@/auth/DoorCard'
import { Button } from '@/components/ui/button'

function message(error: Error) {
  if (error instanceof ApiError && error.code === 'too_many_attempts') {
    const minutes = Math.ceil((error.retryAfter ?? 60) / 60)
    return `Too many demos from this address. Try again in ${minutes} min.`
  }
  return error.message
}

/** The demo page: one button to a board of your own, the sign-in form a link away. */
export function DemoStart({ onStarted }: { onStarted: () => void }) {
  const start = useMutation({ mutationFn: startDemo, onSuccess: onStarted })
  return (
    <DoorCard>
      <p className="text-muted-foreground text-body">Infinite canvas for your tasks</p>
      <Button disabled={start.isPending} onClick={() => start.mutate()}>
        <Play strokeWidth={1.75} />
        Try the demo
      </Button>
      <p className="text-muted-foreground text-ui">
        No account needed. Only you see your board; it is deleted after 7 days without a visit. Keep
        real work data out of the demo.
      </p>
      {start.isError && <p className="text-destructive text-sm">{message(start.error)}</p>}
      <p className="text-muted-foreground text-ui">
        Already have an account?{' '}
        <Button asChild variant="link" className="h-auto p-0 text-ui">
          <a href="/">Sign in</a>
        </Button>
      </p>
    </DoorCard>
  )
}
