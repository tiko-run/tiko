import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { signOut, type ClosedPlace } from '@/api/auth'
import { Emblem } from '@/components/Emblem'
import { Scroller } from '@/components/Scroller'
import { Button } from '@/components/ui/button'
import { NewWorkspace } from '@/home/NewWorkspace'
import { useRestore } from '@/home/useRestore'
import { hoursLeft } from '@/lib/time'
import { toastError } from '@/lib/toast'
import { openSettings } from '@/settings/store'

type Props = { canCreate: boolean; closed?: ClosedPlace[] }

/** What a person removed from their workspace sees: the account works, the boards are gone. */
export function NoWorkspace({ canCreate, closed = [] }: Props) {
  const restore = useRestore()
  const [creating, setCreating] = useState(false)
  const leave = useMutation({
    mutationFn: signOut,
    // A full load drops the cache of the account that signed out.
    onSuccess: () => window.location.reload(),
    onError: toastError,
  })
  return (
    <div className="absolute top-1/2 left-1/2 flex max-h-[calc(100dvh-2rem)] w-80 -translate-x-1/2 -translate-y-1/2 flex-col gap-4">
      <p className="flex items-center gap-2 text-heading font-semibold tracking-[-0.03em]">
        <Emblem className="size-6" />
        tiko
      </p>
      <div className="flex flex-col gap-1">
        <p className="text-body font-medium">You are not in a workspace.</p>
        <p className="text-muted-foreground text-body">
          {canCreate
            ? 'Create one, or ask an admin for an invite link and open it here.'
            : 'Ask an admin for an invite link and open it here.'}
        </p>
      </div>
      {closed.length > 0 && (
        <Scroller>
          <ul className="flex flex-col gap-2 p-px" aria-label="Deleted workspaces">
            {closed.map((place) => (
              <li key={place.id} className="flex items-center gap-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-ui font-medium">{place.name}</span>
                  <span className="text-muted-foreground text-caption">
                    Deleted, {hoursLeft(place.erased_at).toLowerCase()}
                  </span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Restore ${place.name}`}
                  disabled={restore.isPending || restore.isSuccess}
                  onClick={() => restore.mutate(place.id)}
                >
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </Scroller>
      )}
      <div className="flex gap-2">
        {canCreate && (
          <Button size="sm" onClick={() => setCreating(true)}>
            New workspace
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => openSettings('profile')}>
          Settings
        </Button>
        <Button variant="ghost" size="sm" disabled={leave.isPending} onClick={() => leave.mutate()}>
          Sign out
        </Button>
      </div>
      {canCreate && <NewWorkspace open={creating} onOpenChange={setCreating} />}
    </div>
  )
}
