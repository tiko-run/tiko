import type { Task } from '@/api/tasks'
import type { Place } from '@/calendar/settings'
import { taskRef } from '@/canvas/tasks-context'
import { MAX_TASKS, type CalendarContent } from '@/modules/calendar/schema'
import { parseDay } from '@/modules/gantt/timeline'

/** The calendar with the tasks it does not show yet, as far as they fit. */
export function addTo(content: CalendarContent, shown: Task[], list: Task[]) {
  const seen = new Set([...shown, ...content.tasks].map(taskRef))
  const added = list
    .filter((task) => !seen.has(taskRef(task)) && seen.add(taskRef(task)))
    .slice(0, MAX_TASKS - content.tasks.length)
  const own = added.map(({ key, source }) => ({ key, source }))
  return { content: { ...content, tasks: [...content.tasks, ...own] }, added }
}

/** Where to look after adding: the first date, or the list of tasks without any. */
export function placeOf(added: Task[]): Place {
  const days = added.flatMap((task) => {
    const date = task.due ?? task.start
    return date ? [parseDay(date)] : []
  })
  return days.length ? { day: Math.min(...days), peek: false } : { undated: true }
}
