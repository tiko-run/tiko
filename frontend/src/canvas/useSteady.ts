import { useLayoutEffect, useRef, useState } from 'react'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any handler, typed by the caller
type Handlers = Record<string, (...args: any[]) => unknown>

/**
 * The same functions for the life of the board, each calling the latest one given. xyflow asks
 * every element and arrow again for each handler that is new: 2 ms apiece on 2000 elements.
 */
export function useSteady<T extends Handlers>(handlers: T): T {
  const latest = useRef(handlers)
  useLayoutEffect(() => {
    latest.current = handlers
  })
  const [steady] = useState(
    () =>
      Object.fromEntries(
        Object.keys(handlers).map((name) => [
          name,
          (...args: unknown[]) => latest.current[name](...args),
        ]),
      ) as T,
  )
  return steady
}

/** Hands back the list it gave before while the items are the same ones. */
export function sameList<T>() {
  let was: T[] = []
  return (next: T[]) => {
    if (was.length !== next.length || next.some((item, i) => item !== was[i])) was = next
    return was
  }
}
