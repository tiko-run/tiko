import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { MyReminder, MyReminders } from '@/api/reminders'
import { REMINDERS } from '@/home/reminders'
import { alertKey } from './alerts'

export const keyOf = (r: MyReminder) => alertKey(r.board.id, r.id, Date.parse(r.at))

// Those that went off while this page was open. Earlier ones wait on Home without a note.
let live: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()

export function wentOff(reminders: MyReminder[]) {
  live = new Set([...live, ...reminders.map(keyOf)])
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** My reminders of other boards that went off just now and still wait, the latest first. */
export function useElsewhere(board: string | null): MyReminder[] {
  const keys = useSyncExternalStore(
    subscribe,
    () => live,
    () => live,
  )
  // Read by `ReminderWatch`; here only looked at.
  const { data } = useQuery<MyReminders>({ queryKey: REMINDERS, enabled: false })
  if (!data || keys.size === 0) return []
  return [...data.fired, ...data.today]
    .filter((r) => r.board.id !== board && keys.has(keyOf(r)))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}
