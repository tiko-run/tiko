import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { ReactFlowProvider } from '@xyflow/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Task } from '@/api/tasks'
import { findModule } from '@/modules/registry'
import { boardRefs, tasksOf } from '@/canvas/node-tasks'
import { ReadOnlyContext } from '@/canvas/readonly'
import { BoardTasksContext, indexTasks } from '@/canvas/tasks-context'
import type { AppNode } from '@/canvas/types'
import { addOn, planned, unplanned } from '@/modules/calendar/add'
import { CalendarModule } from '@/modules/calendar/CalendarModule'
import { parseDay } from '@/modules/gantt/timeline'
import type { CalendarContent } from '@/modules/calendar/schema'
import type { ModuleHost } from '@/modules/types'

const task = (key: string, summary: string, start: string | null, due: string | null): Task => ({
  source: key.startsWith('acme/') ? 'linear' : 'jira',
  key,
  state: 'ok',
  summary,
  status_name: 'To Do',
  status_category: 'new',
  type_name: 'Task',
  assignee_name: null,
  priority_name: null,
  updated: null,
  url: '',
  fetched_at: '2026-12-28T09:00:00Z',
  start,
  due,
})
const tasks = [
  task('DEV-1', 'Load test', '2026-12-29', '2026-12-31'),
  task('DEV-2', 'Fix rounding', null, '2026-12-23'),
  task('acme/ENG-3', 'Hiring brief', null, '2026-12-30'),
  task('DEV-4', 'No plan yet', null, null),
  { ...task('DEV-5', 'Secret', null, '2026-12-30'), state: 'private' as const },
]

const DEFAULTS = findModule('calendar')!.defaults() as CalendarContent
let saved: CalendarContent
let id = 0

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 12), toFake: ['Date'] })
  saved = DEFAULTS
  id++
})
afterEach(() => vi.useRealTimers())

function Module({ readOnly }: { readOnly: boolean }) {
  const [content, setContent] = useState(saved)
  return (
    <QueryClientProvider client={new QueryClient()}>
      <ReactFlowProvider>
        <ReadOnlyContext.Provider value={readOnly}>
          <BoardTasksContext.Provider value={tasks}>
            <CalendarModule
              id={`calendar-${id}`}
              content={content}
              width={960}
              height={640}
              selected={false}
              expanded={false}
              onChange={(next) => setContent((saved = next))}
              host={{ addTasks: () => {} } as unknown as ModuleHost}
            />
          </BoardTasksContext.Provider>
        </ReadOnlyContext.Provider>
      </ReactFlowProvider>
    </QueryClientProvider>
  )
}
const show = (readOnly = false) => render(<Module readOnly={readOnly} />)
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))

test('opens on this month with the dated tasks, and never a title the person may not read', () => {
  show()
  expect(screen.getByRole('heading', { name: 'December 2026' })).toBeTruthy()
  expect(screen.getByRole('button', { name: /DEV-1 Load test, due/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /DEV-2 Fix rounding, overdue since/ })).toBeTruthy()
  expect(screen.queryByText('Secret')).toBeNull()
  press('No dates 1')
  const undated = screen.getByRole('complementary', { name: 'Tasks without dates' })
  expect(within(undated).getByText('No plan yet')).toBeTruthy()
})

test('the view is saved for everyone, the open day and a day looked into are not', () => {
  show()
  pick('Week')
  expect(saved.view).toBe('week')
  const before = saved
  press('Next week')
  expect(screen.getByRole('heading', { name: 'Jan 4 – 10, 2027' })).toBeTruthy()
  press('Today')
  press('Wednesday, December 30, 2026')
  expect(screen.getByRole('heading', { name: 'Wednesday, December 30' })).toBeTruthy()
  expect(saved).toBe(before)
  pick('Week')
  expect(screen.getByRole('heading', { name: 'Dec 28 – Jan 3, 2027' })).toBeTruthy()
  expect(saved).toBe(before)
})

test('a project switched off leaves the calendar', () => {
  show()
  press('Projects 2/2')
  fireEvent.click(screen.getByRole('checkbox', { name: 'DEV' }))
  expect(saved.off).toEqual(['jira:DEV'])
  expect(screen.queryByText('Load test')).toBeNull()
  expect(screen.getByText('Hiring brief')).toBeTruthy()
})

