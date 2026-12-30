import type { NodeChange, OnNodesChange, XYPosition } from '@xyflow/react'
import { flushSync } from 'react-dom'
import type { AppNode } from '@/canvas/types'

/** How far each element in hand is from where React and xyflow still have it. */
export type Shifts = ReadonlyMap<string, XYPosition>

type Hands = {
  nodeOf: (id: string) => AppNode | undefined
  /** Draws them there; an empty map gives them back. */
  show: (shifts: Shifts) => void
}

const NOTHING: Shifts = new Map()

const asDrag = (change: NodeChange<AppNode>) =>
  change.type === 'position' && change.dragging && change.position
    ? { id: change.id, position: change.position }
    : null

/**
 * A drag past React. Told of each step, it redraws and xyflow asks every element on the board:
 * 35 ms on 2000 of them. So the first step goes through, the next ones only move what is drawn,
 * and the last place is told before anything else happens to the elements.
 */
export function createCarry({ nodeOf, show }: Hands) {
  let told: (() => void) | null = null
  let inHand: Shifts = NOTHING
  let landed = new Map<string, XYPosition>()

  const settle = () => {
    const tell = told
    if (!tell) return
    told = null
    // At once: xyflow reads the places from its store right after the last step.
    flushSync(() => {
      show(NOTHING)
      tell()
    })
  }

  /** The end of this very drag: it brings the last places itself, so React hears of them once. */
  const lands = (changes: NodeChange<AppNode>[]) => {
    if (!told || changes.length !== inHand.size) return false
    const places = new Map<string, XYPosition>()
    for (const change of changes)
      if (change.type === 'position' && change.dragging === false && change.position)
        if (inHand.has(change.id)) places.set(change.id, change.position)
    if (places.size !== inHand.size) return false
    told = null
    landed = places
    // Only for what is done in the same event, before React has drawn the drop.
    queueMicrotask(() => (landed = new Map()))
    show(NOTHING)
    return true
  }

  return {
    settle,
    /** The element as it was just let go; xyflow's store learns of it after the event. */
    placed<T extends AppNode>(node: T): T {
      const position = landed.get(node.id)
      return position ? { ...node, position } : node
    },
    change(changes: NodeChange<AppNode>[], pass: OnNodesChange<AppNode>) {
      const drags = changes.map(asDrag)
      const shifts = new Map<string, XYPosition>()
      for (const drag of drags) {
        const node = drag && nodeOf(drag.id)
        if (!node?.dragging) break
        const { x, y } = node.position
        shifts.set(drag!.id, { x: drag!.position.x - x, y: drag!.position.y - y })
      }
      if (!changes.length || shifts.size < changes.length) {
        if (!lands(changes)) settle()
        return pass(changes)
      }
      told = () => pass(changes)
      inHand = shifts
      show(shifts)
    },
  }
}
