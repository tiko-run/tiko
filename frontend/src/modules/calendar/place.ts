import { useCallback, useSyncExternalStore } from 'react'
import type { CalendarSettings, Place } from '@/calendar/settings'
import { useAddressBoard } from '@/lib/navigation'

/** Where a person is in a calendar; `settings` are a viewer's own, who cannot save them. */
type Kept = Place & { settings?: CalendarSettings }

// Outside React: a block scrolled out of sight unmounts, and its expanded view is another copy.
const places = new Map<string, Kept>()
const listeners = new Set<() => void>()
const START: Kept = {}

function setPlace(key: string, next: Kept) {
  places.set(key, { ...places.get(key), ...next })
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function usePlace(id: string): [Kept, (next: Kept) => void] {
  // A copy of a board keeps the ids of its elements.
  const key = `${useAddressBoard() ?? ''}:${id}`
  const place = useSyncExternalStore(subscribe, () => places.get(key) ?? START)
  return [place, useCallback((next) => setPlace(key, next), [key])]
}
