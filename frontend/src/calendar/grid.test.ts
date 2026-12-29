import { expect, test } from 'vitest'
import type { Task } from '@/api/tasks'
import {
  dayGroups,
  dueCounts,
  itemsOf,
  monthsOf,
  periodOf,
  placeWeek,
  titleOf,
  weeksOf,
} from '@/calendar/grid'
import type { View } from '@/calendar/settings'
import { formatDay, parseDay, type Day } from '@/modules/gantt/timeline'

const task = (key: string, start?: string, due?: string, status = 'new') =>
  ({ source: 'jira', key, start, due, status_category: status }) as Task

// A Monday.
const NOW = parseDay('2026-12-28')
const place = (tasks: Task[], lanes: number, first = NOW) =>
  placeWeek(itemsOf(tasks, false, NOW).items, first, lanes)

const range = (view: View, day: Day, own?: { start: Day; end: Day }) => {
  const { first, last } = periodOf(view, day, own)
  return `${formatDay(first)} ${formatDay(last)}`
}

test('a period holds its day, and the days around it lead to its neighbours', () => {
  expect(range('week', NOW + 3)).toBe('2026-12-28 2027-01-03')
  expect(range('month', NOW)).toBe('2026-12-01 2026-12-31')
  expect(range('quarter', NOW)).toBe('2026-10-01 2026-12-31')
  expect(range('half', NOW)).toBe('2026-07-01 2026-12-31')
  expect(range('year', NOW)).toBe('2026-01-01 2026-12-31')
  expect(range('quarter', periodOf('quarter', NOW).last + 1)).toBe('2027-01-01 2027-03-31')
  expect(weeksOf(periodOf('month', NOW)).map(formatDay)).toEqual([
    '2026-11-30',
    '2026-12-07',
    '2026-12-14',
    '2026-12-21',
    '2026-12-28',
  ])
  // Days before 1970 are negative.
  expect(range('week', parseDay('1969-12-24'))).toBe('1969-12-22 1969-12-28')
})

test('own dates repeat end to end both ways', () => {
  const sprint = { start: NOW, end: NOW + 13 }
  expect(range('custom', NOW, sprint)).toBe('2026-12-28 2027-01-10')
  expect(range('custom', NOW + 14, sprint)).toBe('2027-01-11 2027-01-24')
  expect(range('custom', NOW - 1, sprint)).toBe('2026-12-14 2026-12-27')
  expect(monthsOf({ first: NOW, last: parseDay('2027-02-10') }).map((m) => m.last)).toEqual(
    ['2026-12-31', '2027-01-31', '2027-02-10'].map(parseDay),
  )
})

test('titles name the open period', () => {
  const title = (view: View, day: Day, own?: { start: Day; end: Day }) =>
    titleOf(view, periodOf(view, day, own))
  expect(title('month', NOW)).toBe('December 2026')
  expect(title('week', NOW)).toBe('Dec 28, 2026 – Jan 3, 2027')
  expect(title('week', parseDay('2026-12-09'))).toBe('Dec 7 – 13, 2026')
  expect(title('day', NOW)).toBe('Monday, December 28')
  expect(title('quarter', NOW)).toBe('Q4 2026')
  expect(title('half', NOW)).toBe('Jul – Dec 2026')
  expect(title('year', NOW)).toBe('2026')
  expect(title('custom', NOW, { start: NOW - 20, end: NOW - 1 })).toBe(
    'Dec 28, 2026 – Jan 16, 2027',
  )
})

test('a week cut by a month end keeps to its month', () => {
  const { items } = itemsOf([task('A-1', '2026-12-30', '2027-01-05')], false, NOW)
  const december = periodOf('month', NOW)
  const { bars, more } = placeWeek(items, NOW, 1, december)
  expect([bars[0].left, bars[0].right, bars[0].cutEnd]).toEqual([2, 3, true])
  expect(more).toEqual([0, 0, 0, 0, 0, 0, 0])
  expect(dueCounts(items).get(parseDay('2027-01-05'))).toBe(1)
})

