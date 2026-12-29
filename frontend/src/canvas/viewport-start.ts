import { useEffect, useEffectEvent } from 'react'

const listeners = new Set<() => void>()

/** The board says that a pan or a zoom began. */
export const viewportStarted = () => [...listeners].forEach((listener) => listener())

/**
 * Runs `onStart` when the board starts to move, while `active`: a popover is anchored in screen
 * space and would drift away. Not xyflow's useOnViewportChange: it keeps one listener for the
 * whole board, so only the last element mounted closed, and each mount woke every element.
 */
export function useViewportStart(active: boolean, onStart: () => void) {
  const run = useEffectEvent(onStart)
  useEffect(() => {
    if (!active) return
    const listener = () => run()
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }, [active])
}
