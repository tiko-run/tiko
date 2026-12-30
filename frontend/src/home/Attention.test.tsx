import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { MyReminder, MyReminders } from '@/api/reminders'
import { Home } from './Home'
import { readBeforeHome, reminderTitle, shownAt } from './reminders'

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

let answer: () => Promise<Response>
const asked: string[] = []

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true })
  asked.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path.startsWith('/api/me/reminders')) {
        asked.push(path)
        return answer()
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
