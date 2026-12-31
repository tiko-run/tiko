import { Check, ChevronsUpDown } from 'lucide-react'
import type { Place } from '@/api/auth'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { switchWorkspace } from '@/lib/workspace'

/** Names the open workspace at the top of Home and opens another one. */
export function WorkspaceMenu({ places, open }: { places: Place[]; open: Place }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          aria-label={`Workspace: ${open.name}`}
          className="min-w-0 justify-between px-2 text-body font-semibold max-md:max-w-44 md:flex-1"
        >
          <span className="truncate">{open.name}</span>
          <ChevronsUpDown className="text-muted-foreground" strokeWidth={1.75} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-muted-foreground text-caption font-medium">
          Workspaces
        </DropdownMenuLabel>
        {places.map((place) => (
          <DropdownMenuItem
            key={place.id}
            onSelect={() => place.id !== open.id && switchWorkspace(place.id)}
          >
            <span className="min-w-0 flex-1 truncate">{place.name}</span>
            {place.id === open.id && <Check strokeWidth={1.75} aria-label="Open now" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
