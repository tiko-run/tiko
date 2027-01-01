import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { loadPage } from '@/lib/page-load'
import { LeaveWorkspace } from '@/settings/sections/LeaveWorkspace'

vi.mock('@/lib/page-load', () => ({ loadPage: vi.fn() }))

const me = {
  id: 'u1',
  username: 'fay',
  name: 'Fay Example',
  role: 'member' as const,
  server_admin: false,
  workspace: { id: 'birch', name: 'Birch' },
  workspaces: [
    { id: 'acme', name: 'Acme', role: 'member' as const },
    { id: 'birch', name: 'Birch', role: 'member' as const },
  ],
}
const dan = { boards: 3, owner_id: 'u2', owner_name: 'Dan Example', alone: false }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.mocked(loadPage).mockClear()
})

function show(told: object | (() => Response), left = () => new Response(null, { status: 204 })) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'DELETE' ? left() : typeof told === 'function' ? told() : Response.json(told),
  )
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LeaveWorkspace me={me} />
      <Toaster />
    </QueryClientProvider>,
  )
  return () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE').length
}

test('says how many boards go to whom, then leaves', async () => {
  const sent = show(dan)
  fireEvent.click(await screen.findByRole('button', { name: 'Leave…' }))
  expect(await screen.findByText('Leave Birch?')).toBeInTheDocument()
  expect(screen.getByText(/Your 3 boards there pass to Dan Example\./)).toBeInTheDocument()
  expect(sent()).toBe(0)
  fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
  await waitFor(() => expect(loadPage).toHaveBeenCalledWith('/'))
  expect(sent()).toBe(1)
})

test('asks with what is true at that moment, and not at all when it is not known', async () => {
  let now: () => Response = () => Response.json(dan)
  show(() => now())
  const leave = await screen.findByRole('button', { name: 'Leave…' })
  now = () => Response.json({ error: { code: 'internal', message: 'Down' } }, { status: 500 })
  fireEvent.click(leave)
  expect(await screen.findByText('Down')).toBeInTheDocument()
  expect(screen.queryByText('Leave Birch?')).toBeNull()
  now = () => Response.json({ ...dan, boards: 1, owner_name: 'Eve Example' })
  fireEvent.click(leave)
  expect(await screen.findByText(/Your board there passes to Eve Example\./)).toBeInTheDocument()
  expect(screen.queryByText(/Dan Example/)).toBeNull()
})

test('the owner is sent to choose another one first', async () => {
  show({ ...dan, owner_id: 'u1' })
  expect(await screen.findByText(/Make someone else the owner first/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Choose an owner' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Leave…' })).toBeNull()
})

test.each([
  ['an owner who is alone', { ...dan, owner_id: 'u1', alone: true }],
  ['a demo workspace', { ...dan, owner_id: null, owner_name: null }],
])('%s is not offered to leave', async (_, told) => {
  show(told)
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(screen.queryByText('Leave workspace')).toBeNull()
})

test('a refusal is said and nothing is left', async () => {
  const message = 'Hand the workspace over first.'
  show(dan, () => Response.json({ error: { code: 'owner_must_stay', message } }, { status: 409 }))
  fireEvent.click(await screen.findByRole('button', { name: 'Leave…' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Leave' }))
  expect(await screen.findByText(message)).toBeInTheDocument()
  expect(loadPage).not.toHaveBeenCalled()
})
