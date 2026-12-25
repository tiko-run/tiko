import type { LucideIcon } from 'lucide-react'
import {
  AlarmClock,
  BringToFront,
  Code,
  Copy,
  Eye,
  EyeOff,
  Group,
  Link,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  SendToBack,
  Sticker,
  StickyNote,
  StickyNotes,
  Trash2,
  Type,
  Ungroup,
  Vote,
} from 'lucide-react'
import { Fragment, useRef, type ComponentType, type ReactNode } from 'react'
import type { Place } from '@/canvas/order'
import type { Kind } from '@/canvas/selection-props'
import { restoreFocusForKeyboard } from '@/lib/input-modality'
import { menuKeys, type ShortcutId } from '@/lib/shortcuts'

export type ActionId =
  | 'collapse'
  | 'expand'
  | 'hide'
  | 'duplicate'
  | 'link'
  | 'convert'
  | 'stack'
  | 'sticker'
  | 'vote'
  | 'timer'
  | 'group'
  | 'ungroup'
  | 'front'
  | 'back'
  | 'lock'
  | 'delete'

export type Action = {
  id: ActionId
  label: string
  Icon: LucideIcon
  shortcut?: ShortcutId
  run: () => void
  /** Runs once the menu has closed: what it opens could not take the focus before. */
  after?: boolean
}

/** What the selection offers; a field left out is not offered. */
export type Offers = {
  cards: { expanded: number; collapsed: number }
  onCollapse: (collapsed: boolean) => void
  /** Only frames are selected. */
  hide?: { hidden: boolean; toggle: () => void }
  /** Absent when only arrows are selected. */
  onDuplicate?: () => void
  /** One element a link can point at. */
  onCopyLink?: () => void
  /** One element that turns into a code block or back into a text. */
  convert?: { to: 'code' | 'text'; run: () => void }
  /** Only sticky notes are selected. */
  stack?: { on: boolean; toggle: () => void }
  /** One stored picture that is not in the workspace's stickers yet. */
  onSaveSticker?: () => void
  /** Notes or cards a vote can start on. */
  onVote?: () => void
  /** One element a reminder can sit on. */
  onAddTimer?: () => void
  /** Several elements that can move as one. */
  onGroup?: () => void
  /** A whole group is selected. */
  onUngroup?: () => void
  /** Something to put over or under the rest. */
  onOrder?: (to: Place) => void
  lock?: { locked: boolean; toggle: () => void }
  /** Absent when everything selected is locked. */
  onDelete?: () => void
}

/** Everything the selection can do, in groups: the one list behind the bar and both menus. */
export function selectionActions(offers: Offers): Action[][] {
  const { cards, hide, convert, stack, lock, onOrder } = offers
  const some = (...list: (Action | false | undefined)[]) =>
    list.filter((one): one is Action => Boolean(one))
  return [
    some(
      cards.expanded > 0 && {
        id: 'collapse',
        label: cards.expanded > 1 ? 'Collapse cards' : 'Collapse card',
        Icon: Minimize2,
        run: () => offers.onCollapse(true),
      },
      cards.collapsed > 0 && {
        id: 'expand',
        label: cards.collapsed > 1 ? 'Expand cards' : 'Expand card',
        Icon: Maximize2,
        run: () => offers.onCollapse(false),
      },
      hide && {
        id: 'hide',
        label: hide.hidden ? 'Show contents' : 'Hide contents',
        Icon: hide.hidden ? Eye : EyeOff,
        run: hide.toggle,
      },
    ),
    some(
      offers.onDuplicate && {
        id: 'duplicate',
        label: 'Duplicate',
        Icon: Copy,
        shortcut: 'duplicate',
        run: offers.onDuplicate,
      },
      offers.onCopyLink && { id: 'link', label: 'Copy link', Icon: Link, run: offers.onCopyLink },
    ),
    some(
      convert && {
        id: 'convert',
        label: convert.to === 'code' ? 'Turn into code' : 'Turn into text',
        Icon: convert.to === 'code' ? Code : Type,
        run: convert.run,
      },
      stack && {
        id: 'stack',
        label: stack.on ? 'Turn into a note' : 'Make a stack',
        Icon: stack.on ? StickyNote : StickyNotes,
        run: stack.toggle,
      },
      offers.onSaveSticker && {
        id: 'sticker',
        label: 'Save to stickers',
        Icon: Sticker,
        run: offers.onSaveSticker,
      },
      offers.onVote && {
        id: 'vote',
        label: 'Start a vote',
        Icon: Vote,
        run: offers.onVote,
        after: true,
      },
      offers.onAddTimer && {
        id: 'timer',
        label: 'Add reminder',
        Icon: AlarmClock,
        run: offers.onAddTimer,
        after: true,
      },
    ),
    some(
      offers.onGroup && {
        id: 'group',
        label: 'Group',
        Icon: Group,
        shortcut: 'group',
        run: offers.onGroup,
      },
      offers.onUngroup && {
        id: 'ungroup',
        label: 'Ungroup',
        Icon: Ungroup,
        shortcut: 'ungroup',
        run: offers.onUngroup,
      },
      onOrder && {
        id: 'front',
        label: 'Bring to front',
        Icon: BringToFront,
        shortcut: 'toFront',
        run: () => onOrder('front'),
      },
      onOrder && {
        id: 'back',
        label: 'Send to back',
        Icon: SendToBack,
        shortcut: 'toBack',
        run: () => onOrder('back'),
      },
      lock && {
        id: 'lock',
        label: lock.locked ? 'Unlock' : 'Lock',
        Icon: lock.locked ? LockOpen : Lock,
        shortcut: 'lock',
        run: lock.toggle,
      },
    ),
    some(
      offers.onDelete && {
        id: 'delete',
        label: 'Delete',
        Icon: Trash2,
        run: offers.onDelete,
        after: true,
      },
    ),
  ].filter((group) => group.length > 0)
}

