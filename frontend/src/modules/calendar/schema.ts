import { z } from 'zod'

// Mirrors backend/app/domain/modules/calendar.py.
export const MAX_TASKS = 500

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const daySpan = z.object({ start: isoDate, end: isoDate })

export const calendarSchema = z.object({
  view: z.enum(['day', 'week', 'month', 'quarter', 'half', 'year', 'custom']).default('month'),
  /** The days of the custom view. */
  range: daySpan.optional(),
  /** Each task on its due day only, not on every day from its start. */
  dueOnly: z.boolean().default(false),
  hideDone: z.boolean().default(false),
  /** Trackers (`jira`) and projects (`jira:DEV`) switched off. */
  off: z.array(z.string().min(1).max(300)).max(200).default([]),
  /** Tasks added to the calendar itself; those of cards and Gantts come from the board. */
  tasks: z
    .array(z.object({ key: z.string(), source: z.string() }))
    .max(MAX_TASKS)
    .default([]),
  /** Days set on the calendar by task ref; they win over the tracker's and never go to it. */
  plan: z.record(z.string(), daySpan).default({}),
})

export type CalendarContent = z.infer<typeof calendarSchema>
