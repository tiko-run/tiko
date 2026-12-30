import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Task } from '@/api/tasks'
import { trackersOf } from '@/calendar/groups'
import { CardDetails } from '@/canvas/nodes/CardDetails'
import { CardSources } from '@/canvas/Toolbar'
import { nameHolder } from '@/timers/holder'
import { describeWatch } from '@/timers/timer'

const ID = '6X7rM8997g3RQmvh'
const LINK = `https://app.todoist.com/app/task/buy-milk-${ID}`

const task: Task = {
  source: 'todoist',
  key: ID,
  state: 'ok',
  summary: 'Buy milk',
  status_name: 'To do',
  status_category: 'new',
  type_name: 'Home',
  assignee_name: null,
  priority_name: 'P1',
  updated: null,
  url: LINK,
  fetched_at: '2026-12-30T07:00:00Z',
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function open() {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url === '/api/me/tracker') {
      const tokens = { jira: 'none', github: 'none', linear: 'none', todoist: 'set' }
      return Response.json({ provider: 'demo', base_url: null, tokens })
    }
    if (url === '/api/me/caldav') return Response.json({ state: 'none' })
    if (url === '/api/tasks/resolve') return Response.json({ task })
    return Response.json({ tasks: [task], total: 1, estimated: false, more: false })
  })
  vi.stubGlobal('fetch', fetchMock)
  const onAdd = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CardSources onAdd={onAdd} onDone={vi.fn()} />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('radio', { name: 'Todoist' }))
  const sent = (path: string) =>
    fetchMock.mock.calls
      .filter(([url]) => url === path)
      .map(([, init]) => JSON.parse(String(init?.body)))
  return { field: screen.getByLabelText('Task links or a filter'), onAdd, sent, fetchMock }
}

test.each(['today', '#Work & 7 days', 'search: word', 'p1 | overdue'])(
  'the Todoist tab takes "%s" as a filter',
  async (filter) => {
    const { field, onAdd, sent } = await open()
    fireEvent.change(field, { target: { value: filter } })
    fireEvent.submit(field)
    await waitFor(() => expect(onAdd).toHaveBeenCalled())
    expect(sent('/api/tasks/search')).toEqual([{ jql: filter, limit: 50, source: 'todoist' }])
    expect(sent('/api/tasks/resolve')).toEqual([])
  },
)

test('links in the Todoist tab are tasks', async () => {
  const { field, onAdd, sent } = await open()
  fireEvent.change(field, { target: { value: `${LINK} ${LINK.replace('milk', 'bread')}` } })
  fireEvent.submit(field)
  await waitFor(() => expect(onAdd).toHaveBeenCalled())
  expect(sent('/api/tasks/search')).toEqual([])
  expect(sent('/api/tasks/resolve').length).toBeGreaterThan(0)
})

test('a filter is not counted while typing and nothing is suggested for it', async () => {
  const { field, sent, fetchMock } = await open()
  fireEvent.change(field, { target: { value: '#Work &' } })
  await new Promise((done) => setTimeout(done, 700))
  expect(sent('/api/tasks/search')).toEqual([])
  expect(fetchMock.mock.calls.some(([url]) => /jql.*source=todoist/.test(url))).toBe(false)
  expect(screen.queryByRole('listbox')).toBeNull()
})

test('the id of a task is in no text about it', () => {
  const { container } = render(<CardDetails task={task} />)
  expect(container.textContent).toContain('Home')
  expect(container.textContent).not.toContain('Unassigned')
  const words = [
    container.textContent,
    describeWatch({ key: ID, source: 'todoist', status: 'To do' }),
    describeWatch({ key: ID, source: 'todoist', status: 'To do', changedTo: 'Done' }),
    nameHolder({ type: 'task_card', data: { key: ID, source: 'todoist' } }, () => undefined),
    JSON.stringify(trackersOf([task, { ...task, key: `j` }])),
  ].join()
  expect(words).not.toContain(ID.slice(0, -1))
})
