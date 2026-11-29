import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { BoardSummary } from '@/api/boards'
import { TopBar } from '@/board/TopBar'

const owner = { id: 'u1', name: 'Admin' }
const base = {
  created_at: '2026-10-01T07:00:00Z',
  updated_at: '2026-10-05T07:00:00Z',
  my_role: 'owner',
  owner,
  public: false,
} as const
const boards = [
  { id: 'a', name: 'Q4 goals', ...base },
  { id: 'b', name: 'Team Platform', ...base },
] satisfies BoardSummary[]

afterEach(() => {
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  document.documentElement.classList.remove('dark')
})

function renderBar() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TopBar boards={boards} current={boards[0]} />
    </QueryClientProvider>,
  )
}

const addressBoard = () => new URL(window.location.href).searchParams.get('board')

test('switches boards from the board menu', async () => {
  renderBar()
  fireEvent.keyDown(screen.getByRole('button', { name: /Q4 goals/ }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Team Platform' }))
  expect(addressBoard()).toBe('b')
})

test('goes back to Home from the Home button and from All boards', async () => {
  window.history.replaceState(null, '', '/?board=a')
  renderBar()
  fireEvent.click(screen.getByRole('button', { name: 'Home' }))
  expect(addressBoard()).toBeNull()
  window.history.replaceState(null, '', '/?board=a')
  fireEvent.keyDown(screen.getByRole('button', { name: /Q4 goals/ }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'All boards' }))
  expect(addressBoard()).toBeNull()
})

test('a board just made opens with its name ready to type', async () => {
  window.history.replaceState(null, '', '/?board=a&rename=1')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TopBar boards={boards} current={boards[0]} renameOnOpen />
    </QueryClientProvider>,
  )
  expect(await screen.findByLabelText('Board name')).toHaveValue('Q4 goals')
  expect(new URL(window.location.href).searchParams.has('rename')).toBe(false)
})

test('switches to the dark theme from the main menu', async () => {
  renderBar()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Main menu' }), { key: 'Enter' })
  fireEvent.keyDown(await screen.findByRole('menuitem', { name: 'Theme' }), { key: 'ArrowRight' })
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Dark' }))
  expect(document.documentElement.classList.contains('dark')).toBe(true)
  expect(localStorage.getItem('tiko.theme')).toBe('dark')
})

test('opens the shortcut list with ?', async () => {
  renderBar()
  fireEvent.keyDown(document, { key: '?', code: 'Slash', shiftKey: true })
  const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })
  expect(dialog).toHaveTextContent('Duplicate')
})

test('renames the current board inline', async () => {
  const fetch = vi.fn(
    async () => new Response(JSON.stringify({ ...boards[0], name: 'Q1 goals' }), { status: 200 }),
  )
  vi.stubGlobal('fetch', fetch)
  renderBar()
  fireEvent.keyDown(screen.getByRole('button', { name: /Q4 goals/ }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename board' }))
  const field = await screen.findByLabelText('Board name')
  fireEvent.change(field, { target: { value: 'Q1 goals' } })
  fireEvent.submit(field)
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      '/api/boards/a',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'Q1 goals' }) }),
    ),
  )
  vi.unstubAllGlobals()
})

test('moves a board to the trash only after confirming, then goes Home', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetch)
  window.history.replaceState(null, '', '/?board=a')
  renderBar()
  fireEvent.keyDown(screen.getByRole('button', { name: /Q4 goals/ }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to trash…' }))
  expect(await screen.findByText(/"Q4 goals" waits in the trash for 30 days/)).toBeTruthy()
  expect(fetch).not.toHaveBeenCalledWith('/api/boards/a', expect.anything())
  fireEvent.click(screen.getByRole('button', { name: 'Move to trash' }))
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      '/api/boards/a',
      expect.objectContaining({ method: 'DELETE' }),
    ),
  )
  await waitFor(() => expect(new URL(window.location.href).searchParams.has('board')).toBe(false))
  vi.unstubAllGlobals()
})

test('shows who is signed in and opens settings with mod+comma', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        signed_in: true,
        me: {
          id: 'u1',
          username: 'ann',
          name: 'Ann Lee',
          role: 'member',
          server_admin: false,
          workspace: { id: 'w1', name: 'Default' },
        },
      }),
    ),
  )
  renderBar()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Main menu' }), { key: 'Enter' })
  expect(await screen.findByText('Ann Lee')).toBeInTheDocument()
  expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument()
  fireEvent.keyDown(document.body, { key: 'Escape' })
  fireEvent.keyDown(document, { key: ',', code: 'Comma', metaKey: true, ctrlKey: true })
  await waitFor(() =>
    expect(new URL(window.location.href).searchParams.get('settings')).toBe('profile'),
  )
  vi.unstubAllGlobals()
})

