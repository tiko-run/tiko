import type { Task } from '@/api/tasks'
import { taskRef } from '@/canvas/tasks-context'
import { MAX_TASKS, type CalendarContent } from '@/modules/calendar/schema'
import { formatDay, parseDay, type Day, type Span } from '@/modules/gantt/timeline'

/** The task on other days; null when the calendar holds no more of them. */
export function planned(content: CalendarContent, task: Task, days: Span): CalendarContent | null {
  const ref = taskRef(task)
  if (!(ref in content.plan) && Object.keys(content.plan).length >= MAX_TASKS) return null
  const span = { start: formatDay(days.start), end: formatDay(days.end) }
  return { ...content, plan: { ...content.plan, [ref]: span } }
}

/** On its tracker's dates again. */
export function unplanned(content: CalendarContent, task: Task): CalendarContent {
  const { [taskRef(task)]: _was, ...plan } = content.plan
  return { ...content, plan }
}

/**
 * Tasks added on a day start there and last until their due date in the tracker, or that one day
 * when it is earlier or missing. One the board already shows is only moved.
 */
export function addOn(
  content: CalendarContent,
  shown: Task[],
  list: Task[],
  day: Day,
): CalendarContent | null {
  const seen = new Set([...shown, ...content.tasks].map(taskRef))
  let next: CalendarContent | null = content
  for (const task of list) {
    const end = task.due ? Math.max(parseDay(task.due), day) : day
    next = planned(next, task, { start: day, end })
    if (!next) return null
    if (seen.has(taskRef(task))) continue
    seen.add(taskRef(task))
    next = { ...next, tasks: [...next.tasks, { key: task.key, source: task.source }] }
  }
  return next.tasks.length > MAX_TASKS ? null : next
}
