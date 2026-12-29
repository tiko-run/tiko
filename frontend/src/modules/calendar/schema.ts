import { z } from 'zod'
import { MAX_DAYS } from '@/calendar/grid'
import { parseDay } from '@/modules/gantt/timeline'

// Mirrors backend/app/domain/modules/calendar.py; calendar.fixtures.json holds both to it.
export const MAX_TASKS = 500
export const MAX_OFF = 200

const daySpan = z
  .object({ start: z.iso.date(), end: z.iso.date() })
  .refine(({ start, end }) => end >= start, 'ends before it starts')

const content = z.object({
  view: z.enum(['day', 'week', 'month', 'quarter', 'half', 'year', 'custom']).default('month'),
  /** The days of the custom view. */
  range: daySpan.optional(),
  /** Each task on its due day only, not on every day from its start. */
  dueOnly: z.boolean().default(false),
  hideDone: z.boolean().default(false),
  /** Trackers (`jira`) and projects (`jira:DEV`) switched off. */
  off: z.array(z.string().min(1).max(300)).max(MAX_OFF).default([]),
  /** Tasks added to the calendar itself; those of cards and Gantts come from the board. */
  tasks: z
    .array(z.object({ key: z.string(), source: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/) }))
    .max(MAX_TASKS)
    .default([]),
  /** Days set on the calendar by task ref; they win over the tracker's and never go to it. */
  plan: z
    .record(z.string().min(1).max(400), daySpan)
    .refine((plan) => Object.keys(plan).length <= MAX_TASKS, 'too many planned tasks')
    .default({}),
})

export const calendarSchema = content
  .refine(({ view, range }) => view !== 'custom' || range, 'the custom view needs its dates')
  .refine(
    ({ range }) => !range || parseDay(range.end) - parseDay(range.start) <= MAX_DAYS,
    'the dates are more than a year apart',
  )

export type CalendarContent = z.infer<typeof calendarSchema>
