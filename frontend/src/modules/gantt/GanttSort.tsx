import { ArrowDown, ArrowUp, ArrowUpDown, X } from 'lucide-react'
import type { MouseEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { END, NAME, START, type SortKey } from '@/modules/gantt/sort'
import { cn } from '@/lib/utils'

/** How a column takes part in the sort, as its header says it. */
function placeOf(keys: SortKey[], key: string) {
  const at = keys.findIndex((k) => k.key === key)
  return at < 0 ? null : { n: at + 1, desc: Boolean(keys[at].desc) }
}

function Arrow({ place }: { place: ReturnType<typeof placeOf> }) {
  if (!place) return <ArrowUpDown className="size-3.5" />
  return place.desc ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" />
}

function describe(name: string, place: ReturnType<typeof placeOf>) {
  if (!place) return `Sort by ${name}`
  return `Sorted by ${name}, ${place.desc ? 'descending' : 'ascending'}`
}

/** A field column's sort arrow: hidden until hover while the column takes no part. */
export function SortArrow({
  name,
  field,
  keys,
  onSort,
}: {
  name: string
  field: string
  keys: SortKey[]
  onSort: (key: string, add: boolean) => void
}) {
  const place = placeOf(keys, field)
  const hint = `${describe(name, place)} · Shift+click adds a key`
  return (
    <button
      type="button"
      title={hint}
      aria-label={describe(name, place)}
      data-sort={field}
      // Viewers sort too: the board turns their module body off, not this button.
      className={cn(
        'text-muted-foreground hover:text-foreground hover:bg-accent pointer-events-auto absolute top-1/2 right-1 flex h-5 -translate-y-1/2 items-center gap-0.5 rounded-sm px-0.5 text-micro tabular-nums',
        place
          ? 'text-foreground'
          : 'opacity-0 group-hover/column:opacity-100 focus-visible:opacity-100',
      )}
      onClick={(event: MouseEvent) => onSort(field, event.shiftKey)}
    >
      <Arrow place={place} />
      {place && keys.length > 1 && <span>{place.n}</span>}
    </button>
  )
}

const TASK_KEYS = [
  { key: NAME, name: 'Name' },
  { key: START, name: 'Start' },
  { key: END, name: 'End' },
]

/** The task column sorts by its name or its bar's dates, picked from a menu; Clear sort lives
 * here too, where viewers reach it. */
export function TaskSort({
  keys,
  onSort,
  onClear,
}: {
  keys: SortKey[]
  onSort: (key: string, add: boolean) => void
  onClear: () => void
}) {
  const own = TASK_KEYS.map((k) => ({ ...k, place: placeOf(keys, k.key) }))
  const active = own.find((k) => k.place)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={active ? describe(active.name, active.place) : 'Sort rows'}
            title={active ? describe(active.name, active.place) : 'Sort rows'}
            className={cn(
              'nodrag pointer-events-auto size-6 shrink-0',
              active ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            <Arrow place={active?.place ?? null} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {own.map(({ key, name, place }) => (
            <DropdownMenuItem
              key={key}
              // The click carries Shift; the menu's own select event does not.
              onClick={(event) => onSort(key, event.shiftKey)}
            >
              <span className="flex-1">{name}</span>
              {place && <Arrow place={place} />}
              {place && keys.length > 1 && (
                <span className="text-muted-foreground text-xs tabular-nums">{place.n}</span>
              )}
            </DropdownMenuItem>
          ))}
          {keys.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onClear}>Clear sort</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {keys.length > 0 && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Clear sort"
          title="Clear sort"
          className="nodrag text-muted-foreground pointer-events-auto size-6 shrink-0"
          onClick={onClear}
        >
          <X className="size-3.5" />
        </Button>
      )}
    </>
  )
}
