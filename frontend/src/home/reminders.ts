import type { QueryClient } from '@tanstack/react-query'
import {
  listReminders,
  type MyReminder,
  type MyReminders,
  type ReminderMark,
  type ReminderState,
} from '@/api/reminders'
import type { TimerData } from '@/canvas/types'
import { nameHolder } from '@/timers/holder'
import { describeWatch, finish, snooze } from '@/timers/timer'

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

const WEEK_MS = 7 * 24 * 60 * 60_000

export type BoardGroup = {
  board: MyReminder['board']
  /** Those of the last week, and the older ones, which are folded. */
  recent: MyReminder[]
  old: MyReminder[]
}

/** Everything that went off, by board; the board with the latest one comes first. */
export function byBoard(fired: MyReminder[], now: number): BoardGroup[] {
  const groups = new Map<string, BoardGroup>()
  for (const reminder of [...fired].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const { board, at } = reminder
    const group = groups.get(board.id) ?? { board, recent: [], old: [] }
    groups.set(board.id, group)
    group[now - Date.parse(at) > WEEK_MS ? 'old' : 'recent'].push(reminder)
  }
  return [...groups.values()]
}

const sameReminder = (a: MyReminder, b: MyReminder) => a.id === b.id && a.board.id === b.board.id

/** The list without these, as it will be once the server has taken them. */
export function without(data: MyReminders, gone: MyReminder[]): MyReminders {
  const stays = (r: MyReminder) => !gone.some((g) => sameReminder(g, r))
  const fired = data.fired.filter(stays)
  const today = data.today.filter(stays)
  return {
    ...data,
    fired,
    fired_total: data.fired_total - (data.fired.length - fired.length),
    today,
    today_total: data.today_total - (data.today.length - today.length),
  }
}

/** As its board has it. */
function watchOf({ source, changedTo, ...watch }: NonNullable<MyReminder['watch']>) {
  return { ...watch, source: source ?? undefined, changedTo: changedTo ?? undefined }
}

/** The change of one reminder, worked out by the same rules as on its board. */
export function markOf(r: MyReminder, how: 'done' | number, now: number): ReminderMark {
  const data: TimerData = {
    note: r.note,
    dueAt: r.due_at,
    ...(r.snoozed_until && { snoozedUntil: r.snoozed_until }),
    ...(r.repeat && { repeat: r.repeat }),
    ...(r.watch && { watch: watchOf(r.watch) }),
  }
  const state = (d: TimerData): ReminderState => ({
    due_at: d.dueAt ?? null,
    snoozed_until: d.snoozedUntil ?? null,
    done: !!d.done,
  })
  const next = how === 'done' ? finish(data, now) : snooze(data, how)
  return { id: r.id, repeat: r.repeat, expect: state(data), to: state(next) }
}

export function reminderTitle({ note, watch, holder }: MyReminder) {
  if (note.trim()) return note
  if (watch) return describeWatch(watchOf(watch))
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
