import type { Task } from '@/api/tasks'
import { taskRef } from '@/canvas/tasks-context'
import type { Plan, View } from '@/calendar/settings'
import { parseDay, type Day, type Span } from '@/modules/gantt/timeline'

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

/** Monday is 0, also before 1970, where days are negative. */
export const weekday = (day: Day) => (((day + 3) % 7) + 7) % 7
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

/** The first day of the month `by` months away. */
export function monthStart(day: Day, by = 0): Day {
  const { year, index } = month(day)
  return dayOf(year, index + by, 1)
}

/** The days a calendar shows, whole weeks around them not counted. */
export type Period = { first: Day; last: Day }

const MONTHS: Partial<Record<View, number>> = { month: 1, quarter: 3, half: 6, year: 12 }

/** Mirrors MAX_RANGE_DAYS in backend/app/domain/modules/calendar.py. */
export const MAX_DAYS = 366

export const fitsRange = (start: Day, end: Day) => end >= start && end - start <= MAX_DAYS

/** The period of a view that holds a day. A custom one repeats end to end from its own days. */
export function periodOf(view: View, day: Day, range?: Span): Period {
  if (view === 'custom' && range) {
    const length = range.end - range.start + 1
    const first = range.start + Math.floor((day - range.start) / length) * length
    return { first, last: first + length - 1 }
  }
  const months = MONTHS[view]
  if (months) {
    const { year, index } = month(day)
    const start = Math.floor(index / months) * months
    return { first: dayOf(year, start, 1), last: dayOf(year, start + months, 0) }
  }
  if (view === 'day') return { first: day, last: day }
  return { first: monday(day), last: monday(day) + 6 }
}

/** The Mondays of the weeks a period touches. */
export function weeksOf({ first, last }: Period): Day[] {
  const weeks = []
  for (let week = monday(first); week <= last; week += 7) weeks.push(week)
  return weeks
}

/** A period cut at the ends of months. */
export function monthsOf({ first, last }: Period): Period[] {
  const months = []
  for (let from = first; from <= last;) {
    const next = monthStart(from, 1)
    months.push({ first: from, last: Math.min(next - 1, last) })
    from = next
  }
  return months
}

function name(day: Day, options: Intl.DateTimeFormatOptions) {
  return new Date(day * MS_PER_DAY).toLocaleDateString('en-US', { timeZone: 'UTC', ...options })
}

export const dayName = (day: Day) =>
  name(day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

const shortDay = (day: Day) => name(day, { month: 'short', day: 'numeric' })
export const monthName = (day: Day) => name(day, { month: 'long' })

/** "Dec 7 – 13, 2026"; the first year only when it is another one. */
function spanTitle({ first, last }: Period) {
  const [from, to] = [month(first), month(last)]
  const start = shortDay(first) + (from.year === to.year ? '' : `, ${from.year}`)
  if (first === last) return `${shortDay(first)}, ${from.year}`
  return `${start} – ${sameMonth(first, last) ? to.date : shortDay(last)}, ${to.year}`
}

export function titleOf(view: View, period: Period) {
  const { year, index } = month(period.first)
  if (view === 'day') return name(period.first, { weekday: 'long', month: 'long', day: 'numeric' })
  if (view === 'month') return name(period.first, { month: 'long', year: 'numeric' })
  if (view === 'quarter') return `Q${index / 3 + 1} ${year}`
  if (view === 'half') return `${index === 0 ? 'Jan – Jun' : 'Jul – Dec'} ${year}`
  if (view === 'year') return String(year)
  return spanTitle(period)
}

/** The days a task takes by its tracker alone; one date stands for both ends. */
export function trackerDays({ start, due }: Task): Span | undefined {
  const [first, last] = [start ?? due, due ?? start]
  return first && last ? { start: parseDay(first), end: parseDay(last) } : undefined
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
    const home = trackerDays(task)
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
        late: task.status_category !== 'done' && tracked.due !== undefined && tracked.due < now,
        moved:
          own !== undefined &&
          home !== undefined &&
          (home.start !== own.start || home.end !== own.end),
      })
  }
  return { items, undated }
}

/**
 * The bars of one week in at most `lanes` lines, and how many tasks each day leaves out.
 * Overdue tasks take their places first, then those that end soonest, so a long task never
 * hides one that is due.
 */
export function placeWeek(items: Item[], week: Day, lanes: number, within?: Period) {
  // Part of a week, where a month begins or ends in it.
  const first = Math.max(week, within?.first ?? week)
  const last = Math.min(week + 6, within?.last ?? week + 6)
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
    const left = Math.max(item.from, first) - week
    const right = Math.min(item.to, last) - week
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

/** How many tasks are due each day, for a view too small to draw them. */
export function dueCounts(items: Item[]) {
  const counts = new Map<Day, number>()
  for (const { due } of items) if (due !== undefined) counts.set(due, (counts.get(due) ?? 0) + 1)
  return counts
}
