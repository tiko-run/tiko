import { useContext, type ComponentType } from 'react'
import type { NodeProps } from '@xyflow/react'
import { Lock } from 'lucide-react'
import { useLiveZoom } from '@/canvas/live-view'
import { LockedContext, ReadOnlyContext } from '@/canvas/readonly'
import type { AppNode, Lockable } from '@/canvas/types'
import { cn } from '@/lib/utils'

/** The id of the person who locked the element in place, if anyone did. */
export const lockOf = (node: { data: unknown }) => (node.data as Lockable).lock

/** Whether the element can be locked: not an arrow's end, a reminder or a picture on its way. */
export const lockable = (node: AppNode) =>
  node.type !== 'anchor' &&
  node.type !== 'timer' &&
  !(node.type === 'image' && !node.data.file && !node.data.sticker)

/** The selected elements locked by the person, or unlocked; one call is one undo step. */
export function withLock(nodes: AppNode[], person: string | null): AppNode[] {
  return nodes.map((node) => {
    if (!node.selected || !lockable(node) || Boolean(lockOf(node)) === (person !== null))
      return node
    const { lock: _old, ...data } = node.data as Lockable
    return { ...node, data: person === null ? data : { ...data, lock: person } } as AppNode
  })
}

/** Locked elements and the frames that hold them: none of these can be deleted. */
export function undeletable(nodes: AppNode[]): Set<string> {
  const ids = new Set<string>()
  for (const node of nodes) {
    if (!lockOf(node)) continue
    ids.add(node.id)
    if (node.parentId) ids.add(node.parentId)
  }
  return ids
}

// A drawn node keeps its identity between renders, so locked ones are not redrawn on every drag.
const drawn = new WeakMap<AppNode, AppNode>()

const MARK = 'locked'
const marks = (node: AppNode) => node.className?.split(' ') ?? []

/**
 * A node as the canvas gets it: a locked one takes no drag, and neither it nor a frame that
 * `keeps` one is deleted. One `held` by a locked element of its group takes no drag either. xyflow hands drawn nodes back on a
 * drop or an edit, so marks from an earlier lock are taken off here too.
 */
export function asLocked(node: AppNode, keeps = false, held = false): AppNode {
  const still = Boolean(lockOf(node)) || held
  const stays = Boolean(lockOf(node)) || keeps
  if (!stays && !still && node.deletable !== false && !marks(node).includes(MARK)) return node
  let next = drawn.get(node)
  if (!next || (next.deletable === false) !== stays || (next.draggable === false) !== still) {
    const { draggable: _drag, deletable: _delete, ...rest } = node
    const others = marks(node).filter((name) => name !== MARK)
    const className = (still ? [...others, MARK] : others).join(' ') || undefined
    next = {
      ...rest,
      className,
      ...(still && { draggable: false }),
      ...(stays && { deletable: false }),
    } as AppNode
    drawn.set(node, next)
  }
  return next
}

/** A small lock on the corner while the pointer is over the element: why a drag does not move it. */
function LockBadge({ inside }: { inside: boolean }) {
  // Readable when zoomed out; in steps, so a zoom does not redraw every locked element per frame.
  const scale = useLiveZoom((zoom) => Math.max(1, Math.ceil(2 / zoom) / 2))
  return (
    <span
      aria-hidden
      className={cn(
        'lock-badge bg-card text-muted-foreground absolute top-0 left-0 flex size-5 origin-top-left items-center justify-center rounded-full border shadow-raised',
        // A frame's title sits above its corner, so there the lock goes inside.
        inside ? 'm-1.5' : '-mt-2 -ml-2',
      )}
      style={{ scale }}
    >
      <Lock className="size-3" strokeWidth={2} />
    </span>
  )
}

/** An element with its own editing controls hidden while it is locked, and the lock on hover. */
export function withLockedView<P extends NodeProps>(View: ComponentType<P>) {
  function LockedView(props: P) {
    const locked = Boolean(lockOf(props))
    // A viewer moves nothing, locked or not.
    const board = useContext(ReadOnlyContext)
    return (
      <LockedContext.Provider value={locked}>
        <View {...props} />
        {locked && !board && <LockBadge inside={props.type === 'frame'} />}
      </LockedContext.Provider>
    )
  }
  LockedView.displayName = `LockedView(${View.displayName ?? View.name})`
  return LockedView
}

/**
 * The nodes ready for a drag that starts on `id`: locked frames around selected elements are
 * deselected, as xyflow leaves an element to its selected frame and a locked frame goes nowhere.
 */
export function withoutLockedParents(nodes: AppNode[], id: string): AppNode[] {
  if (!nodes.some((n) => n.id === id && n.selected)) return nodes
  const holding = new Set(
    nodes.flatMap((n) => (n.selected && n.parentId && !lockOf(n) ? [n.parentId] : [])),
  )
  const held = (n: AppNode) => n.selected && holding.has(n.id) && Boolean(lockOf(n))
  return nodes.some(held) ? nodes.map((n) => (held(n) ? { ...n, selected: false } : n)) : nodes
}
