import { turnedBounds } from '@/canvas/turn'
import type { XYPosition } from '@xyflow/react'
import { absolute } from '@/canvas/frames'
import { groupOf, heldIds, pickedGroups } from '@/canvas/groups'
import { lockOf } from '@/canvas/lock'
import type { AppNode, Turned } from '@/canvas/types'

export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'
export type Distribution = 'horizontal' | 'vertical'

type Box = { id: string; x: number; y: number; width: number; height: number }

/**
 * The selected nodes that move on their own: a child of a selected frame moves with the frame,
 * and a locked one does not move, nor does its group.
 */
export function movers(nodes: AppNode[]): AppNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const held = heldIds(nodes)
  const insideSelected = (node: AppNode): boolean => {
    const parent = node.parentId ? byId.get(node.parentId) : undefined
    return parent ? (parent.selected === true && !lockOf(parent)) || insideSelected(parent) : false
  }
  return nodes.filter(
    (n) => n.selected && n.type !== 'anchor' && !lockOf(n) && !held.has(n.id) && !insideSelected(n),
  )
}

export function boxesOf(moving: AppNode[], all: AppNode[]): Box[] {
  const byId = new Map(all.map((n) => [n.id, n]))
  // A turned element lines up by what is drawn; a shift of that box moves the element as much.
  return moving.map((n) => ({
    id: n.id,
    ...turnedBounds(
      {
        ...absolute(n, byId),
        width: n.measured?.width ?? n.width ?? 0,
        height: n.measured?.height ?? n.height ?? 0,
      },
      (n.data as Turned).rotation ?? 0,
    ),
  }))
}

/** The box around all of them. */
export function around(boxes: Omit<Box, 'id'>[]) {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  }
}

/**
 * What aligning works on: a group selected whole is one box among the others, and with nothing
 * else selected it gives the elements inside it. `ids` has the elements of each box.
 */
export function alignUnits(nodes: AppNode[]): { boxes: Box[]; ids: Map<string, string[]> } {
  const boxes = boxesOf(movers(nodes), nodes)
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const unitOf = new Map<string, string>()
  for (const [group, members] of pickedGroups(nodes)) {
    // Through the API a group may reach out of a frame. Selected with that frame, the two move
    // as one, or the part inside would leave the rest.
    const frame = members.find((n) => n.parentId && byId.get(n.parentId)?.selected)?.parentId
    unitOf.set(group, frame ? `node:${frame}` : `group:${group}`)
  }
  const units = new Map<string, Box[]>()
  for (const box of boxes) {
    const unit = unitOf.get(groupOf(byId.get(box.id)!) ?? '') ?? `node:${box.id}`
    units.set(unit, [...(units.get(unit) ?? []), box])
  }
  const only = units.size === 1 ? groupOf(byId.get(boxes[0].id)!) : undefined
  // What sits on an element of the group, as a reminder does, is a part of it here.
  const alone = nodes.every(
    (n) =>
      !n.selected ||
      n.type === 'anchor' ||
      groupOf(n) === only ||
      (n.parentId !== undefined && groupOf(byId.get(n.parentId)!) === only),
  )
  if (only && alone) return { boxes, ids: new Map(boxes.map((b) => [b.id, [b.id]])) }
  return {
    boxes: [...units].map(([id, parts]) => ({ id, ...around(parts) })),
    ids: new Map([...units].map(([id, parts]) => [id, parts.map((b) => b.id)])),
  }
}

/** How far each box moves to line up with the box around all of them. */
export function alignShifts(boxes: Box[], how: Alignment): Map<string, XYPosition> {
  const left = Math.min(...boxes.map((b) => b.x))
  const right = Math.max(...boxes.map((b) => b.x + b.width))
  const top = Math.min(...boxes.map((b) => b.y))
  const bottom = Math.max(...boxes.map((b) => b.y + b.height))
  const target = (b: Box): XYPosition => {
    switch (how) {
      case 'left':
        return { x: left, y: b.y }
      case 'center':
        return { x: (left + right - b.width) / 2, y: b.y }
      case 'right':
        return { x: right - b.width, y: b.y }
      case 'top':
        return { x: b.x, y: top }
      case 'middle':
        return { x: b.x, y: (top + bottom - b.height) / 2 }
      case 'bottom':
        return { x: b.x, y: bottom - b.height }
    }
  }
  return new Map(boxes.map((b) => [b.id, shift(b, target(b))]))
}

/** Equal gaps along one axis; the boxes at the outer edges stay where they are. */
export function distributeShifts(boxes: Box[], axis: Distribution): Map<string, XYPosition> {
  const start = (b: Box) => (axis === 'horizontal' ? b.x : b.y)
  const length = (b: Box) => (axis === 'horizontal' ? b.width : b.height)
  const center = (b: Box) => start(b) + length(b) / 2
  const first = boxes.reduce((a, b) => (start(b) < start(a) ? b : a))
  const rest = boxes.filter((b) => b !== first)
  // One box spanning the others keeps only its start fixed.
  const last = rest.reduce((a, b) => (start(b) + length(b) > start(a) + length(a) ? b : a))
  const middle = rest.filter((b) => b !== last).toSorted((a, b) => center(a) - center(b))
  const sorted = [first, ...middle, last]
  const used = sorted.reduce((sum, b) => sum + length(b), 0)
  const gap = (start(last) + length(last) - start(first) - used) / (sorted.length - 1)
  let at = start(first)
  return new Map(
    sorted.map((b) => {
      const to = axis === 'horizontal' ? { x: at, y: b.y } : { x: b.x, y: at }
      at += length(b) + gap
      return [b.id, shift(b, to)]
    }),
  )
}

// Whole pixels, so aligned edges stay crisp.
function shift(b: Box, to: XYPosition): XYPosition {
  return { x: Math.round(to.x - b.x), y: Math.round(to.y - b.y) }
}

/** Moves nodes by their shifts; a shift works the same inside a frame and outside one. */
export function applyShifts(nodes: AppNode[], shifts: Map<string, XYPosition>): AppNode[] {
  return nodes.map((n) => {
    const d = shifts.get(n.id)
    return d && (d.x || d.y)
      ? { ...n, position: { x: n.position.x + d.x, y: n.position.y + d.y } }
      : n
  })
}
