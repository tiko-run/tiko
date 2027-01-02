import type { Place } from '@/api/auth'
import { DoorCard } from '@/auth/DoorCard'
import { Scroller } from '@/components/Scroller'
import { Button } from '@/components/ui/button'
import { switchWorkspace } from '@/lib/workspace'

/** The address names a workspace that is not theirs, or the open one was left: it never opens
 * another by itself, it offers the ones they have. */
export function OtherWorkspace({ lost, places }: { lost: boolean; places: Place[] }) {
  return (
    <DoorCard className="max-h-[calc(100dvh-1.5rem)]">
      <div className="flex flex-col gap-1">
        <p className="text-body font-medium">
          {lost ? 'You are no longer in this workspace.' : 'There is no such workspace.'}
        </p>
        <p className="text-muted-foreground text-body">
          {lost
            ? 'Its boards stay with the people there. Open another one:'
            : 'Or you are not in it. Ask an admin for an invite link, or open one of yours:'}
        </p>
      </div>
      <Scroller>
        <ul className="flex flex-col gap-2 p-px" aria-label="Your workspaces">
          {places.map((place) => (
            <li key={place.id}>
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={() => switchWorkspace(place.id)}
              >
                <span className="truncate">{place.name}</span>
              </Button>
            </li>
          ))}
        </ul>
      </Scroller>
    </DoorCard>
  )
}
