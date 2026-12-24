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
  const moving = nodes.filter(stackable)
  if (moving.length === 0) return nodes
  const rest = nodes.filter((n) => !stackable(n))
  const next = framesFirst(to === 'front' ? [...rest, ...moving] : [...moving, ...rest])
  return next.every((n, i) => n === nodes[i]) ? nodes : next
}