test('a demo visitor sees the demo mark, no Share, and is asked before signing out', async () => {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
    url === '/api/auth/status'
      ? Response.json({
          signed_in: true,
          demo: true,
          me: {
            id: 'u9',
            username: '~0a1b2c3d4e5f',
            name: 'Demo visitor',
            role: 'member',
            server_admin: false,
            workspace: { id: 'w1', name: 'Default' },
            demo_expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
          },
        })
      : new Response(null, { status: 204 }),
  )
  vi.stubGlobal('fetch', fetch)
  renderBar()
  expect(await screen.findByText('Demo · 7 days')).toBeInTheDocument()
  const asked = fetch.mock.calls.length
  fireEvent(window, new Event('focus'))
  await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(asked))
  expect(screen.queryByRole('button', { name: 'Share' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Sign up to keep it' }))
  expect(
    await screen.findByRole('dialog', { name: 'Sign up to keep your boards' }),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.keyDown(screen.getByRole('button', { name: 'Main menu' }), { key: 'Enter' })
  expect(await screen.findByText('Demo visitor')).toBeInTheDocument()
  expect(screen.queryByText('~0a1b2c3d4e5f')).toBeNull()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
  expect(await screen.findByRole('dialog', { name: 'Leave the demo?' })).toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalledWith('/api/auth/logout', expect.anything())
  vi.unstubAllGlobals()
})

test('a viewer sees View only and cannot rename or delete', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TopBar
        boards={[{ ...boards[0], my_role: 'viewer' }]}
        others={[]}
        current={{ ...boards[0], my_role: 'viewer' }}
      />
    </QueryClientProvider>,
  )
  expect(screen.getByText('View only')).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole('button', { name: /Q4 goals/ }), { key: 'Enter' })
  await screen.findByRole('menuitem', { name: 'New board' })
  expect(screen.queryByRole('menuitem', { name: 'Rename board' })).toBeNull()
  expect(screen.queryByRole('menuitem', { name: /Delete board/ })).toBeNull()
})

test('admins find boards shared with no one under Other boards', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TopBar
        boards={[boards[0]]}
        others={[{ ...boards[1], owner: { id: 'u9', name: 'Dana' } }]}
        current={boards[0]}
      />
    </QueryClientProvider>,
  )
  fireEvent.keyDown(screen.getByRole('button', { name: /Q4 goals/ }), { key: 'Enter' })
  expect(await screen.findByText('Other boards')).toBeInTheDocument()
  expect(screen.getByRole('menuitemradio', { name: /Team Platform/ })).toBeInTheDocument()
})

test('Saved copies lists the copies and restores one after a confirmation', async () => {
  const copy = {
    id: 'c1',
    saved_at: '2026-11-20T09:30:00Z',
    by: 'Admin',
    reason: 'key',
    elements: 12,
  }
  const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
    url === '/api/boards/a/copies'
      ? Response.json({ copies: [copy] })
      : new Response(null, { status: 204 }),
  )
  vi.stubGlobal('fetch', fetch)
  renderBar()
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/boards/a/copies', expect.anything()))
  fireEvent.keyDown(screen.getByRole('button', { name: /Q4 goals/ }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Saved copies…' }))
  const list = await screen.findByRole('dialog', { name: 'Saved copies' })
  expect(list).toHaveTextContent("Before Admin's API key changed it")
  expect(list).toHaveTextContent('12 elements')
  expect(list).toHaveTextContent(/Nov 20(, 2026)?, \d{2}:\d{2}/)
  fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
  const confirm = await screen.findByRole('dialog', { name: 'Restore this copy?' })
  expect(confirm).toHaveTextContent('for everyone who has it open')
  expect(fetch).not.toHaveBeenCalledWith('/api/boards/a/copies/c1/restore', expect.anything())
  fireEvent.click(screen.getAllByRole('button', { name: 'Restore' }).at(-1)!)
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      '/api/boards/a/copies/c1/restore',
      expect.objectContaining({ method: 'POST' }),
    ),
  )
  vi.unstubAllGlobals()
})

test('a board without copies has no Saved copies item', async () => {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
    url === '/api/boards/a/copies'
      ? Response.json({ copies: [] })
      : new Response(null, { status: 204 }),
  )
  vi.stubGlobal('fetch', fetch)
  renderBar()
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/boards/a/copies', expect.anything()))
  fireEvent.keyDown(screen.getByRole('button', { name: /Q4 goals/ }), { key: 'Enter' })
  await screen.findByRole('menuitem', { name: 'All boards' })
  expect(screen.queryByRole('menuitem', { name: 'Saved copies…' })).toBeNull()
  vi.unstubAllGlobals()
})

test('a copy saved while the board is open shows up when the board menu opens', async () => {
  let saved: object[] = []
  const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
    url === '/api/boards/a/copies'
      ? Response.json({ copies: saved })
      : new Response(null, { status: 204 }),
  )
  vi.stubGlobal('fetch', fetch)
  renderBar()
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/boards/a/copies', expect.anything()))
  saved = [{ id: 'c1', saved_at: '2026-11-20T09:30:00Z', by: 'Admin', reason: 'key', elements: 3 }]
  fireEvent.keyDown(screen.getByRole('button', { name: /Q4 goals/ }), { key: 'Enter' })
  expect(await screen.findByRole('menuitem', { name: 'Saved copies…' })).toBeInTheDocument()
  vi.unstubAllGlobals()
})
