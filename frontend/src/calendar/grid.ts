import type { Task } from '@/api/tasks'
import { taskRef } from '@/canvas/tasks-context'
import type { Plan } from '@/calendar/settings'
import { parseDay, type Day } from '@/modules/gantt/timeline'

/** A task on the days it takes, both ends included. */
export type Item = {
  task: Task
  from: Day
  to: Day
  /** Its first day, also when only its due day is shown. */
  start: Day
  /** The day it should be done by; absent for a task with only a start. */
  due?: Day
  late: boolean
  /** Its days were set here and are not the tracker's. */
  moved: boolean
}

export type Bar = Item & {
  lane: number
  /** Columns of the week, Monday is 0. */
  left: number
  right: number
  /** The bar goes on in the week before or after. */
  cutStart: boolean
  cutEnd: boolean
}

const MS_PER_DAY = 86_400_000

/** Monday is 0. */
export const weekday = (day: Day) => (day + 3) % 7
export const monday = (day: Day) => day - weekday(day)

const month = (day: Day) => {
  const date = new Date(day * MS_PER_DAY)
  return { year: date.getUTCFullYear(), index: date.getUTCMonth(), date: date.getUTCDate() }
}
const dayOf = (year: number, index: number, date: number): Day =>
  Date.UTC(year, index, date) / MS_PER_DAY

export const dateOf = (day: Day) => month(day).date

export const sameMonth = (a: Day, b: Day) => {
  const [x, y] = [month(a), month(b)]
  return x.year === y.year && x.index === y.index
}

/** The Mondays of the weeks a month touches. */
export function weeksOfMonth(day: Day): Day[] {
  const { year, index } = month(day)
  const last = dayOf(year, index + 1, 0)
  const weeks = []
  for (let week = monday(dayOf(year, index, 1)); week <= last; week += 7) weeks.push(week)
  return weeks
}

/** The open day one view further or back; a month lands on its first day. */
export function step(view: 'day' | 'week' | 'month', day: Day, by: 1 | -1): Day {
  if (view === 'day') return day + by
  if (view === 'week') return day + 7 * by
  const { year, index } = month(day)
  return dayOf(year, index + by, 1)
}

function name(day: Day, options: Intl.DateTimeFormatOptions) {
  return new Date(day * MS_PER_DAY).toLocaleDateString('en-US', { timeZone: 'UTC', ...options })
}

export const dayName = (day: Day) =>
  name(day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

export function titleOf(view: 'day' | 'week' | 'month', day: Day) {
  if (view === 'day') return name(day, { weekday: 'long', month: 'long', day: 'numeric' })
  if (view === 'month') return name(day, { month: 'long', year: 'numeric' })
  const [from, to] = [monday(day), monday(day) + 6]
  const end = sameMonth(from, to)
    ? String(dateOf(to))
    : name(to, { month: 'short', day: 'numeric' })
  return `${name(from, { month: 'short', day: 'numeric' })} – ${end}, ${month(to).year}`
}

/** Where the tasks sit; `undated` have no day at all and cannot be placed. */
export function itemsOf(tasks: Task[], dueOnly: boolean, now: Day, plan: Plan = {}) {
  const items: Item[] = []
  const undated: Task[] = []
  for (const task of tasks) {
    const tracked = {
      start: task.start ? parseDay(task.start) : undefined,
      due: task.due ? parseDay(task.due) : undefined,
    }
    const own = plan[taskRef(task)]
    const start = own ? own.start : tracked.start
    const due = own ? own.end : tracked.due
    const from = dueOnly ? due : (start ?? due)
    const to = due ?? start
    if (start === undefined && due === undefined) undated.push(task)
    else if (from !== undefined && to !== undefined)
      items.push({
        task,
        from: Math.min(from, to),
        to,
        start: Math.min(start ?? to, to),
        due,
        // Late is what the tracker says: planning a task further does not make it on time.
        late: task.status_category !== 'done' && (tracked.due ?? due ?? now) < now,
        moved:
          own !== undefined &&
          ((tracked.start !== undefined && tracked.start !== own.start) ||
            (tracked.due !== undefined && tracked.due !== own.end)),
      })
  }
  return { items, undated }
}

/**
 * The bars of one week in at most `lanes` lines, and how many tasks each day leaves out.
 * Overdue tasks take their places first, then those that end soonest, so a long task never
 * hides one that is due.
 */
export function placeWeek(items: Item[], first: Day, lanes: number) {
  const last = first + 6
  const taken: [number, number][][] = []
  const bars: Bar[] = []
  const more = Array<number>(7).fill(0)
  const inWeek = items
    .filter((item) => item.from <= last && item.to >= first)
    .sort(
      (a, b) =>
        Number(b.late) - Number(a.late) ||
        (a.late ? a.from - b.from : a.to - b.to || a.from - b.from),
    )
  for (const item of inWeek) {
    const left = Math.max(item.from, first) - first
    const right = Math.min(item.to, last) - first
    let lane = taken.findIndex((spans) => spans.every(([l, r]) => r < left || l > right))
    if (lane < 0) lane = taken.length
    if (lane >= lanes) {
      for (let column = left; column <= right; column++) more[column]++
      continue
    }
    ;(taken[lane] ??= []).push([left, right])
    const cut = { cutStart: item.from < first, cutEnd: item.to > last }
    bars.push({ ...item, lane, left, right, ...cut })
  }
  return { bars, more }
}

/** One day's tasks by what the day means for them. */
export function dayGroups(items: Item[], day: Day, now: Day) {
  const groups = [
    { name: 'Due this day', items: [] as Item[] },
    { name: 'Overdue', items: [] as Item[] },
    { name: 'Starts this day', items: [] as Item[] },
    { name: 'In between', items: [] as Item[] },
  ]
  for (const item of items) {
    if (item.due === day) groups[0].items.push(item)
    else if (day === now && item.late) groups[1].items.push(item)
    else if (item.from === day) groups[2].items.push(item)
    else if (item.from < day && item.to > day) groups[3].items.push(item)
  }
  return groups.filter((group) => group.items.length > 0)
}