test('a viewer changes the view for themselves and saves nothing', () => {
  show(true)
  pick('Week')
  expect(screen.getByRole('heading', { name: 'Dec 28 – Jan 3, 2027' })).toBeTruthy()
  expect(saved).toBe(DEFAULTS)
})

test('a task of its own can be removed; one from a card cannot', () => {
  saved = { ...DEFAULTS, tasks: [{ key: 'DEV-2', source: 'jira' }] }
  show()
  press(/DEV-1 Load test/)
  expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
  press(/DEV-2 Fix rounding/)
  press('Remove')
  expect(saved.tasks).toEqual([])
})

test('a click on a day adds there; a viewer cannot', () => {
  const { container, unmount } = show()
  fireEvent.click(container.querySelector(`[data-day="${parseDay('2026-12-30')}"]`)!)
  expect(screen.getByText('Starts Wed Dec 30')).toBeTruthy()
  unmount()
  const viewer = show(true).container
  fireEvent.click(viewer.querySelector(`[data-day="${parseDay('2026-12-30')}"]`)!)
  expect(screen.queryByText(/^Starts/)).toBeNull()
  expect(screen.queryByRole('button', { name: /^Add a task/ })).toBeNull()
})

test('a task added on a day starts there and keeps its due date when that is later', () => {
  const day = parseDay('2027-01-04')
  const late = task('DEV-9', 'Later', '2026-12-01', '2027-01-08')
  const past = task('DEV-10', 'Past', null, '2026-12-01')
  const next = addOn(DEFAULTS, tasks, [late, past, tasks[0]], day)!
  expect(next.plan).toEqual({
    'jira:DEV-9': { start: '2027-01-04', end: '2027-01-08' },
    'jira:DEV-10': { start: '2027-01-04', end: '2027-01-04' },
    // Already on the board: only moved.
    'jira:DEV-1': { start: '2027-01-04', end: '2027-01-04' },
  })
  expect(next.tasks.map((t) => t.key)).toEqual(['DEV-9', 'DEV-10'])
  expect(addOn(next, tasks, [late], day)!.tasks).toHaveLength(2)
  expect(unplanned(next, late).plan).not.toHaveProperty('jira:DEV-9')
})

test('a calendar has room for 500 moved tasks', () => {
  const days = { start: 1, end: 2 }
  const full = Array.from({ length: 500 }, (_, i) => i).reduce(
    (c, i) => planned(c, task(`DEV-${i + 100}`, '', null, null), days)!,
    DEFAULTS,
  )
  expect(planned(full, tasks[0], days)).toBeNull()
  expect(planned(full, task('DEV-100', '', null, null), days)).not.toBeNull()
})

test('days set here win, say so, and give way to the tracker again', () => {
  saved = { ...DEFAULTS, plan: { 'jira:DEV-1': { start: '2026-12-08', end: '2026-12-09' } } }
  show()
  press(/DEV-1 Load test, planned Tue Dec 8 – Wed Dec 9/)
  expect(screen.getByText('Thu Dec 31')).toBeTruthy()
  press('Tracker dates')
  expect(saved.plan).toEqual({})
  expect(screen.getByRole('button', { name: /DEV-1 Load test, due Thu Dec 31/ })).toBeTruthy()
})

test('the board gives each task once and nothing a frame hides', () => {
  const at = { position: { x: 0, y: 0 } }
  const gantt = {
    start: '2026-12-01',
    end: '2026-12-31',
    scale: 'week',
    rows: [
      { id: 'r', key: 'DEV-1', source: 'jira', title: '', start: '2026-12-01', end: '2026-12-02' },
    ],
  }
  const nodes = [
    { id: 'f', type: 'frame', ...at, data: { title: '', hidden: true } },
    { id: 'a', type: 'task_card', ...at, data: { key: 'DEV-1' } },
    { id: 'b', type: 'task_card', ...at, parentId: 'f', data: { key: 'DEV-2' } },
    { id: 'g', type: 'module', ...at, data: { kind: 'gantt', content: gantt } },
  ] as AppNode[]
  expect(boardRefs(nodes)).toBe('')
  const calendar = { id: 'c', type: 'module', ...at, data: { kind: 'calendar', content: {} } }
  const refs = boardRefs([...nodes, calendar as AppNode])
  const index = indexTasks(Object.fromEntries(tasks.map((t) => [t.key, t])), 'jira')
  expect(tasksOf(refs, index).map((t) => t.key)).toEqual(['DEV-1'])
})
