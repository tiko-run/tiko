import {
  ArrowRightLeft,
  CalendarSync,
  Check,
  CopyPlus,
  ExternalLink,
  ListIndentDecrease,
  ListIndentIncrease,
  ListPlus,
  ListTree,
  PinOff,
  Trash2,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { createPortal } from 'react-dom'
import { MenuPages } from '@/components/MenuPages'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTaskLinkProps } from '@/lib/task-links'

const MOVE = 'Move to another Gantt'

/** What a row can do; an action that does not apply to it is absent. */
export type RowActions = {
  /** How many rows the menu acts on; past one it says so on top. */
  count: number
  url?: string
  onAddChild?: () => void
  onBring?: () => void
  follow?: { on: boolean; toggle: () => void }
  done?: { on: boolean; toggle: () => void }
  onDuplicate?: () => void
  onIndent: () => void
  onOutdent?: () => void
  /** The other Gantts on the board, by title. */
  targets: { id: string; title: string; rows: number }[]
  onMove: (target: string) => void
  onRemove: () => void
}

/**
 * One menu for whichever row asked, opened at a point: a menu per row would cost a long plan more
 * than the rows themselves.
 */
export function RowMenu({
  at,
  actions,
  onClose,
}: {
  at: { x: number; y: number }
  actions: RowActions
  onClose: () => void
}) {
  const linkProps = useTaskLinkProps()
  const { count, url, follow, done, targets } = actions
  return (
    <DropdownMenu open onOpenChange={(open) => !open && onClose()}>
      {createPortal(
        // On the page, not in the board: the board's own transform would move a fixed point.
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden
            className="pointer-events-none fixed size-0"
            style={{ left: at.x, top: at.y }}
          />
        </DropdownMenuTrigger>,
        document.body,
      )}
      <DropdownMenuContent
        align="start"
        sideOffset={2}
        className="w-56"
        // The row's own button is under the pointer; the menu has no trigger to go back to.
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <MenuPages
          kit={{ Item: DropdownMenuItem, Separator: DropdownMenuSeparator }}
          pages={{
            [MOVE]: targets.map((target) => (
              <DropdownMenuItem key={target.id} onSelect={() => actions.onMove(target.id)}>
                <span className="min-w-0 flex-1 truncate">{target.title}</span>
                <span className="text-muted-foreground text-caption tabular-nums">
                  {target.rows} {target.rows === 1 ? 'row' : 'rows'}
                </span>
              </DropdownMenuItem>
            )),
          }}
        >
          {(more) => (
            <>
              {count > 1 && (
                <>
                  <DropdownMenuLabel className="text-muted-foreground font-normal">
                    {count} rows
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                </>
              )}
              {url && (
                <DropdownMenuItem asChild>
                  <a href={url} {...linkProps}>
                    <ExternalLink />
                    Open in the tracker
                  </a>
                </DropdownMenuItem>
              )}
              <Item Icon={ListPlus} run={actions.onAddChild}>
                Add a task under
              </Item>
              <Item Icon={ListTree} run={actions.onBring}>
                Bring along…
              </Item>
              <Item Icon={follow?.on ? PinOff : CalendarSync} run={follow?.toggle}>
                {follow?.on ? 'Keep own dates' : 'Follow tracker dates'}
              </Item>
              <Item Icon={done?.on ? Undo2 : Check} run={done?.toggle}>
                {done?.on ? 'Mark not done' : 'Mark done'}
              </Item>
              <Item Icon={CopyPlus} run={actions.onDuplicate}>
                Duplicate
              </Item>
              {count === 1 && <DropdownMenuSeparator />}
              <Item Icon={ListIndentIncrease} run={actions.onIndent}>
                Indent
              </Item>
              <Item Icon={ListIndentDecrease} run={actions.onOutdent}>
                Outdent
              </Item>
              {targets.length > 0 && more(MOVE, <ArrowRightLeft />)}
              <DropdownMenuSeparator />
              <Item Icon={Trash2} run={actions.onRemove} destructive>
                Remove
              </Item>
            </>
          )}
        </MenuPages>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Item({
  Icon,
  run,
  destructive,
  children,
}: {
  Icon: LucideIcon
  run?: () => void
  destructive?: boolean
  children: string
}) {
  if (!run) return null
  return (
    <DropdownMenuItem variant={destructive ? 'destructive' : 'default'} onSelect={run}>
      <Icon />
      {children}
    </DropdownMenuItem>
  )
}
