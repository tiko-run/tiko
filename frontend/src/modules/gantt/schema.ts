import { z } from 'zod'
import { currentQuarter, formatDay, today } from '@/modules/gantt/timeline'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

// Mirrors backend/app/domain/modules/gantt.py; the backend enforces the cross-field rules.
export const ganttSchema = z.object({
  start: isoDate,
  end: isoDate,
  scale: z.enum(['day', 'week', 'month', 'quarter']),
  labelWidth: z.number().default(160),
  rows: z
    .array(
      z.object({
        id: z.string(),
        key: z.string().optional(),
        source: z.string().optional(),
        title: z.string(),
        start: isoDate,
        end: isoDate,
        parent: z.string().optional(),
        collapsed: z.boolean().optional(),
        // Draws the task's dates from the tracker; absent keeps the row's own.
        follow: z.boolean().optional(),
        // Ticked by hand; absent when not. A task row takes done from its tracker instead.
        done: z.boolean().optional(),
        stages: z
          .array(
            z.object({
              id: z.string(),
              type: z.string(),
              start: isoDate,
              end: isoDate,
              people: z.array(z.string()).default([]),
              done: z.boolean().optional(),
            }),
          )
          .optional(),
        values: z.record(z.string(), z.string()).optional(),
      }),
    )
    .default([]),
  milestones: z.array(z.object({ id: z.string(), date: isoDate, title: z.string() })).default([]),
  links: z.array(z.object({ id: z.string(), from: z.string(), to: z.string() })).default([]),
  people: z.enum(['inline', 'below']).optional(),
  columns: z.array(z.string()).optional(),
  // By field id; a column without one is COLUMN_WIDTH wide.
  columnWidths: z.record(z.string(), z.number()).optional(),
  filters: z.record(z.string(), z.array(z.string())).optional(),
  workingDays: z.boolean().optional(),
  // By tracker and lowercased task type, `jira:hypothesis`: what adding such a task brings
  // (spec 059). Mirrors BringRule in backend/app/domain/modules/gantt.py.
  bring: z
    .record(
      z.string().min(1).max(100),
      z.object({
        groups: z
          .array(
            z.object({
              id: z.string().min(1).max(100),
              label: z.string().min(1).max(100),
              on: z.boolean().default(false),
              line: z.boolean().optional(),
            }),
          )
          .max(10),
        deeper: z.boolean().optional(),
      }),
    )
    .optional(),
})

export type GanttContent = z.infer<typeof ganttSchema>

export function ganttDefaults(): GanttContent {
  const quarter = currentQuarter(today())
  return {
    start: formatDay(quarter.start),
    end: formatDay(quarter.end),
    scale: 'week',
    labelWidth: 160,
    rows: [],
    milestones: [],
    links: [],
  }
}
