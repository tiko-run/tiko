import { z } from 'zod'
import { fetchJson } from '@/api/client'

const reminderSchema = z.object({
  board: z.object({ id: z.string(), name: z.string() }),
  id: z.string(),
  note: z.string(),
  /** When it goes off: a snooze wins over the set time. */
  at: z.string(),
  due_at: z.string().nullable(),
  snoozed_until: z.string().nullable(),
  repeat: z.enum(['daily', 'weekdays', 'weekly']).nullable(),
  watch: z
    .object({
      key: z.string(),
      source: z.string().nullish(),
      status: z.string(),
      changedTo: z.string().nullish(),
    })
    .nullable(),
  holder: z.object({ type: z.string(), data: z.record(z.string(), z.string()) }).nullable(),
})
export type MyReminder = z.infer<typeof reminderSchema>

const remindersSchema = z.object({
  /** Whose list it is: a tab may outlive its account. */
  person: z.string(),
  fired: z.array(reminderSchema),
  fired_total: z.number().int(),
  today: z.array(reminderSchema),
  today_total: z.number().int(),
  watching: z.number().int(),
})
export type MyReminders = z.infer<typeof remindersSchema>

// The most the server gives: alerts come from this list, so one left out would never ring.
const LIMIT = 500

/** The person's own reminders on every board they can edit. `left`: the board they come from. */
export function listReminders(left?: string) {
  const midnight = new Date()
  midnight.setHours(24, 0, 0, 0)
  const params = new URLSearchParams({ until: midnight.toISOString(), limit: String(LIMIT) })
  if (left) params.set('left', left)
  return fetchJson(`/api/me/reminders?${params}`, remindersSchema)
}

/** Sets off my reminders whose task changed status, on boards nobody has open too. */
export function checkReminders() {
  return fetchJson('/api/me/reminders/check', z.object({ fired: z.number().int() }), {
    method: 'POST',
  })
}

export type ReminderState = { due_at: string | null; snoozed_until: string | null; done: boolean }
/** A reminder takes `to` only while it still is as `expect` says. */
export type ReminderMark = {
  id: string
  /** The rule its next time was worked out by. */
  repeat: MyReminder['repeat']
  expect: ReminderState
  to: ReminderState
}

const markedSchema = z.object({
  changed: z.array(z.string()),
  skipped: z.record(z.string(), z.enum(['gone', 'changed'])),
})

export function markReminders(board: string, changes: ReminderMark[]) {
  return fetchJson(`/api/boards/${board}/reminders`, markedSchema, {
    method: 'PATCH',
    body: JSON.stringify({ changes }),
  })
}
