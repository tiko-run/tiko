import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Task, TaskDetails } from '@/api/tasks'
import { CardDetails } from '@/canvas/nodes/CardDetails'
import { GuestContext } from '@/canvas/readonly'

const KEY = 'a'.repeat(32)
const TASK: Task = {
  source: 'tiko',
  key: KEY,
  number: 'TIKO-1',
  state: 'ok',
  summary: 'Call the venue',
  status_name: 'To do',
  status_category: 'new',
  type_name: 'Task',
  assignee_name: null,
  priority_name: null,
  updated: '2027-01-02T00:00:00Z',
  url: '',
  fetched_at: '2027-01-02T00:00:00Z',
  start: '2027-01-10',
  due: null,
}
let stored: TaskDetails
let changes: Record<string, unknown>[]
let refuse: { code: string; message: string; [more: string]: unknown } | null

beforeEach(() => {
  changes = []
  refuse = null
  stored = {
    task: TASK,
    description: 'Ask about the stage.',
    description_version: 4,
    status: 'todo',
    priority: null,
    assignee_id: null,
    assignee_here: false,
    parent: null,
    author_name: 'Mira Holt',
    created_at: '2027-01-02T00:00:00Z',
    done_at: null,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/details')) return Response.json(stored)
      if (url.includes('/directory'))
        return Response.json({ people: [{ id: 'u2', username: 'ben', name: 'Ben Arden' }] })
      if (!url.endsWith('/change')) return Response.json({})
      const body = JSON.parse(String(init?.body))
      changes.push(body)
      if (refuse) return Response.json({ error: refuse }, { status: 409 })
      const { title, description } = body.change
      if (title) stored = { ...stored, task: { ...stored.task, summary: title } }
      if (description !== undefined)
        stored = { ...stored, description, description_version: stored.description_version + 1 }
      return Response.json(stored)
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

function show(guest = false) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <GuestContext.Provider value={guest}>
        <CardDetails task={TASK} />
      </GuestContext.Provider>
    </QueryClientProvider>,
  )
}
const sent = () => changes.map(({ change }) => change)
const chips = () =>
  [...document.querySelectorAll('[data-chip]')].map((chip) => chip.getAttribute('data-chip'))

test('every field has its plate, filled or not, in one order', async () => {
  show()
  expect(chips()).toEqual(['Status', 'Assignee', 'Priority', 'Start', 'Due'])
  expect(screen.getByRole('button', { name: 'Assignee: none' })).toHaveTextContent('Assignee')
  expect(await screen.findByDisplayValue('Ask about the stage.')).toBeInTheDocument()
})

test('a guest reads the task and changes nothing', () => {
  show(true)
  expect(chips()).toEqual([])
  expect(screen.getByText('TIKO-1')).toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalled()
})

test('a picked status shows at once and is the only thing sent', async () => {
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Status: To do' }))
  fireEvent.click(await screen.findByRole('option', { name: 'Done' }))
  expect(screen.getByRole('button', { name: 'Status: Done' })).toBeInTheDocument()
  await waitFor(() => expect(sent()).toEqual([{ status: 'done' }]))
})

test('a refused change goes back', async () => {
  refuse = { code: 'validation_failed', message: 'No.' }
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Priority: none' }))
  fireEvent.click(await screen.findByRole('option', { name: 'High' }))
  await waitFor(() => expect(sent()).toEqual([{ priority: 'high' }]))
  expect(await screen.findByRole('button', { name: 'Priority: none' })).toBeInTheDocument()
})

test('a due day before the start takes the start along', async () => {
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Due: none' }))
  const field = await screen.findByRole('textbox', { name: 'Due' })
  fireEvent.change(field, { target: { value: '2027-01-05' } })
  fireEvent.submit(field.closest('form')!)
  await waitFor(() => expect(sent()).toEqual([{ start: '2027-01-05', due: '2027-01-05' }]))
})

test('an emptied title comes back, and Esc drops what was typed', () => {
  show()
  const title = screen.getByRole('textbox', { name: 'Title' })
  fireEvent.change(title, { target: { value: '  ' } })
  fireEvent.blur(title)
  expect(title).toHaveValue('Call the venue')
  fireEvent.change(title, { target: { value: 'Something else' } })
  fireEvent.keyDown(title, { key: 'Escape' })
  expect(title).toHaveValue('Call the venue')
  expect(sent()).toEqual([])
})

test('words typed are kept when the card closes around them', async () => {
  const { unmount } = show()
  const field = await screen.findByDisplayValue('Ask about the stage.')
  fireEvent.change(field, { target: { value: 'Ask about the stage and the light.' } })
  unmount()
  await waitFor(() =>
    expect(sent()).toEqual([{ description: 'Ask about the stage and the light.' }]),
  )
  expect(changes[0].description_version).toBe(4)
})

test('two descriptions at once: the person picks, and no words are lost', async () => {
  show()
  const field = await screen.findByDisplayValue('Ask about the stage.')
  fireEvent.change(field, { target: { value: 'Mine' } })
  refuse = {
    code: 'description_changed',
    message: 'Changed.',
    description: 'Theirs',
    description_version: 5,
  }
  stored = { ...stored, description: 'Theirs', description_version: 5 }
  fireEvent.blur(field)
  expect(await screen.findByText('Theirs')).toBeInTheDocument()
  expect(field).toHaveValue('Mine')
  refuse = null
  fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(changes.at(-1)).toMatchObject({ change: { description: 'Mine' }, description_version: 5 })
})
