import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Task } from '@/api/tasks'
import { NewTaskForm } from '@/canvas/NewTaskForm'

const task = (number: string, summary: string): Task => ({
  source: 'tiko',
  key: number.padStart(32, '0'),
  number,
  state: 'ok',
  summary,
  status_name: 'To do',
  status_category: 'new',
  type_name: 'Task',
  assignee_name: null,
  priority_name: null,
  updated: null,
  url: '',
  fetched_at: '2027-01-02T00:00:00Z',
})
const VENUE = task('TIKO-2', 'Call the venue')

let kept: Task[]
let calls: [string, Record<string, unknown>][]

beforeEach(() => {
  kept = [VENUE]
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      calls.push([url, body])
      if (url.endsWith('/find')) {
        const word = String(body.query).toLowerCase()
        const tasks = kept.filter(
          (t) => t.summary.toLowerCase().includes(word) || t.number?.toLowerCase() === word,
        )
        return Response.json({ tasks, total: tasks.length })
      }
      if (url.endsWith('/create')) return Response.json({ task: task('TIKO-3', body.title) })
      return Response.json({ task: { ...VENUE, source: 'jira', key: body.ref, number: null } })
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

function show() {
  const onAdd = vi.fn()
  const onDone = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NewTaskForm source="tiko" onAdd={onAdd} onDone={onDone} />
    </QueryClientProvider>,
  )
  const field = screen.getByRole('combobox')
  const type = (value: string) => fireEvent.change(field, { target: { value } })
  return { onAdd, onDone, type, enter: () => fireEvent.keyDown(field, { key: 'Enter' }), field }
}
const made = () => calls.filter(([url]) => url.endsWith('/create')).map(([, body]) => body.title)

test('a name and Enter make a task and put it on the board', async () => {
  const { onAdd, onDone, type, enter } = show()
  type('Write to the band')
  enter()
  await waitFor(() => expect(onDone).toHaveBeenCalled())
  expect(made()).toEqual(['Write to the band'])
  expect(onAdd).toHaveBeenCalledWith([expect.objectContaining({ number: 'TIKO-3' })])
})

test('a task that is there already is offered and not made again', async () => {
  const { onAdd, type, enter, field } = show()
  type('venue')
  await screen.findByText('Already in tiko')
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  enter()
  await waitFor(() => expect(onAdd).toHaveBeenCalledWith([VENUE]))
  expect(made()).toEqual([])
})

test('a number finds its task and never becomes a title', async () => {
  const { onAdd, type, enter } = show()
  type('tiko-2')
  await screen.findByText('Already in tiko')
  enter()
  await waitFor(() => expect(onAdd).toHaveBeenCalledWith([VENUE]))
  expect(made()).toEqual([])
})

test('a key of a tracker typed by habit brings its task', async () => {
  const { onAdd, type, enter } = show()
  type('DEV-12')
  await screen.findByText('Add DEV-12 from your tracker')
  enter()
  await waitFor(() => expect(onAdd).toHaveBeenCalled())
  expect(onAdd.mock.calls[0][0][0]).toMatchObject({ source: 'jira', key: 'DEV-12' })
  expect(made()).toEqual([])
})

test('a refused task keeps what was typed', async () => {
  const { onDone, type, enter, field } = show()
  vi.mocked(fetch).mockImplementation(async () =>
    Response.json({ error: { code: 'task_limit', message: 'Too many tasks.' } }, { status: 409 }),
  )
  type('One more')
  enter()
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many tasks.')
  expect(field).toHaveValue('One more')
  expect(onDone).not.toHaveBeenCalled()
})

test('a title that looks like a key can still be made', async () => {
  const { onDone, type, enter, field } = show()
  type('COVID-19')
  await screen.findByText('Add COVID-19 from your tracker')
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  enter()
  await waitFor(() => expect(onDone).toHaveBeenCalled())
  expect(made()).toEqual(['COVID-19'])
})

test('a number pasted before the search answers takes its own task, not the first one', async () => {
  kept = [task('TIKO-20', 'The last one'), VENUE]
  const { onAdd, type, enter } = show()
  await screen.findByText('The last one')
  type('TIKO-2')
  enter()
  await waitFor(() => expect(onAdd).toHaveBeenCalledWith([VENUE]))
})

test('keys that were not found stay in the field with their reason', async () => {
  const { onAdd, onDone, type, enter, field } = show()
  const answer = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url, init) =>
    String(init?.body).includes('DEV-404')
      ? Response.json(
          { error: { code: 'task_not_found', message: 'No such task.' } },
          { status: 404 },
        )
      : answer(url, init),
  )
  type('DEV-12, DEV-404')
  await screen.findByText('Add 2 tasks from your trackers')
  enter()
  expect(await screen.findByText('DEV-404: No such task.')).toBeInTheDocument()
  expect(onAdd.mock.calls[0][0]).toHaveLength(1)
  expect(field).toHaveValue('DEV-404')
  expect(onDone).not.toHaveBeenCalled()
})
