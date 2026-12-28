import { fireEvent, render, screen, within } from '@testing-library/react'
import { ReactFlowProvider } from '@xyflow/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Task } from '@/api/tasks'
import { DEFAULT_SETTINGS, type CalendarSettings } from '@/calendar/settings'
import { boardRefs, tasksOf } from '@/canvas/node-tasks'
import { ReadOnlyContext } from '@/canvas/readonly'
import { BoardTasksContext, indexTasks } from '@/canvas/tasks-context'
import type { AppNode } from '@/canvas/types'
import { CalendarModule } from '@/modules/calendar/CalendarModule'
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

let saved: CalendarSettings
let id = 0

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 12), toFake: ['Date'] })
  saved = DEFAULT_SETTINGS
  id++
})
afterEach(() => vi.useRealTimers())

function Module({ readOnly }: { readOnly: boolean }) {
  const [content, setContent] = useState(saved)
  return (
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
            host={{} as ModuleHost}
          />
        </BoardTasksContext.Provider>
      </ReadOnlyContext.Provider>
    </ReactFlowProvider>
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
  expect(saved).toBe(DEFAULT_SETTINGS)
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
