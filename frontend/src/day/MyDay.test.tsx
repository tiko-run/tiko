import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { MyTasks } from '@/api/day'
import type { Task } from '@/api/tasks'
import { goTo } from '@/lib/navigation'
import { MyDay } from './MyDay'
import { useCardsForMyDay } from './on-board'
import { setMyDay } from './open'
import { sortOut } from './tasks'
import { forgetPlace, readCalendar } from './widgets/DayCalendar'
import { LAYOUT } from './widgets'

const NOW = new Date(2026, 11, 30, 12, 0).getTime()

const task = (
  source: string,
  key: string,
  due: string | null,
  extra: Partial<Task> = {},
): Task => ({
  source,
  key,
  state: 'ok',
  summary: `Task ${key}`,
  status_name: 'To Do',
  status_category: 'new',
  type_name: 'Task',
  assignee_name: 'Ann',
  priority_name: null,
  updated: null,
  url: '',
  fetched_at: '2026-12-30T09:00:00Z',
  due,
  ...extra,
})

const answer = (id: string, tasks: Task[], more: Partial<MyTasks> = {}): MyTasks => ({
  status: { id, name: id, state: 'ok', synced_at: '2026-12-30T08:40:00Z', error: null },
  tasks,
  more: false,
  more_dated: false,
  ...more,
})
const failing = (id: string, code: string, message: string): MyTasks => ({
  ...answer(id, []),
  status: { id, name: id, state: 'error', synced_at: null, error: { code, message } },
})

const refuse = (status: number, code: string) =>
  Response.json({ error: { code, message: 'No.' } }, { status })

let sources: { id: string; name: string; state: string }[]
let tasks: Record<string, MyTasks | Promise<MyTasks>>
let widgets: Record<string, Record<string, unknown>>
let dayFails: boolean
let remindersFail: boolean
let firedTotal: number
/** Holds a write of the settings back until it is let go. */
let hold: Promise<void> | null
const asked: string[] = []
const saved: unknown[] = []

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true })
  asked.length = 0
  saved.length = 0
  widgets = {}
  dayFails = false
  remindersFail = false
  firedTotal = 1
  hold = null
  sources = [
    { id: 'jira', name: 'Jira', state: 'ready' },
    { id: 'linear', name: 'Linear', state: 'ready' },
  ]
  tasks = {
    jira: answer('jira', [
      task('jira', 'APP-1', '2026-12-27'),
      task('jira', 'APP-2', '2027-01-02'),
    ]),
    linear: answer('linear', [task('linear', 'demo/WEB-3', '2026-12-31')]),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      asked.push(path)
      if (path === '/api/me/day') {
        if (init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body))
          saved.push(body.widgets)
          await hold
          widgets = { ...widgets, ...body.widgets }
        } else if (dayFails) return refuse(503, 'unavailable')
        return Response.json({ widgets })
      }
      if (path === '/api/me/tasks') return Response.json({ sources })
      if (path.startsWith('/api/me/tasks/')) {
        const found = tasks[path.split('/')[4]]
        return found ? Response.json(await found) : refuse(404, 'not_found')
      }
      if (path.startsWith('/api/me/reminders') && remindersFail) return refuse(503, 'unavailable')
      if (path.startsWith('/api/me/reminders'))
        return Response.json({
          person: 'u1',
          fired: [
            {
              board: { id: 'b1', name: 'Team board' },
              id: 'r1',
              note: 'Ask QA',
              at: '2026-12-30T08:00:00Z',
              due_at: '2026-12-30T08:00:00Z',
              snoozed_until: null,
              repeat: null,
              watch: null,
              holder: null,
            },
          ],
          fired_total: firedTotal,
          today: [],
          today_total: 0,
          watching: 0,
        })
      return Response.json({ provider: 'jira', refresh_interval_s: 30 })
    }),
  )
  // jsdom lays nothing out: the cells get a size of their own.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)
})

afterEach(() => {
  act(() => setMyDay(false))
  forgetPlace()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  window.history.replaceState(null, '', '/')
})

function Board({ card }: { card?: [string, string] }) {
  useCardsForMyDay((ref) => (card && card[0] === ref ? card[1] : undefined))
  return null
}

function show(card?: [string, string]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <input aria-label="A field" />
      <Board card={card} />
      <MyDay person="u1" />
    </QueryClientProvider>,
  )
}

const press = () => fireEvent.keyDown(document.body, { key: 'd', code: 'KeyD' })
const sheet = () => screen.findByRole('dialog', { name: 'My day' })
const settled = async () => {
  // The sheet's code is fetched once the page has settled.
  await act(() => vi.advanceTimersByTimeAsync(1600))
}

