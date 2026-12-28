import type { ReactNode } from 'react'
import type { Task } from '@/api/tasks'
import type { Day, Grip, Span } from '@/modules/gantt/timeline'

/** What a person who may change the calendar can do in it; absent for a viewer. */
export type CalendarEdit = {
  /** The form that adds tasks starting on a day. */
  addForm: (day: Day, done: () => void) => ReactNode
  onPlan: (task: Task, days: Span) => void
  /** Back to the tracker's dates; undefined when the task has no days of its own. */
  unplanOf: (task: Task) => (() => void) | undefined
  /** Off the calendar; undefined for a task that comes from a card or a Gantt. */
  removeOf: (task: Task) => (() => void) | undefined
}

/** A task on its way to other days; the calendar shows where it would land. */
export type Drag = Span & { task: Task; lane: number }

/** What a press on a task starts: its days, or none for one from the "No dates" list. */
export type Press = { task: Task; grip: Grip; span?: Span; lane: number }
