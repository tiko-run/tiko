import type { AppEdge, AppNode, FrameData } from '@/canvas/types'

export const hidesContent = (node: AppNode) =>
  node.type === 'frame' && Boolean((node.data as FrameData).hidden)

/** Ids of the elements hidden with their frame, reminders on them included. */
export function hiddenIds(nodes: AppNode[]): Set<string> {
  const frames = new Set(nodes.filter(hidesContent).map((n) => n.id))
  const ids = new Set<string>()
  if (frames.size === 0) return ids
  const byId = new Map(nodes.map((n) => [n.id, n]))
  for (const node of nodes) {
    let up = node.parentId
    while (up && !frames.has(up)) up = byId.get(up)?.parentId
    if (up) ids.add(node.id)
  }
  return ids
}

/** The element itself, or the frame that hides it. */
export function visibleId(nodes: AppNode[], id: string): string {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  for (let up = byId.get(id)?.parentId; up; up = byId.get(up)?.parentId) {
    const parent = byId.get(up)
    if (parent && hidesContent(parent)) return parent.id
  }
  return id
}

// A drawn node keeps its identity between renders.
const drawn = new WeakMap<AppNode, AppNode>()

/** A node as the canvas gets it. xyflow hands drawn nodes back, so an old mark comes off here. */
export function asHidden(node: AppNode, hide: boolean): AppNode {
  if (Boolean(node.hidden) === hide) return node
  let next = drawn.get(node)
  if (!next) {
    const { hidden: _was, ...rest } = node
    next = (hide ? { ...rest, hidden: true } : rest) as AppNode
    drawn.set(node, next)
  }
  return next
}

const goneArrows = new WeakMap<AppEdge, AppEdge>()

/** An arrow of a hidden element as the canvas gets it. */
export function asGone(edge: AppEdge): AppEdge {
  let next = goneArrows.get(edge)
  if (!next) goneArrows.set(edge, (next = { ...edge, hidden: true }))
  return next
}

/** Arrows to or from hidden elements, and the loose ends that only those arrows hold. */
export function hiddenWithEdges(nodes: AppNode[], edges: AppEdge[], ids: Set<string>) {
  if (ids.size === 0) return { nodes: ids, edges: ids }
  const gone = new Set(edges.filter((e) => ids.has(e.source) || ids.has(e.target)).map((e) => e.id))
  const held = new Set(edges.filter((e) => !gone.has(e.id)).flatMap((e) => [e.source, e.target]))
  const ends = new Set(edges.filter((e) => gone.has(e.id)).flatMap((e) => [e.source, e.target]))
  const loose = nodes.filter((n) => n.type === 'anchor' && ends.has(n.id) && !held.has(n.id))
  return { nodes: new Set([...ids, ...loose.map((n) => n.id)]), edges: gone }
}

/** The selected frames with their content hidden or shown; one call is one undo step. */
export function withHidden(nodes: AppNode[], ids: string[], hide: boolean): AppNode[] {
  const frames = new Set(ids)
  return nodes.map((node) => {
    if (node.type !== 'frame' || !frames.has(node.id) || hidesContent(node) === hide) return node
    const { hidden: _was, ...data } = node.data
    return { ...node, data: hide ? { ...data, hidden: true } : data }
  })
}
