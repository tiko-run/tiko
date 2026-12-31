import { Check, ChevronsUpDown, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { Place } from '@/api/auth'
import { Scroller } from '@/components/Scroller'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { switchWorkspace } from '@/lib/workspace'

type Props = { places: Place[]; open: Place }

/** Names the open workspace at the top of Home and opens another one. */
export function WorkspaceMenu({ places, open }: Props) {
  const [shown, setShown] = useState(false)
  return (
    <Popover open={shown} onOpenChange={setShown}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          aria-label={`Workspace: ${open.name}`}
          className="min-w-0 justify-between px-2 text-body font-semibold max-md:max-w-44 md:flex-1"
        >
          <span className="truncate">{open.name}</span>
          <ChevronsUpDown className="text-muted-foreground" strokeWidth={1.75} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Workspaces"
        className="w-64 gap-0 overflow-hidden p-0"
        // On a touch screen the keyboard would cover the list before anyone wants to type.
        onOpenAutoFocus={(event) => {
          if (window.matchMedia('(pointer: coarse)').matches) event.preventDefault()
        }}
      >
        <WorkspaceList places={places} open={open} onDone={() => setShown(false)} />
      </PopoverContent>
    </Popover>
  )
}

/** Typing narrows the list, arrows move, Enter opens. */
function WorkspaceList({ places, open, onDone }: Props & { onDone: () => void }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(() => places.findIndex((place) => place.id === open.id))
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const optionId = (i: number) => `${id}-${i}`

  const words = query.toLowerCase().split(/\s+/)
  const found = places.filter((place) => {
    const name = place.name.toLowerCase()
    return words.every((word) => name.includes(word))
  })

  useEffect(() => {
    const option = list.current?.querySelector('[aria-selected="true"]')
    option?.scrollIntoView?.({ block: 'nearest' })
  }, [active, query])

  const pick = (place: Place) => {
    onDone()
    if (place.id !== open.id) switchWorkspace(place.id)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((i) => (found.length ? (i + step + found.length) % found.length : 0))
    } else if (event.key === 'Enter' && found[active]) {
      event.preventDefault()
      pick(found[active])
    }
  }

  return (
    <>
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <Search className="text-muted-foreground size-4 shrink-0" strokeWidth={1.75} />
        <input
          value={query}
          placeholder="Find a workspace"
          aria-label="Find a workspace"
          role="combobox"
          aria-expanded
          aria-controls={id}
          aria-activedescendant={found[active] && optionId(active)}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          className="placeholder:text-muted-foreground w-full min-w-0 bg-transparent text-ui outline-none"
        />
      </div>
      <Scroller viewportRef={list} viewportClassName="max-h-72 overflow-x-hidden p-1">
        <div id={id} role="listbox" aria-label="Workspaces">
          {found.map((place, i) => (
            <div
              key={place.id}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              onPointerMove={() => setActive(i)}
              // Keeps the focus in the field.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(place)}
              className={cn(
                'flex min-h-8 scroll-my-1 cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-ui',
                i === active && 'bg-accent text-accent-foreground',
              )}
            >
              <span className="line-clamp-2 min-w-0 flex-1 break-words">{place.name}</span>
              {place.id === open.id && (
                <Check className="size-4 shrink-0" strokeWidth={1.75} aria-label="Open now" />
              )}
            </div>
          ))}
        </div>
        {found.length === 0 && (
          <p className="text-muted-foreground px-2 py-1.5 text-ui">No such workspace</p>
        )}
      </Scroller>
    </>
  )
}
