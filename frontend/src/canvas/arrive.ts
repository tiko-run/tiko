import type { XYPosition } from '@xyflow/react'
import { useLayoutEffect, type RefObject } from 'react'
import { reducedMotion } from '@/canvas/fly'

// Many at once come one after another, but never make the last one wait.
const STEP_MS = 25
const MAX_STEPS = 8

type Arrival = { from?: XYPosition; order: number }

const coming = new Map<string, Arrival>()

/** Elements the person is adding now: each comes in when it is first drawn, a single one from the
 * control it was added with. */
export function announce(ids: string[], from?: XYPosition) {
  ids.forEach((id, order) => coming.set(id, { from: ids.length === 1 ? from : undefined, order }))
  // One that is never drawn, off screen for example, must not play when it is found later.
  setTimeout(() => ids.forEach((id) => coming.delete(id)), 1000)
}

/** The middle of the toolbar button a card is added with, on screen. */
export function toolPoint(tour: string): XYPosition | undefined {
  const box = document.querySelector(`[data-tour="${tour}"]`)?.getBoundingClientRect()
  return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/**
 * Plays the arrival of a node announced a moment ago.
 *
 * It moves the whole node with `translate`, beside the `transform` that places it, and never
 * scales: xyflow measures the handles against the node, and arrows would start at wrong points.
 */
export function useArrival(id: string, ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const arrival = coming.get(id)
    if (!arrival) return
    coming.delete(id)
    const node = ref.current?.closest<HTMLElement>('.react-flow__node')
    if (!node?.animate || reducedMotion()) return
    const box = node.getBoundingClientRect()
    // The board's zoom: the shift is in the node's own pixels.
    const zoom = box.width / (node.offsetWidth || 1) || 1
    const shift = arrival.from
      ? {
          x: (arrival.from.x - box.x - box.width / 2) / zoom,
          y: (arrival.from.y - box.y - box.height / 2) / zoom,
        }
      : { x: 0, y: 8 }
    node.animate(
      [
        { translate: `${shift.x}px ${shift.y}px`, opacity: 0 },
        { opacity: 1, offset: 0.4 },
        { translate: '0px 0px' },
      ],
      {
        duration: arrival.from ? 320 : 200,
        delay: Math.min(arrival.order, MAX_STEPS) * STEP_MS,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        fill: 'backwards',
      },
    )
  }, [id, ref])
}
