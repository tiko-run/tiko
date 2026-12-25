import {
  useKeyPress,
  useStoreApi,
  type InternalNode,
  type NodeChange,
  type NodeDimensionChange,
  type NodePositionChange,
  type OnNodesChange,
  type XYPosition,
} from '@xyflow/react'
import { useCallback, useRef, useState } from 'react'
import { matchSize, snap, type Box, type Guide } from '@/canvas/snap'
import { MIN_SIZE } from '@/canvas/min-size'
import type { AppNode } from '@/canvas/types'

// How close in screen pixels an edge or size must come before it snaps, at any zoom.
const THRESHOLD_PX = 6
// How far size bars sit from the boxes they measure, in screen pixels.
const INSET_PX = 8

type Drag = NodePositionChange & { position: XYPosition }
type Snapped = { positions?: Map<string, XYPosition>; id?: string; width?: number; height?: number }
type Resize = {
  size: NodeDimensionChange & { dimensions: { width: number; height: number } }
  move?: NodePositionChange
}

function boxOf(node: InternalNode<AppNode>): Box {
  const { x, y } = node.internals.positionAbsolute
  return { x, y, width: node.measured.width ?? 0, height: node.measured.height ?? 0 }
}

const intersects = (p: Box, q: Box) =>
  p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height

// Every element of a dragged selection sends its own change, all in one batch.
function asDrags(changes: NodeChange<AppNode>[]): Drag[] | undefined {
  return changes.length > 0 &&
    changes.every((c) => c.type === 'position' && c.dragging && c.position)
    ? (changes as Drag[])
    : undefined
}

/** The box around all of them. */
function around(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  }
}

// A resize handle sends the new size, plus the new position when it moves the top or left edge.
function asResize(changes: NodeChange<AppNode>[]): Resize | undefined {
  const size = changes.find(
    (c): c is NodeDimensionChange => c.type === 'dimensions' && c.resizing === true,
  )
  if (!size?.dimensions) return undefined
  const rest = changes.filter((c) => c !== size)
  const move = rest.find((c): c is NodePositionChange => c.type === 'position' && c.id === size.id)
  if (rest.length > (move ? 1 : 0)) return undefined
  return { size: size as Resize['size'], move }
}

/**
 * Snaps what is dragged, as one box, or a node that is resized, to the others on screen and
 * returns the guides to draw; Cmd or Ctrl turns it off. Arrow anchors take no part.
 */
export function useGuides(onNodesChange: OnNodesChange<AppNode>) {
  const store = useStoreApi<AppNode>()
  const free = useKeyPress(['Meta', 'Control'])
  const shift = useKeyPress('Shift')
  const [guides, setGuides] = useState<Guide[]>([])
  // xyflow ends a drag or resize with its own unsnapped values; the last snapped ones replace them.
  const last = useRef<Snapped>(null)

  const onChange = useCallback<OnNodesChange<AppNode>>(
    (changes) => {
      const drags = asDrags(changes)
      const resize = drags ? undefined : asResize(changes)
      const { nodeLookup, transform, width, height } = store.getState()
      // An arrow's free end points at an exact spot, so it neither snaps nor attracts others.
      const moving = (drags ?? (resize ? [resize.size] : [])).flatMap(({ id }) => {
        const node = nodeLookup.get(id)
        return node && node.type !== 'anchor' ? [node] : []
      })
      if (!moving.length || free) {
        setGuides((current) => (current.length ? [] : current))
        // Moved freely since the last snap: letting go must not bring that place back.
        if (free && (drags || resize)) last.current = null
        const snapped = last.current
        if (!snapped) return onNodesChange(changes)
        let ended = false
        const next = changes.map((c) => {
          if (c.type === 'position' && c.dragging === false) {
            const position = snapped.positions?.get(c.id)
            if (!position) return c
            ended = true
            return free ? c : { ...c, position }
          }
          if (c.type === 'dimensions' && c.id === snapped.id && c.resizing === false) {
            ended = true
            return snapped.width !== undefined && snapped.height !== undefined && !free
              ? { ...c, dimensions: { width: snapped.width, height: snapped.height } }
              : c
          }
          return c
        })
        if (ended) last.current = null
        return onNodesChange(next)
      }

      const [tx, ty, zoom] = transform
      const view = { x: -tx / zoom, y: -ty / zoom, width: width / zoom, height: height / zoom }
      const ids = new Set(moving.map((n) => n.id))
      // What moves along with a dragged frame or card is no neighbor either.
      const along = (node: InternalNode<AppNode>): boolean => {
        const parent = node.parentId ? nodeLookup.get(node.parentId) : undefined
        return ids.has(node.id) || (!!parent && along(parent))
      }
      const others: Box[] = []
      for (const other of nodeLookup.values()) {
        if (other.hidden || other.type === 'anchor' || along(other)) continue
        const box = boxOf(other)
        if (box.width && box.height && intersects(box, view)) others.push(box)
      }
      const offsetOf = (node: InternalNode<AppNode>) =>
        (node.parentId ? nodeLookup.get(node.parentId) : undefined)?.internals.positionAbsolute ?? {
          x: 0,
          y: 0,
        }
      const threshold = THRESHOLD_PX / zoom

      if (drags) {
        const to = new Map(drags.map((d) => [d.id, d.position]))
        const box = around(
          moving.map((node) => {
            const offset = offsetOf(node)
            const at = to.get(node.id)!
            return { ...boxOf(node), x: at.x + offset.x, y: at.y + offset.y }
          }),
        )
        const result = snap(box, others, threshold)
        const by = { x: result.x - box.x, y: result.y - box.y }
        const next = drags.map((d) => ({
          ...d,
          position: { x: d.position.x + by.x, y: d.position.y + by.y },
        }))
        last.current = { positions: new Map(next.map((d) => [d.id, d.position])) }
        setGuides(result.guides)
        return onNodesChange(next)
      }

      const [node] = moving
      const offset = offsetOf(node)
      const { size, move } = resize!
      const position = move?.position ?? node.position
      const box = {
        x: position.x + offset.x,
        y: position.y + offset.y,
        width: size.dimensions.width,
        height: size.dimensions.height,
      }
      const result = matchSize(
        box,
        others,
        threshold,
        INSET_PX / zoom,
        {
          width: box.width !== node.measured.width,
          height: box.height !== node.measured.height,
        },
        shift || node.type === 'image',
        MIN_SIZE[node.type as keyof typeof MIN_SIZE],
      )
      setGuides(result.guides)
      const next: NodeChange<AppNode>[] = [
        { ...size, dimensions: { width: result.width, height: result.height } },
      ]
      last.current = { id: node.id, width: result.width, height: result.height }
      if (move) {
        // Dragging the left or top edge keeps the opposite edge in place.
        const fromLeft = position.x !== node.position.x
        const fromTop = position.y !== node.position.y
        next.unshift({
          ...move,
          position: {
            x: fromLeft ? position.x + box.width - result.width : position.x,
            y: fromTop ? position.y + box.height - result.height : position.y,
          },
        })
      }
      onNodesChange(next)
    },
    [store, free, shift, onNodesChange],
  )

  return { onNodesChange: onChange, guides }
}
