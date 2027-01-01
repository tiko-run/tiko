import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { Accounts } from '@/settings/sections/Accounts'

const me = {
  id: 'u1',
  username: 'admin',
  name: 'Admin',
  role: 'admin' as const,
  server_admin: true,
  workspace: { id: 'w1', name: 'Default' },
}
const account = {
  id: 'u1',
  username: 'admin',
  name: 'Admin',
  server_admin: true,
  disabled: false,
  in_workspace: true,
  last_sign_in_at: null,
  created_at: '2026-10-08T10:00:00+00:00',
}
const dan = {
  ...account,
  id: 'u2',
  username: 'dan',
  name: 'Dan Example',
  server_admin: false,
  in_workspace: false,
}
const reset = {
  id: 'i2',
  kind: 'reset',
  role: null,
  username: 'dan',
  expires_at: '2026-10-21T10:00:00+00:00',
  created_at: '2026-10-20T10:00:00+00:00',
}

afterEach(() => vi.unstubAllGlobals())

function mockApi(change: object = {}, later = change) {
  let read = 0
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/accounts')
      return Response.json({ accounts: [account, { ...dan, ...(read++ ? later : change) }] })
    if (url === '/api/accounts/u2' && init?.method === 'PATCH')
      return Response.json({ ...dan, ...JSON.parse(String(init.body)) })
    if (url === '/api/accounts/u2/reset')
      return Response.json({ invite: reset, url: '/?reset=tok9' }, { status: 201 })
    return Response.json({}, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Accounts me={me} />
      <Toaster />
    </QueryClientProvider>,
  )
  return fetchMock
}

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: `Actions for ${name}` }), { key: 'Enter' })
}

test('lists every account with whether it is in a workspace', async () => {
  mockApi()
  expect(await screen.findByText('Dan Example')).toBeInTheDocument()
  expect(screen.getByText('No workspace')).toBeInTheDocument()
  expect(screen.getByText('Server admin')).toBeInTheDocument()
})

test('disables an account', async () => {
  const fetchMock = mockApi()
  await screen.findByText('Dan Example')
  openMenu('Dan Example')
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }))
  await waitFor(() =>
    expect(fetchMock.mock.calls.some(([url, init]) => url === '/api/accounts/u2' && init)).toBe(
      true,
    ),
  )
  expect(await screen.findByText('Dan Example disabled')).toBeInTheDocument()
})

test('says who gets the workspaces of an owner before disabling them', async () => {
  const fetchMock = mockApi({ passes_on: [{ workspace: 'Birch', to: 'Eve Example' }] })
  const sent = () => fetchMock.mock.calls.some(([url, init]) => url === '/api/accounts/u2' && init)
  await screen.findByText('Dan Example')
  openMenu('Dan Example')
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable…' }))
  expect(await screen.findByText('Eve Example becomes the owner of Birch.')).toBeInTheDocument()
  expect(sent()).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Disable' }))
  await waitFor(() => expect(sent()).toBe(true))
})

test('asks about an account that came to own a workspace since the list was read', async () => {
  const fetchMock = mockApi({}, { passes_on: [{ workspace: 'Birch', to: 'Eve Example' }] })
  await screen.findByText('Dan Example')
  openMenu('Dan Example')
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }))
  expect(await screen.findByText('Eve Example becomes the owner of Birch.')).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([url, init]) => url === '/api/accounts/u2' && init)).toBe(false)
})

test('makes a reset link and shows it once, in focus so a long list scrolls to it', async () => {
  mockApi()
  await screen.findByText('Dan Example')
  openMenu('Dan Example')
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Reset password' }))
  const link = await screen.findByLabelText('Link')
  expect(link).toHaveValue(`${window.location.origin}/?reset=tok9`)
  await waitFor(() => expect(link).toHaveFocus())
})

test('the server admin cannot disable themselves', async () => {
  mockApi()
  await screen.findByText('Dan Example')
  openMenu('Admin')
  expect(await screen.findByRole('menuitem', { name: 'Reset password' })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: 'Disable' })).not.toBeInTheDocument()
})
