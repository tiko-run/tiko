import { Check, ChevronsUpDown, Plus, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { ClosedPlace, Place } from '@/api/auth'
import { Scroller } from '@/components/Scroller'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useRestore } from '@/home/useRestore'
import { restoreFocusForKeyboard } from '@/lib/input-modality'
import { hoursLeft } from '@/lib/time'
import { cn } from '@/lib/utils'
import { switchWorkspace } from '@/lib/workspace'

type Props = {
  places: Place[]
  open: Place
  /** Deleted ones the person can restore. */
  closed?: ClosedPlace[]
  /** Missing where people cannot create a workspace. */
  onCreate?: () => void
}

/** Names the open workspace at the top of Home and opens another one. */
export function WorkspaceMenu({ places, open, closed = [], onCreate }: Props) {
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
          closed={closed}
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
function WorkspaceList({
  places,
  open,
  closed = [],
  onCreate,
  onDone,
}: Props & { onDone: () => void }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(() => places.findIndex((place) => place.id === open.id))
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const optionId = (i: number) => `${id}-${i}`

  const words = query.toLowerCase().split(/\s+/)
  const matches = ({ name }: { name: string }) =>
    words.every((word) => name.toLowerCase().includes(word))
  const found = places.filter(matches)
  const gone = closed.filter(matches)
  const restore = useRestore()

  useEffect(() => {
    const option = list.current?.querySelector('[aria-selected="true"]')
    option?.scrollIntoView?.({ block: 'nearest' })
  }, [active, query])

  // One of them leaves nothing to look for.
  const searchable = places.length + closed.length > 1
  // "New workspace" comes after those found, whatever is typed.
  const last = found.length + gone.length
  const rows = last + (onCreate ? 1 : 0)

  const pick = (place: Place) => {
    onDone()
    if (place.id !== open.id) switchWorkspace(place.id)
  }
  const bringBack = (place: ClosedPlace) => {
    if (!restore.isPending && !restore.isSuccess) restore.mutate(place.id, { onError: onDone })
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
      else if (active < last) bringBack(gone[active - found.length])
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
          {gone.map((place, i) => (
            <Row
              key={place.id}
              id={optionId(found.length + i)}
              label={`Restore ${place.name}, ${hoursLeft(place.erased_at)}`}
              on={active === found.length + i}
              onOver={() => setActive(found.length + i)}
              onPick={() => bringBack(place)}
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-muted-foreground line-clamp-2 break-words">{place.name}</span>
                <span className="text-muted-foreground text-caption">
                  Deleted, {hoursLeft(place.erased_at).toLowerCase()}
                </span>
              </span>
              <span className="shrink-0 font-medium">Restore</span>
            </Row>
          ))}
          {last === 0 && (
            <p className="text-muted-foreground px-2 py-1.5 text-ui">No such workspace</p>
          )}
        </Scroller>
        {onCreate && (
          <div className="shrink-0 border-t p-1">
            <Row
              id={optionId(last)}
              on={active === last}
              onOver={() => setActive(last)}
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
  label?: string
  on: boolean
  onOver: () => void
  onPick: () => void
  children: ReactNode
}

function Row({ id, label, on, onOver, onPick, children }: RowProps) {
  return (
    <div
      id={id}
      role="option"
      aria-label={label}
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
