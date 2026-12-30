import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { MyReminder, MyReminders } from '@/api/reminders'
import { Home } from './Home'
import { toastUndo } from '@/lib/toast'
import { byBoard, markOf, readBeforeHome, reminderTitle, shownAt } from './reminders'

vi.mock('@/lib/toast', async (original) => ({ ...(await original<object>()), toastUndo: vi.fn() }))

const NOW = new Date(2026, 11, 30, 12, 0).getTime()
const MINUTE = 60_000

function reminder(id: string, minutes: number, extra: Partial<MyReminder> = {}): MyReminder {
  const at = new Date(NOW + minutes * MINUTE).toISOString()
  return {
    board: { id: 'b1', name: 'Team board' },
    id,
    note: id,
    at,
    due_at: at,
    snoozed_until: null,
    repeat: null,
    watch: null,
    holder: null,
    ...extra,
  }
}

function list(fired: MyReminder[], today: MyReminder[] = [], more: Partial<MyReminders> = {}) {
  return {
    person: 'u1',
    fired,
    fired_total: fired.length,
    today,
    today_total: today.length,
    watching: 0,
    ...more,
  }
}

const board = {
  id: 'b1',
  name: 'Team board',
  created_at: '2026-10-01T09:00:00Z',
  updated_at: '2026-10-20T09:00:00Z',
  my_role: 'owner' as const,
  owner: { id: 'u1', name: 'Ann' },
  public: false,
}

let answer: (path: string) => Promise<Response>
let marked: { path: string; changes: { id: string; expect: object; to: object }[] }[] = []
let skipped: Record<string, string> = {}
const asked: string[] = []

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true })
  asked.length = 0
  marked = []
  skipped = {}
  vi.mocked(toastUndo).mockClear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        const { changes } = JSON.parse(String(init.body)) as (typeof marked)[number]
        marked.push({ path, changes })
        const changed = changes.map((c) => c.id).filter((id) => !(id in skipped))
        return Response.json({ changed, skipped })
      }
      if (path.startsWith('/api/me/reminders')) {
        asked.push(path)
        return answer(path)
      }
      if (path === '/api/folders') return Response.json({ folders: [] })
      if (path === '/api/trash') return Response.json({ boards: [] })
      return Response.json({ signed_in: true, me: null })
    }),
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
  window.history.replaceState(null, '', '/')
})

function renderHome() {
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <Home boards={[board]} others={[]} />
    </QueryClientProvider>,
  )
  return client
}

const hidden = () => !!document.querySelector('.invisible')

