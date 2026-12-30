import { useSyncExternalStore } from 'react'

let open = false
const listeners = new Set<() => void>()

/** Opens My day or closes it, from its button, its key or a command. */
export function setMyDay(next: boolean) {
  if (next === open) return
  open = next
  for (const listener of listeners) listener()
}

export const toggleMyDay = () => setMyDay(!open)

export function useMyDayOpen() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => open,
    () => false,
  )
}
