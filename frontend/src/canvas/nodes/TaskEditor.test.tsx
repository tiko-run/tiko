import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Task, TaskDetails } from '@/api/tasks'
import { CardDetails } from '@/canvas/nodes/CardDetails'
import { GuestContext } from '@/canvas/readonly'

let made = 0
let TASK: Task
const task = (): Task => ({
  source: 'tiko',
  // A new one each time: the page remembers what it wrote to a task.
  key: String(++made).padStart(32, '0'),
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
})
let stored: TaskDetails
let changes: Record<string, unknown>[]
// Answers wait here when a test holds them; the server has stored the change by then.
let held: (() => void)[] | null
let refuse: { code: string; message: string; [more: string]: unknown } | null

beforeEach(() => {
  TASK = task()
  changes = []
  refuse = null
  held = null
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
      const answer = async (body: unknown, status = 200) => {
        const text = JSON.stringify(body)
        if (held) await new Promise<void>((resolve) => held!.push(resolve))
        return new Response(text, { status, headers: { 'content-type': 'application/json' } })
      }
      if (url.endsWith('/details')) return answer(stored)
      if (url.includes('/directory'))
        return Response.json({ people: [{ id: 'u2', username: 'ben', name: 'Ben Arden' }] })
      if (!url.endsWith('/change')) return Response.json({})
      const body = JSON.parse(String(init?.body))
      changes.push(body)
      if (refuse) return answer({ error: refuse }, 409)
      const { title, description, status } = body.change
      if (description !== undefined && body.description_version !== stored.description_version) {
        const { description: theirs, description_version } = stored
        const code = 'description_changed'
        return answer(
          { error: { code, message: 'Changed.', description: theirs, description_version } },
          409,
        )
      }
      stored = { ...stored, task: { ...stored.task, fetched_at: new Date().toISOString() } }
      if (title) stored.task.summary = title
      if (status === 'done')
        stored.task = { ...stored.task, status_name: 'Done', status_category: 'done' }
      if (description !== undefined && description !== stored.description)
        stored = { ...stored, description, description_version: stored.description_version + 1 }
      return answer(stored)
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

const type = (field: HTMLElement, value: string) => {
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}
const release = () =>
  waitFor(() => expect(held!.length).toBeGreaterThan(0)).then(() => held!.shift()!())
const openCard = async () => {
  const shown = show()
  return { ...shown, field: await screen.findByDisplayValue('Ask about the stage.') }
}
const somebodyWrites = () => {
  stored = { ...stored, description: 'Theirs', description_version: 9 }
}

test('two descriptions at once: the person picks', async () => {
  const { field } = await openCard()
  somebodyWrites()
  type(field, 'Mine')
  expect(await screen.findByText('Theirs')).toBeInTheDocument()
  expect(field).toHaveValue('Mine')
  fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(stored.description).toBe('Mine')
})

test('words in a conflict are offered when the card closes', async () => {
  const error = vi.spyOn(toast, 'error')
  const { field, unmount } = await openCard()
  somebodyWrites()
  type(field, 'Mine')
  await screen.findByText('Theirs')
  unmount()
  expect(error).toHaveBeenCalledWith('Description not saved', expect.anything())
})

test('writing on before the first save answers is no conflict with oneself', async () => {
  const { field } = await openCard()
  held = []
  type(field, 'One')
  type(field, 'One two')
  await release()
  await release()
  await waitFor(() => expect(stored.description).toBe('One two'))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(field).toHaveValue('One two')
})

test('a description taken back before its save answers is taken back', async () => {
  const { field } = await openCard()
  held = []
  type(field, 'Other')
  type(field, 'Ask about the stage.')
  await release()
  await release()
  await waitFor(() => expect(stored.description_version).toBe(6))
  expect(stored.description).toBe('Ask about the stage.')
})

test('a slow description does not take a later status back', async () => {
  const { field } = await openCard()
  held = []
  type(field, 'Other')
  fireEvent.click(screen.getByRole('button', { name: 'Status: To do' }))
  fireEvent.click(await screen.findByRole('option', { name: 'Done' }))
  // The second waits for the answer of the first.
  await waitFor(() => expect(held).toHaveLength(1))
  expect(sent()).toEqual([{ description: 'Other' }])
  await release()
  await release()
  await waitFor(() => expect(stored.task.status_name).toBe('Done'))
  await act(async () => {})
  expect(screen.getByRole('button', { name: 'Status: Done' })).toBeInTheDocument()
  expect(field).toHaveValue('Other')
})

test('a read that began before a change does not bring the old task back', async () => {
  held = []
  show()
  await waitFor(() => expect(held).toHaveLength(1))
  const late = held.shift()!
  held = null
  fireEvent.click(screen.getByRole('button', { name: 'Status: To do' }))
  fireEvent.click(await screen.findByRole('option', { name: 'Done' }))
  await screen.findByDisplayValue('Ask about the stage.')
  late()
  await act(async () => {})
  expect(screen.getByRole('button', { name: 'Status: Done' })).toBeInTheDocument()
})