test('shows three of a hundred and how many more there are', async () => {
  const fired = Array.from({ length: 50 }, (_, i) => reminder(`r${i}`, -i - 1))
  answer = async () => Response.json(list(fired, [], { fired_total: 100 }))
  renderHome()
  const group = await screen.findByRole('region', { name: 'Needs attention' })
  expect(within(group).getAllByRole('link')).toHaveLength(3)
  expect(within(group).getByText('100')).toBeInTheDocument()
  expect(within(group).getByText('97 more went off')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Later today' })).toBeNull()
})

test('a click opens the board at the reminder', async () => {
  answer = async () => Response.json(list([], [reminder('sync', 240)]))
  renderHome()
  const link = await screen.findByRole('link', { name: /sync/ })
  expect(link).toHaveTextContent('syncTeam board · 16:00')
  fireEvent.click(link)
  const address = new URL(window.location.href).searchParams
  expect([address.get('board'), address.get('element')]).toEqual(['b1', 'sync'])
})

test('the boards are drawn once it is known whether there is a block', async () => {
  let reply = (_: Response) => {}
  answer = () => new Promise((done) => (reply = done))
  renderHome()
  expect(hidden()).toBe(true)
  await waitFor(() => expect(asked).toHaveLength(1))
  await act(async () => reply(Response.json(list([]))))
  await waitFor(() => expect(hidden()).toBe(false))
  expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull()
})

test('a slow list does not hold the boards, and does not push them later', async () => {
  let reply = (_: Response) => {}
  answer = () => new Promise((done) => (reply = done))
  renderHome()
  await act(async () => vi.advanceTimersByTime(1_100))
  expect(hidden()).toBe(false)
  await act(async () => reply(Response.json(list([reminder('late', -5)]))))
  expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull()
})

test('a list that fails leaves the boards alone', async () => {
  answer = async () => Response.json({ detail: 'no' }, { status: 500 })
  renderHome()
  await waitFor(() => expect(hidden()).toBe(false))
  expect(screen.getByRole('link', { name: /Team board/ })).toBeInTheDocument()
})

test('the block stays for the visit, and says when nothing is left', async () => {
  answer = async () => Response.json(list([reminder('ask', -5)]))
  const client = renderHome()
  await screen.findByRole('link', { name: /ask/ })
  answer = async () => Response.json(list([]))
  await act(() => client.invalidateQueries({ queryKey: ['reminders'] }))
  expect(await screen.findByText('Nothing left here.')).toBeInTheDocument()
})

test('one due today moves over as its time comes', () => {
  const data = list([reminder('old', -60)], [reminder('soon', 5), reminder('later', 90)])
  const at = (minutes: number) => {
    const { fired, today } = shownAt(data, NOW + minutes * MINUTE)
    return [fired.rows.map((r) => r.id), today.rows.map((r) => r.id)]
  }
  expect(at(0)).toEqual([['old'], ['soon', 'later']])
  expect(at(6)).toEqual([['soon', 'old'], ['later']])
  const four = list(
    [1, 2, 3].map((n) => reminder(`r${n}`, -n)),
    [reminder('soon', 5)],
  )
  expect(shownAt(four, NOW + 6 * MINUTE).fired.more).toBe(1)
})

test.each([
  [{ note: 'Ask QA' }, 'Ask QA'],
  [
    { note: '', watch: { key: 'DEMO-7', status: 'In Progress', changedTo: 'Done' } },
    'DEMO-7 moved to Done',
  ],
  [{ note: ' ', holder: { type: 'sticky', data: {} } }, 'A sticky note'],
  [{ note: '', holder: { type: 'task_card', data: { key: 'DEMO-1' } } }, 'DEMO-1'],
  [
    {
      note: '',
      watch: { key: '6Task00000000001', source: 'todoist', status: 'To do', changedTo: 'Done' },
    },
    'The task moved to Done',
  ],
  [
    {
      note: '',
      holder: { type: 'task_card', data: { key: '6Task00000000001', source: 'todoist' } },
    },
    'A task',
  ],
  [{ note: '' }, 'Reminder'],
])('a row is named by what is known: %o', (extra, title) => {
  expect(reminderTitle(reminder('x', 0, extra))).toBe(title)
})

test('leaving a board names it, and does not wait for a slow answer', async () => {
  answer = () => new Promise(() => {})
  const left = readBeforeHome(new QueryClient(), 'b1')
  await vi.advanceTimersByTimeAsync(300)
  await left
  expect(asked[0]).toContain('left=b1')
})

test('Done takes the row away at once, and Undo asks for the way back', async () => {
  answer = async () => Response.json(list([reminder('ask', -5), reminder('other', -9)]))
  renderHome()
  const done = await screen.findByRole('button', { name: 'Done: ask' })
  done.focus()
  answer = async () => Response.json(list([reminder('other', -9)]))
  fireEvent.click(done)
  await waitFor(() => expect(screen.queryByRole('link', { name: /ask/ })).toBeNull())
  // The keyboard goes on from the next one.
  expect(screen.getByRole('button', { name: 'Done: other' })).toHaveFocus()
  const was = { due_at: reminder('ask', -5).at, snoozed_until: null, done: false }
  await waitFor(() => expect(toastUndo).toHaveBeenCalledWith('"ask" is done', expect.anything()))
  expect(marked).toEqual([
    {
      path: '/api/boards/b1/reminders',
      changes: [{ id: 'ask', repeat: null, expect: was, to: { ...was, done: true } }],
    },
  ])
  await act(async () => vi.mocked(toastUndo).mock.calls[0][1]())
  expect(marked[1].changes).toEqual([
    { id: 'ask', repeat: null, expect: { ...was, done: true }, to: was },
  ])
})

test('Later puts it off to the moment picked', async () => {
  answer = async () => Response.json(list([reminder('ask', -5)]))
  renderHome()
  fireEvent.click(await screen.findByRole('button', { name: 'Later…' }))
  fireEvent.click(await screen.findByRole('button', { name: /^Tomorrow morning/ }))
  await waitFor(() => expect(marked).toHaveLength(1))
  expect(marked[0].changes[0].to).toEqual({
    due_at: reminder('ask', -5).at,
    snoozed_until: new Date(2026, 11, 31, 10).toISOString(),
    done: false,
  })
})

test('one somebody changed meanwhile is not called done', async () => {
  answer = async () => Response.json(list([reminder('ask', -5)]))
  skipped = { ask: 'changed' }
  renderHome()
  fireEvent.click(await screen.findByRole('button', { name: 'Done: ask' }))
  // What is true now comes with the next read.
  await waitFor(() => expect(asked.length).toBeGreaterThan(1))
  expect(toastUndo).not.toHaveBeenCalled()
})

test('Show all lists them by board, folds the old ones and finishes a board at once', async () => {
  const week = 7 * 24 * 60
  const retro = { board: { id: 'b2', name: 'Retro' } }
  const fired = [
    reminder('a', -5),
    reminder('b', -6, retro),
    reminder('c', -7),
    reminder('d', -8),
    reminder('ancient', -week - 60),
  ]
  answer = async () => Response.json(list(fired, [reminder('soon', 60)]))
  renderHome()
  const group = await screen.findByRole('region', { name: 'Needs attention' })
  fireEvent.click(within(group).getByRole('button', { name: 'Show all' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Reminders' }))
  await dialog.findByRole('heading', { name: 'Retro' })
  expect(asked.at(-1)).toContain('limit=500')
  expect(dialog.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
    'Team board',
    'Retro',
    'Later today',
  ])
  expect(dialog.queryByRole('link', { name: /ancient/ })).toBeNull()
  fireEvent.click(dialog.getByRole('button', { name: '1 older than a week' }))
  expect(dialog.getByRole('link', { name: /ancient/ })).toBeInTheDocument()
  fireEvent.click(dialog.getByRole('button', { name: 'Done all 4 on Team board' }))
  await waitFor(() => expect(marked).toHaveLength(1))
  expect(marked[0].changes.map((c) => c.id)).toEqual(['a', 'c', 'd', 'ancient'])
  await waitFor(() => expect(toastUndo).toHaveBeenCalledWith('4 reminders done', expect.anything()))
})

test('a repeating one moves on to its next time, a snooze keeps the set time', () => {
  const daily = reminder('daily', -60, { repeat: 'daily' })
  expect(markOf(daily, 'done', NOW).to).toEqual({
    due_at: new Date(NOW + 23 * 60 * MINUTE).toISOString(),
    snoozed_until: null,
    done: false,
  })
  const later = markOf(daily, NOW + MINUTE, NOW).to
  expect(later.due_at).toBe(daily.due_at)
})

test('boards stand by their latest one', () => {
  const on = (id: string, minutes: number) =>
    reminder(id + minutes, minutes, { board: { id, name: id } })
  const groups = byBoard([on('x', -50), on('y', -2), on('x', -1), on('z', -9)], NOW)
  expect(groups.map((g) => g.board.id)).toEqual(['x', 'y', 'z'])
})