test('D opens it and closes it, and it asks trackers only while it is open', async () => {
  show()
  await settled()
  expect(asked.filter((path) => path.startsWith('/api/me/tasks'))).toEqual([])
  press()
  await sheet()
  await screen.findByRole('button', { name: /1\s*Overdue/ })
  press()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  asked.length = 0
  await act(() => vi.advanceTimersByTimeAsync(120_000))
  expect(asked.filter((path) => path.startsWith('/api/me/tasks'))).toEqual([])
})

test('D in a text field is a letter', async () => {
  show()
  await settled()
  fireEvent.keyDown(screen.getByLabelText('A field'), { key: 'd', code: 'KeyD' })
  await act(() => vi.advanceTimersByTimeAsync(200))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a list open over it keeps D from closing it', async () => {
  show()
  await settled()
  press()
  fireEvent.click(await screen.findByRole('button', { name: /3\s*Open/ }))
  await screen.findByRole('heading', { name: /^Open/ })
  press()
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(await sheet()).toBeInTheDocument()
})

test('three numbers, and what needs attention in its order', async () => {
  show()
  await settled()
  press()
  await screen.findByRole('button', { name: /1\s*Overdue/ })
  expect(screen.getByRole('button', { name: /2\s*Due this week/ })).toBeEnabled()
  const cell = screen.getByRole('region', { name: 'Needs attention' })
  const parts = within(cell).getAllByRole('region')
  expect(parts.map((part) => part.getAttribute('aria-label'))).toEqual([
    'Reminders',
    'Overdue',
    'Due in two days, not started',
  ])
  expect(within(parts[0]).getByText('Ask QA')).toBeInTheDocument()
  expect(within(parts[1]).getByText('3 days late')).toBeInTheDocument()
  expect(within(parts[2]).getByText('Task demo/WEB-3')).toBeInTheDocument()
})

test('a slow tracker holds back no other, and nothing says there are no tasks meanwhile', async () => {
  let release = (_: MyTasks) => {}
  tasks.jira = new Promise((done) => (release = done))
  tasks.linear = answer('linear', [])
  show()
  await settled()
  press()
  await sheet()
  expect(await screen.findByText(/Asking Jira/)).toBeInTheDocument()
  expect(screen.queryByText(/No open tasks/)).toBeNull()
  expect(screen.getByRole('button', { name: /–\s*Overdue/ })).toBeDisabled()
  await act(async () => release(answer('jira', [])))
  expect(await screen.findByText('No open tasks are assigned to you.')).toBeInTheDocument()
})

