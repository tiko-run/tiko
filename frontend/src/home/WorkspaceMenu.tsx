import { Check, ChevronsUpDown, Plus, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Place } from '@/api/auth'
import { Scroller } from '@/components/Scroller'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { restoreFocusForKeyboard } from '@/lib/input-modality'
import { cn } from '@/lib/utils'
import { switchWorkspace } from '@/lib/workspace'

type Props = {
  places: Place[]
  open: Place
  /** Missing where people cannot create a workspace. */
  onCreate?: () => void
}

/** Names the open workspace at the top of Home and opens another one. */
export function WorkspaceMenu({ places, open, onCreate }: Props) {
  const [shown, setShown] = useState(false)
  const creating = useRef(false)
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
        onCloseAutoFocus={(event) => {
          if (!creating.current) return restoreFocusForKeyboard(event)
          // The focus goes to the menu's button first, so the dialog gives it back there.
          creating.current = false
          onCreate?.()
        }}
        // On a touch screen the keyboard would cover the list before anyone wants to type.
        onOpenAutoFocus={(event) => {
          if (window.matchMedia('(pointer: coarse)').matches) event.preventDefault()
        }}
      >
        <WorkspaceList
          places={places}
          open={open}
          onCreate={
            onCreate &&
            (() => {
              creating.current = true
            })
          }
          onDone={() => setShown(false)}
        />
      </PopoverContent>
    </Popover>
  )
}

/** Typing narrows the list, arrows move, Enter opens. */
function WorkspaceList({ places, open, onCreate, onDone }: Props & { onDone: () => void }) {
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

  // One of them leaves nothing to look for.
  const searchable = places.length > 1
  // "New workspace" comes after those found, whatever is typed.
  const rows = found.length + (onCreate ? 1 : 0)

  const pick = (place: Place) => {
    onDone()
    if (place.id !== open.id) switchWorkspace(place.id)
  }
  const create = () => {
    onDone()
    onCreate?.()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((i) => (rows ? (i + step + rows) % rows : 0))
    } else if (event.key === 'Enter' && active < rows) {
      event.preventDefault()
      if (found[active]) pick(found[active])
      else create()
    }
  }

  const activeId = active < rows ? optionId(active) : undefined

  return (
    <>
      {searchable && (
        <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
          <Search className="text-muted-foreground size-4 shrink-0" strokeWidth={1.75} />
          <input
            value={query}
            placeholder="Find a workspace"
            aria-label="Find a workspace"
            role="combobox"
            aria-expanded
            aria-controls={id}
            aria-activedescendant={activeId}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
            }}
            onKeyDown={onKeyDown}
            className="placeholder:text-muted-foreground w-full min-w-0 bg-transparent text-ui outline-none"
          />
        </div>
      )}
      <div
        ref={list}
        id={id}
        role="listbox"
        aria-label="Workspaces"
        className="flex min-h-0 flex-col outline-none"
        {...(!searchable && {
          tabIndex: 0,
          'aria-activedescendant': activeId,
          onKeyDown,
        })}
      >
        <Scroller viewportClassName="max-h-72 overflow-x-hidden p-1">
          {found.map((place, i) => (
            <Row
              key={place.id}
              id={optionId(i)}
              on={i === active}
              onOver={() => setActive(i)}
              onPick={() => pick(place)}
            >
              <span className="line-clamp-2 min-w-0 flex-1 break-words">{place.name}</span>
              {place.id === open.id && (
                <Check className="size-4 shrink-0" strokeWidth={1.75} aria-label="Open now" />
              )}
            </Row>
          ))}
          {found.length === 0 && (
            <p className="text-muted-foreground px-2 py-1.5 text-ui">No such workspace</p>
          )}
        </Scroller>
        {onCreate && (
          <div className="shrink-0 border-t p-1">
            <Row
              id={optionId(found.length)}
              on={active === found.length}
              onOver={() => setActive(found.length)}
              onPick={create}
            >
              <Plus className="text-muted-foreground size-4 shrink-0" strokeWidth={1.75} />
              New workspace
            </Row>
          </div>
        )}
      </div>
    </>
  )
}

type RowProps = {
  id: string
  on: boolean
  onOver: () => void
  onPick: () => void
  children: ReactNode
}

function Row({ id, on, onOver, onPick, children }: RowProps) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={on}
      onPointerMove={onOver}
      // Keeps the focus in the field.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      className={cn(
        'flex min-h-8 scroll-my-1 cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-ui',
        on && 'bg-accent text-accent-foreground',
      )}
    >
      {children}
    </div>
  )
}
