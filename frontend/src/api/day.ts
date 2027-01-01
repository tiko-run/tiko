import { z } from 'zod'
import { fetchJson } from '@/api/client'
import { taskSchema } from '@/api/tasks'

const sourcesSchema = z.object({
  sources: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      /** not_covered: tiko cannot ask this tracker for a person's tasks. */
      state: z.enum(['ready', 'not_connected', 'not_covered']),
    }),
  ),
})
export type MySource = z.infer<typeof sourcesSchema>['sources'][number]

const myTasksSchema = z.object({
  status: z.object({
    id: z.string(),
    name: z.string(),
    state: z.enum(['ok', 'error']),
    synced_at: z.string().nullable(),
    error: z
      .object({
        code: z.string(),
        message: z.string(),
        retry_after: z.number().nullable().optional(),
      })
      .nullable()
      .optional(),
  }),
  tasks: z.array(taskSchema),
  /** The tracker has more than these, and some of those have a due date. */
  more: z.boolean(),
  more_dated: z.boolean(),
})
export type MyTasks = z.infer<typeof myTasksSchema>

const daySchema = z.object({ widgets: z.record(z.string(), z.record(z.string(), z.unknown())) })
export type DaySettings = z.infer<typeof daySchema>

export const listMySources = () =>
  fetchJson('/api/me/tasks', sourcesSchema).then((body) => body.sources)

export const listMyTasks = (source: string) =>
  fetchJson(`/api/me/tasks/${encodeURIComponent(source)}`, myTasksSchema)

export const getDay = () => fetchJson('/api/me/day', daySchema)

/** Replaces the settings of the widgets named. */
export const saveDay = (widgets: DaySettings['widgets']) =>
  fetchJson('/api/me/day', daySchema, {
    method: 'PATCH',
    body: JSON.stringify({ widgets }),
    // The last change is often made right before the tab is closed.
    keepalive: true,
  })
