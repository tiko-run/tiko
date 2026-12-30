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

  return {
    settle,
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
        settle()
        return pass(changes)
      }
      told = () => pass(changes)
      show(shifts)
    },
  }
}