test('trackers that fail share one place, each with its reason', async () => {
  tasks.jira = failing('jira', 'jira_unauthorized', 'Jira rejected your token.')
  show()
  await settled()
  press()
  fireEvent.click(await screen.findByRole('button', { name: 'Jira is out of date' }))
  expect(await screen.findByText(/Jira rejected your token/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Connect again' })).toBeInTheDocument()
  // The other tracker's task is still here.
  expect(screen.getByRole('button', { name: /1\s*Open/, hidden: true })).toBeInTheDocument()
})

test('two failing trackers are counted', async () => {
  tasks.jira = failing('jira', 'jira_unavailable', 'Jira returned 502')
  tasks.linear = failing('linear', 'tracker_rate_limited', 'Too many requests.')
  show()
  await settled()
  press()
  fireEvent.click(await screen.findByRole('button', { name: '2 trackers are out of date' }))
  expect(await screen.findByText(/Jira returned 502/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Connect again' })).toBeNull()
})

test('numbers are "at least" when a tracker has more', async () => {
  tasks.jira = answer('jira', [task('jira', 'APP-1', '2026-12-27')], { more: true })
  show()
  await settled()
  press()
  expect(await screen.findByRole('button', { name: /2\+\s*Open/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^1\s*Overdue/ })).toBeInTheDocument()
})

test('without a tracker it leads to Connections', async () => {
  sources = [{ id: 'linear', name: 'Linear', state: 'not_connected' }]
  show()
  await settled()
  press()
  fireEvent.click(await screen.findByRole('button', { name: 'Connect a tracker' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'My day' })).toBeNull())
  expect(new URL(window.location.href).searchParams.get('settings')).toBe('tracker')
})

test('the view is kept with the account and is there at once on the next opening', async () => {
  widgets = { calendar: { view: 'month', later: 'kept' } }
  show()
  await settled()
  press()
  await sheet()
  const view = await screen.findByRole('button', { name: 'View: Month' })
  fireEvent.pointerDown(view, { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Quarter' }))
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(saved).toEqual([{ calendar: { view: 'quarter', later: 'kept' } }])
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  press()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  press()
  expect(await screen.findByRole('button', { name: 'View: Quarter' })).toBeInTheDocument()
})

async function pickView(from: string, to: string) {
  const view = await screen.findByRole('button', { name: `View: ${from}` })
  fireEvent.pointerDown(view, { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: to }))
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
}

test('settings that were not read are read before a change is written over them', async () => {
  widgets = { calendar: { view: 'month', off: ['jira'] } }
  dayFails = true
  show()
  await settled()
  press()
  await pickView('Week', 'Quarter')
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(saved).toEqual([])
  dayFails = false
  await pickView('Quarter', 'Month')
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(saved).toEqual([{ calendar: { view: 'month', off: ['jira'] } }])
})

test('a change waits for the one before it to be written', async () => {
  let release = () => {}
  hold = new Promise((done) => (release = done))
  show()
  await settled()
  press()
  await pickView('Week', 'Month')
  await act(() => vi.advanceTimersByTimeAsync(500))
  await pickView('Month', 'Quarter')
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(saved).toEqual([{ calendar: { view: 'month' } }])
  await act(async () => release())
  await waitFor(() => expect(saved).toHaveLength(2))
  expect(saved[1]).toEqual({ calendar: { view: 'quarter' } })
})

test('the tasks of a tracker removed meanwhile go', async () => {
  show()
  await settled()
  press()
  await screen.findByRole('button', { name: /3\s*Open/ })
  delete tasks.jira
  await act(() => vi.advanceTimersByTimeAsync(31_000))
  expect(await screen.findByRole('button', { name: /1\s*Open/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /out of date/ })).toBeNull()
  sources = [{ id: 'linear', name: 'Linear', state: 'not_connected' }]
  await act(() => vi.advanceTimersByTimeAsync(31_000))
  expect(await screen.findByRole('button', { name: 'Connect a tracker' })).toBeInTheDocument()
})

test('reminders that did not load are not "nothing"', async () => {
  remindersFail = true
  tasks = { jira: answer('jira', []), linear: answer('linear', []) }
  show()
  await settled()
  press()
  expect(await screen.findByText('Your reminders did not load.')).toBeInTheDocument()
  expect(screen.queryByText('Nothing needs you right now.')).toBeNull()
  remindersFail = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Ask QA')).toBeInTheDocument()
})

test('reminders beyond those sent are counted', async () => {
  firedTotal = 501
  show()
  await settled()
  press()
  expect(await screen.findByText('Reminders · 501')).toBeInTheDocument()
})

test('the open week is there again in this tab', async () => {
  show()
  await settled()
  press()
  await screen.findByText('Dec 28, 2026 – Jan 3, 2027')
  fireEvent.click(screen.getByRole('button', { name: 'Later' }))
  await screen.findByText('Jan 4 – 10, 2027')
  press()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  press()
  expect(await screen.findByText('Jan 4 – 10, 2027')).toBeInTheDocument()
})

test('a widget that breaks leaves the others', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(LAYOUT.main, 'Component').mockImplementation(() => {
    throw new Error('broken')
  })
  show()
  await settled()
  press()
  expect(await screen.findByText(/Calendar could not be shown/)).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: /1\s*Overdue/ })).toBeInTheDocument()
})

test('a task whose card is on the open board leads to it', async () => {
  show(['jira:APP-1', 'n7'])
  await settled()
  press()
  const cell = await screen.findByRole('region', { name: 'Needs attention' })
  fireEvent.click(await within(cell).findByRole('button', { name: /Task demo\/WEB-3/ }))
  await screen.findByText('Updated')
  expect(screen.queryByRole('button', { name: 'Show on board' })).toBeNull()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  fireEvent.click(await within(cell).findByRole('button', { name: /Task APP-1/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Show on board' }))
  expect(new URL(window.location.href).searchParams.get('element')).toBe('n7')
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'My day' })).toBeNull())
})

test('going to another board closes it', async () => {
  show()
  await settled()
  press()
  await sheet()
  act(() => goTo('b1', { element: 'r1' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('settings nobody can read give the defaults', () => {
  expect(readCalendar({ view: 'decade' }).view).toBe('week')
  expect(readCalendar({ view: 'custom' }).view).toBe('week')
  expect(readCalendar({ view: 'month', off: ['jira'] })).toMatchObject({
    view: 'month',
    off: ['jira'],
  })
})

test('a started task due soon does not need attention', () => {
  const now = Date.UTC(2026, 11, 30) / 86_400_000
  const started = task('jira', 'A-1', '2026-12-31', { status_category: 'indeterminate' })
  const sorted = sortOut(
    [task('jira', 'A-3', null), task('jira', 'A-2', '2026-12-30'), started],
    now,
  )
  expect(sorted.soon.map((t) => t.key)).toEqual(['A-2'])
  expect(sorted.week.map((t) => t.key)).toEqual(['A-2', 'A-1'])
  expect(sorted.open.map((t) => t.key)).toEqual(['A-2', 'A-1', 'A-3'])
  expect(sorted.overdue).toEqual([])
})