// What people reach for all the time, per type. The rest waits in the menu, new actions included:
// a place here is earned, or the bar outgrows the window.
const PINNED: Partial<Record<Kind, ActionId[]>> = {
  task_card: ['collapse', 'timer'],
  sticky: ['duplicate'],
  shape: ['duplicate'],
  text: ['duplicate'],
  code: ['duplicate'],
  image: ['duplicate'],
  frame: ['hide', 'duplicate'],
}

/** The actions the bar shows by itself for a selection of these types. */
export function pinnedActions(
  groups: Action[][],
  { kinds, count, locked }: { kinds: Kind[]; count: number; locked: boolean },
): Action[] {
  const all = groups.flat()
  const ids: ActionId[] = [
    ...((kinds.length === 1 && PINNED[kinds[0]]) || []),
    ...(count > 1 ? (['vote'] as const) : []),
    ...(locked ? (['lock'] as const) : []),
  ]
  return ids.flatMap((id) => {
    const found =
      all.find((one) => one.id === id) ??
      (id === 'collapse' ? all.find((one) => one.id === 'expand') : undefined)
    return found ?? []
  })
}

/** What is left for the bar's own menu: nothing shows twice, side by side. */
export function unpinned(groups: Action[][], pinned: Action[]): Action[][] {
  return groups
    .map((group) => group.filter((one) => !pinned.includes(one)))
    .filter((group) => group.length > 0)
}

type Kit = {
  Item: ComponentType<{
    variant?: 'default' | 'destructive'
    onSelect?: () => void
    children?: ReactNode
  }>
  Shortcut: ComponentType<{ children?: ReactNode }>
  Separator: ComponentType
}

/** The same list in whichever menu holds it. */
export function ActionItems({
  groups,
  kit: { Item, Shortcut, Separator },
  later,
}: {
  groups: Action[][]
  kit: Kit
  later: (action: () => void) => () => void
}) {
  return groups.map((group, index) => (
    <Fragment key={group[0].id}>
      {index > 0 && <Separator />}
      {group.map(({ id, label, Icon, shortcut, run, after }) => (
        <Item
          key={id}
          variant={id === 'delete' ? 'destructive' : 'default'}
          onSelect={after ? later(run) : run}
        >
          <Icon strokeWidth={1.75} />
          {label}
          {shortcut && <Shortcut>{menuKeys(shortcut)}</Shortcut>}
        </Item>
      ))}
    </Fragment>
  ))
}

/** A menu traps focus while open, so an action that opens something runs once it has closed. */
export function useAfterClose() {
  const pending = useRef<(() => void) | null>(null)
  return {
    later: (action: () => void) => () => {
      pending.current = action
    },
    onCloseAutoFocus: (event: Event) => {
      if (!pending.current) return restoreFocusForKeyboard(event)
      event.preventDefault()
      pending.current()
      pending.current = null
    },
  }
}
