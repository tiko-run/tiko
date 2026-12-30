import { z } from 'zod'
import { fetchJson } from '@/api/client'

const reminderSchema = z.object({
  board: z.object({ id: z.string(), name: z.string() }),
  id: z.string(),
  note: z.string(),
  /** When it goes off: a snooze wins over the set time. */
  at: z.string(),
  due_at: z.string(),
  snoozed_until: z.string().nullable(),
  repeat: z.enum(['daily', 'weekdays', 'weekly']).nullable(),
  watch: z
    .object({ key: z.string(), status: z.string(), changedTo: z.string().nullish() })
    .nullable(),
  holder: z.object({ type: z.string(), data: z.record(z.string(), z.string()) }).nullable(),
})
export type MyReminder = z.infer<typeof reminderSchema>

const remindersSchema = z.object({
  fired: z.array(reminderSchema),
  fired_total: z.number().int(),
  today: z.array(reminderSchema),
  today_total: z.number().int(),
  watching: z.number().int(),
})
export type MyReminders = z.infer<typeof remindersSchema>

/** The person's own reminders on every board they can edit. `left`: the board they come from. */
export function listReminders(left?: string) {
  const midnight = new Date()
  midnight.setHours(24, 0, 0, 0)
  const params = new URLSearchParams({ until: midnight.toISOString() })
  if (left) params.set('left', left)
  return fetchJson(`/api/me/reminders?${params}`, remindersSchema)
}