test('a task sits on its days, on its one date, or nowhere', () => {
  const tasks = [
    task('A-1', '2026-12-28', '2026-12-30'),
    task('A-2', undefined, '2026-12-29'),
    task('A-3', '2026-12-31'),
    task('A-4'),
  ]
  const span = ({ items }: ReturnType<typeof itemsOf>) =>
    items.map((i) => [i.task.key, i.from - NOW, i.to - NOW])
  const all = itemsOf(tasks, false, NOW)
  expect(span(all)).toEqual([
    ['A-1', 0, 2],
    ['A-2', 1, 1],
    ['A-3', 3, 3],
  ])
  expect(all.undated.map((t) => t.key)).toEqual(['A-4'])
  // A start alone is not a due day, and it is not "no dates" either.
  const due = itemsOf(tasks, true, NOW)
  expect(span(due)).toEqual([
    ['A-1', 2, 2],
    ['A-2', 1, 1],
  ])
  expect(due.undated.map((t) => t.key)).toEqual(['A-4'])
})

test('a bar over a week end goes on in the next week and ends once', () => {
  const tasks = [task('A-1', '2026-12-31', '2027-01-05')]
  const [here] = place(tasks, 3).bars
  const [next] = place(tasks, 3, NOW + 7).bars
  expect([here.left, here.right, here.cutStart, here.cutEnd]).toEqual([3, 6, false, true])
  expect([next.left, next.right, next.cutStart, next.cutEnd]).toEqual([0, 1, true, false])
})

test('an overdue task takes the place of long ones, and the rest are counted', () => {
  const tasks = [
    task('LONG-1', '2026-12-01', '2027-02-01'),
    task('LONG-2', '2026-12-01', '2027-02-01'),
    task('LATE', undefined, '2026-12-23'),
    task('DONE', undefined, '2026-12-23', 'done'),
  ]
  const { bars, more } = place(tasks, 1, NOW - 7)
  expect(bars.map((b) => b.task.key)).toEqual(['LATE'])
  expect(more).toEqual([2, 2, 3, 2, 2, 2, 2])
})

test('a task due today is not overdue', () => {
  const { items } = itemsOf([task('A-1', undefined, '2026-12-28')], false, NOW)
  expect(items[0].late).toBe(false)
})

test('a day lists each task once; overdue ones only today', () => {
  const { items } = itemsOf(
    [
      task('DUE', '2026-12-28', '2026-12-28'),
      task('LATE', undefined, '2026-12-20'),
      task('STARTS', '2026-12-28', '2026-12-30'),
      task('BETWEEN', '2026-12-20', '2026-12-30'),
    ],
    false,
    NOW,
  )
  const names = (day: number) =>
    dayGroups(items, day, NOW).map((g) => [g.name, ...g.items.map((i) => i.task.key)])
  expect(names(NOW)).toEqual([
    ['Due this day', 'DUE'],
    ['Overdue', 'LATE'],
    ['Starts this day', 'STARTS'],
    ['In between', 'BETWEEN'],
  ])
  expect(names(NOW + 1)).toEqual([['In between', 'STARTS', 'BETWEEN']])
})

test('days set here place a task, and the tracker still says whether it is late', () => {
  const plan = {
    'jira:LATE': { start: NOW, end: NOW + 2 },
    'jira:NONE': { start: NOW, end: NOW },
    'jira:SAME': { start: NOW, end: NOW + 1 },
  }
  const tasks = [
    task('LATE', undefined, '2026-12-20'),
    task('NONE'),
    task('SAME', '2026-12-28', '2026-12-29'),
  ]
  const { items, undated } = itemsOf(tasks, false, NOW, plan)
  expect(undated).toEqual([])
  expect(items.map((i) => [i.task.key, i.from - NOW, i.to - NOW, i.late, i.moved])).toEqual([
    ['LATE', 0, 2, true, true],
    ['NONE', 0, 0, false, false],
    ['SAME', 0, 1, false, false],
  ])
  // A start added here differs from a tracker that has only the due date, and a plan that has
  // passed is not a missed deadline.
  const added = { 'jira:DUE': { start: NOW, end: NOW + 1 }, 'jira:PAST': { start: 1, end: 2 } }
  const more = itemsOf([task('DUE', undefined, '2026-12-29'), task('PAST')], false, NOW, added)
  expect(more.items.map((i) => [i.task.key, i.late, i.moved])).toEqual([
    ['DUE', false, true],
    ['PAST', false, false],
  ])
  // Shown on its last day alone, it still knows the days it moves with.
  const [due] = itemsOf(tasks, true, NOW, plan).items
  expect([due.start - NOW, due.from - NOW, due.to - NOW]).toEqual([0, 2, 2])
})
