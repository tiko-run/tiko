import { framesFirst } from '@/canvas/frames'
import { lockOf } from '@/canvas/lock'
import type { AppNode } from '@/canvas/types'

export type Place = 'front' | 'back'

/** What the order can change for: a reminder always lies on top and an arrow's end is not drawn. */
export const stackable = (node: AppNode) =>
  Boolean(node.selected) && node.type !== 'timer' && node.type !== 'anchor' && !lockOf(node)

/**
 * The selected elements over or under the others of the same frame or of the open board, in their
 * own order. Frames stay under everything else.
 */
export function restacked(nodes: AppNode[], to: Place): AppNode[] {
  // Among siblings only: that is the order the board stores, so everyone sees the same one.
  const siblings = new Map<string | undefined, AppNode[]>()
  for (const node of nodes)
    siblings.set(node.parentId, [...(siblings.get(node.parentId) ?? []), node])
  const queues = new Map(
    [...siblings].map(([parent, group]) => {
      const moving = group.filter(stackable)
      const rest = group.filter((n) => !stackable(n))
      return [parent, (to === 'front' ? [...rest, ...moving] : [...moving, ...rest]).values()]
    }),
  )
  // Each group keeps its places in the list and changes only who stands in them.
  const next = framesFirst(nodes.map((n) => queues.get(n.parentId)!.next().value!))
  return next.every((n, i) => n === nodes[i]) ? nodes : next
}
