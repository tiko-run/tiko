import { useSyncExternalStore } from 'react'
import type { CalendarSettings, Place } from '@/calendar/settings'

/** Where a person is in a calendar; `settings` are a viewer's own, who cannot save them. */
type Kept = Place & { settings?: CalendarSettings }

// Outside React: a block scrolled out of sight unmounts, and its expanded view is another copy.
const places = new Map<string, Kept>()
const listeners = new Set<() => void>()
const START: Kept = {}

export function setPlace(id: string, next: Kept) {
  places.set(id, { ...places.get(id), ...next })
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function usePlace(id: string): Kept {
  return useSyncExternalStore(subscribe, () => places.get(id) ?? START)
}
