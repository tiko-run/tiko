import type { XYPosition } from '@xyflow/react'
import { groupOf, groupsOf } from '@/canvas/groups'
import { lockOf } from '@/canvas/lock'
import type { AppEdge, AppNode } from '@/canvas/types'

function size(node: AppNode) {
  return {
    width: node.measured?.width ?? node.width ?? 0,
    height: node.measured?.height ?? node.height ?? 0,
  }
}

// Parents nest at most twice: a timer on a card in a frame.
export function absolute(node: AppNode, byId: Map<string, AppNode>): XYPosition {
  const parent = node.parentId ? byId.get(node.parentId) : undefined
  if (!parent) return node.position
  const base = absolute(parent, byId)
  return { x: base.x + node.position.x, y: base.y + node.position.y }
}

/** The node on its own at the same place on the board. */
export function detach(node: AppNode, byId: Map<string, AppNode>): AppNode {
  const { parentId: _old, ...rest } = node
  return { ...rest, position: absolute(node, byId) } as AppNode
}

const LAYER = { frame: 0, timer: 2 } as Partial<Record<string, number>>

/**
 * Frames go first and timers last: xyflow needs parents before children,
 * and frames then draw underneath.
 */
export function framesFirst(nodes: AppNode[]): AppNode[] {
  const layer = (node: AppNode) => LAYER[node.type ?? ''] ?? 1
  return nodes.toSorted((a, b) => layer(a) - layer(b))
}

/**
 * Puts each dropped node into the frame under its center, or takes it out of its frame. A group
 * goes as one, by the center of all of it, also when only a part of it was dropped.
 */
export function reparent(nodes: AppNode[], droppedIds: string[]): AppNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  // Nothing falls into a frame that hides what it holds: it would vanish.
  const frames = nodes.filter((n) => n.type === 'frame' && !n.data.hidden)
  const dropped = new Set(droppedIds)
  const centers = groupCenters(nodes, byId, dropped)
  let changed = false

  const next = nodes.map((node) => {
    const group = centers.get(groupOf(node) ?? '')
    // A locked element keeps its frame, so the rest of its group does too.
    if (group === null) return node
    if (!group && !dropped.has(node.id)) return node
    if (node.type === 'frame' || node.type === 'module') return node
    // A timer on an element goes wherever the element goes.
    if (node.type === 'timer' && node.parentId && byId.get(node.parentId)?.type !== 'frame') {
      return node
    }
    const position = absolute(node, byId)
    const { width, height } = size(node)
    const center = group ?? { x: position.x + width / 2, y: position.y + height / 2 }
    const frame = frames.findLast((f) => {
      const box = size(f)
      return (
        center.x >= f.position.x &&
        center.x <= f.position.x + box.width &&
        center.y >= f.position.y &&
        center.y <= f.position.y + box.height
      )
    })
    if (frame?.id === node.parentId) return node
    changed = true
    const { parentId: _old, ...rest } = node
    if (!frame) return { ...rest, position } as AppNode
    return {
      ...rest,
      parentId: frame.id,
      position: { x: position.x - frame.position.x, y: position.y - frame.position.y },
    } as AppNode
  })
  return changed ? framesFirst(next) : nodes
}

/** The middle of each group that has a dropped node; null for one held by a locked element. */
function groupCenters(nodes: AppNode[], byId: Map<string, AppNode>, dropped: Set<string>) {
  const centers = new Map<string, XYPosition | null>()
  for (const [id, members] of groupsOf(nodes)) {
    if (!members.some((n) => dropped.has(n.id))) continue
    if (members.some(lockOf)) {
      centers.set(id, null)
      continue
    }
    const boxes = members.map((n) => ({ ...absolute(n, byId), ...size(n) }))
    const left = Math.min(...boxes.map((b) => b.x))
    const top = Math.min(...boxes.map((b) => b.y))
    const right = Math.max(...boxes.map((b) => b.x + b.width))
    const bottom = Math.max(...boxes.map((b) => b.y + b.height))
    centers.set(id, { x: (left + right) / 2, y: (top + bottom) / 2 })
  }
  return centers
}

/**
 * What a delete really removes: children of a deleted frame stay unless selected themselves,
 * with their timers and edges, unless selected. Null means delete everything as asked.
 */
export function splitDeletion(doomed: AppNode[], doomedEdges: AppEdge[]) {
  const frames = new Set(doomed.filter((n) => n.type === 'frame').map((n) => n.id))
  const keptIds = new Set<string>()
  // Parents come before children, so a kept card is known before its timer.
  for (const node of doomed) {
    if (node.selected || !node.parentId) continue
    if (frames.has(node.parentId) || keptIds.has(node.parentId)) keptIds.add(node.id)
  }
  if (keptIds.size === 0) return null
  const nodes = doomed.filter((n) => !keptIds.has(n.id))
  const removedIds = new Set(nodes.map((n) => n.id))
  return {
    nodes,
    edges: doomedEdges.filter(
      (e) => e.selected || removedIds.has(e.source) || removedIds.has(e.target),
    ),
  }
}

/** Children of removed frames stay on the board at the same place. */
export function releaseChildren(nodes: AppNode[], frameIds: Set<string>): AppNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  return nodes.map((node) =>
    node.parentId && frameIds.has(node.parentId) ? detach(node, byId) : node,
  )
}
