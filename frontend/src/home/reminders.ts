import type { QueryClient } from '@tanstack/react-query'
import { listReminders, type MyReminder, type MyReminders } from '@/api/reminders'
import { nameHolder } from '@/timers/holder'
import { describeWatch } from '@/timers/timer'

export const REMINDERS = ['reminders']
/** An answer this young is taken as the one for this visit. */
export const FRESH_MS = 2_000
const SHOWN = 3
// Leaving a board waits this long for the list; a quick wait is not seen.
const LEAVE_MS = 300

export type Shown = { rows: MyReminder[]; more: number }

/** What Home shows at a moment: one due today moves over to those gone off as its time comes. */
export function shownAt(data: MyReminders, now: number): { fired: Shown; today: Shown } {
  const at = (r: MyReminder) => Date.parse(r.at)
  const passed = data.today.filter((r) => at(r) <= now)
  const fired = [...data.fired, ...passed].sort((a, b) => at(b) - at(a)).slice(0, SHOWN)
  const today = data.today.filter((r) => at(r) > now).slice(0, SHOWN)
  return {
    fired: { rows: fired, more: data.fired_total + passed.length - fired.length },
    today: { rows: today, more: data.today_total - passed.length - today.length },
  }
}

export function reminderTitle({ note, watch, holder }: MyReminder) {
  if (note.trim()) return note
  if (watch) return describeWatch({ ...watch, changedTo: watch.changedTo ?? undefined })
  const label = holder && nameHolder(holder, (kind) => kind)
  return label ? label[0].toUpperCase() + label.slice(1) : 'Reminder'
}

/** Reads the list on the way out of a board, so Home is drawn once and with everything on it. */
export async function readBeforeHome(queryClient: QueryClient, left: string) {
  const reading = queryClient
    .fetchQuery({ queryKey: REMINDERS, queryFn: () => listReminders(left), retry: false })
    .catch(() => undefined)
  await Promise.race([reading, new Promise((done) => setTimeout(done, LEAVE_MS))])
}
