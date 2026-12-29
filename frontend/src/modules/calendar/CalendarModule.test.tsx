import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { ReactFlowProvider } from '@xyflow/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Task } from '@/api/tasks'
import { findModule } from '@/modules/registry'
import { boardRefs, tasksOf } from '@/canvas/node-tasks'
import { ReadOnlyContext } from '@/canvas/readonly'
import { BoardTasksContext, indexTasks, TasksContext } from '@/canvas/tasks-context'
import type { AppNode } from '@/canvas/types'
import { addOn, planned, unplanned } from '@/modules/calendar/add'
import { CalendarControls } from '@/modules/calendar/CalendarControls'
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

const ALL = indexTasks(Object.fromEntries(tasks.map((t) => [t.key, t])), 'jira')
const DEFAULTS = findModule('calendar')!.defaults() as CalendarContent
let saved: CalendarContent
let id = 0

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 12), toFake: ['Date'] })
  saved = DEFAULTS
  id++
})
afterEach(() => vi.useRealTimers())

function Module({ readOnly, board = tasks }: { readOnly: boolean; board?: Task[] }) {
  const [content, setContent] = useState(saved)
  return (
    <QueryClientProvider client={new QueryClient()}>
      <ReactFlowProvider>
        <ReadOnlyContext.Provider value={readOnly}>
          <TasksContext.Provider value={ALL}>
            <BoardTasksContext.Provider value={board}>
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
          </TasksContext.Provider>
        </ReadOnlyContext.Provider>
      </ReactFlowProvider>
    </QueryClientProvider>
  )
}
const show = (readOnly = false) => render(<Module readOnly={readOnly} />)
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

test('opens on this month with the dated tasks, and never a title the person may not read', () => {
  show()
  expect(screen.getByRole('heading', { name: 'December 2026' })).toBeTruthy()
  expect(screen.getByRole('button', { name: /DEV-1 Load test, due/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /DEV-2 Fix rounding, overdue since/ })).toBeTruthy()
  expect(screen.queryByText('Secret')).toBeNull()
  press('Projects 2/2')
  expect(screen.getByText('1 task has no dates and is not shown.')).toBeTruthy()
})

test('the view is saved for everyone, the open day and a day looked into are not', () => {
  saved = { ...DEFAULTS, view: 'week' }
  show()
  const before = saved
  press('Later')
  expect(screen.getByRole('heading', { name: 'Jan 4 – 10, 2027' })).toBeTruthy()
  press('Today')
  press('Wednesday, December 30, 2026')
  expect(screen.getByRole('heading', { name: 'Wednesday, December 30' })).toBeTruthy()
  press('Back')
  expect(screen.getByRole('heading', { name: 'Dec 28, 2026 – Jan 3, 2027' })).toBeTruthy()
  expect(saved).toBe(before)
})

test('the view and own dates are picked in the selection bar', () => {
  const onChange = vi.fn()
  render(<CalendarControls content={DEFAULTS} onChange={onChange} side="top" />)
  fireEvent.keyDown(screen.getByRole('button', { name: 'View: Month' }), { key: 'Enter' })
  // Own dates are not offered before there are any.
  expect(screen.queryByRole('menuitemradio', { name: 'Own dates' })).toBeNull()
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Year' }))
  expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULTS, view: 'year' })

  press('Dates')
  fireEvent.change(screen.getByLabelText('start'), { target: { value: '2027-01-11' } })
  fireEvent.change(screen.getByLabelText('end'), { target: { value: '2027-01-02' } })
  expect(screen.getByRole('alert')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('end'), { target: { value: '2027-01-29' } })
  const range = { start: '2027-01-11', end: '2027-01-29' }
  expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULTS, view: 'custom', range })
  press('2 weeks')
  const weeks = { start: '2026-12-28', end: '2027-01-10' }
  expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULTS, view: 'custom', range: weeks })
  fireEvent.keyDown(screen.getByLabelText('end'), { key: 'Enter' })
  expect(screen.queryByLabelText('end')).toBeNull()
})

test('long views open a month and a day, and Back returns', () => {
  saved = { ...DEFAULTS, view: 'year' }
  show()
  press('Thursday, December 31, 2026, 1 due')
  expect(screen.getByRole('region', { name: 'Due this day' })).toBeTruthy()
  press('Back')
  press('December')
  expect(screen.getByRole('heading', { name: 'December 2026' })).toBeTruthy()
  press('Back')
  expect(screen.getByRole('heading', { name: '2026' })).toBeTruthy()
  expect(saved.view).toBe('year')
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
  fireEvent.keyDown(screen.getByRole('button', { name: 'View: Month' }), { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Week' }))
  expect(screen.getByRole('heading', { name: 'Dec 28, 2026 – Jan 3, 2027' })).toBeTruthy()
  press('Dates')
  press('2 weeks')
  expect(screen.getByRole('heading', { name: 'Dec 28, 2026 – Jan 10, 2027' })).toBeTruthy()
  press(/DEV-1 Load test/)
  expect(screen.queryByRole('form', { name: 'Days' })).toBeNull()
  expect(saved).toBe(DEFAULTS)
})

test('a task takes other days from its mini-card, without a pointer', () => {
  show()
  press(/DEV-1 Load test/)
  expect(screen.getByRole('button', { name: 'Set days' }).hasAttribute('disabled')).toBe(true)
  fireEvent.change(screen.getByLabelText('end'), { target: { value: '2026-12-28' } })
  expect(screen.getByRole('alert')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('end'), { target: { value: '2027-01-06' } })
  press('Set days')
  expect(saved.plan).toEqual({ 'jira:DEV-1': { start: '2026-12-29', end: '2027-01-06' } })
})

test('a copy of the board opens its calendar on its own days', () => {
  window.history.replaceState(null, '', '/?board=one')
  const first = show()
  press('Later')
  expect(screen.getByRole('heading', { name: 'January 2027' })).toBeTruthy()
  first.unmount()
  window.history.replaceState(null, '', '/?board=copy')
  const copy = show()
  expect(screen.getByRole('heading', { name: 'December 2026' })).toBeTruthy()
  copy.unmount()
  window.history.replaceState(null, '', '/?board=one')
  show()
  expect(screen.getByRole('heading', { name: 'January 2027' })).toBeTruthy()
  window.history.replaceState(null, '', '/')
})

test('a calendar draws its own tasks, which the board does not hand to another one', () => {
  saved = { ...DEFAULTS, tasks: [{ key: 'DEV-1', source: 'jira' }] }
  render(<Module readOnly={false} board={[]} />)
  expect(screen.getByRole('button', { name: /DEV-1 Load test/ })).toBeTruthy()
  expect(screen.queryByText('Fix rounding')).toBeNull()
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
  // A task the board has without dates takes the day in one click.
  press('DEV-4 No plan yet')
  expect(saved.plan).toEqual({ 'jira:DEV-4': { start: '2026-12-30', end: '2026-12-30' } })
  unmount()
  const viewer = show(true).container
  fireEvent.click(viewer.querySelector(`[data-day="${parseDay('2026-12-30')}"]`)!)
  expect(screen.queryByText(/^Starts/)).toBeNull()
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
  press('Follow tracker dates')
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
  // What a calendar holds itself stays with it.
  const content = { tasks: [{ key: 'DEV-4', source: 'jira' }] }
  const calendar = { id: 'c', type: 'module', ...at, data: { kind: 'calendar', content } }
  const refs = boardRefs([...nodes, calendar as AppNode])
  expect(tasksOf(refs, ALL).map((t) => t.key)).toEqual(['DEV-1'])
})
