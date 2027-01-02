import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Me } from '@/api/auth'
import { AcceptInvite, readInviteLink } from '@/auth/AcceptInvite'
import { replacePage } from '@/lib/page-load'

vi.mock('@/lib/page-load', () => ({ replacePage: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.mocked(replacePage).mockClear()
  window.history.replaceState(null, '', '/')
})

type Auth = ComponentProps<typeof AcceptInvite>['auth']
const signedOut: Auth = { isPending: false, data: { signed_in: false, me: null } }
const ann: Me = {
  id: 'u2',
  username: 'ann',
  name: 'Ann Lee',
  role: null,
  server_admin: false,
  workspace: null,
}

function show(kind: 'invite' | 'reset', reply: Response, auth: Auth = signedOut) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
    url.endsWith('/accept')
      ? new Response(null, { status: 204 })
      : url.endsWith('/join')
        ? Response.json({ id: 'w2', name: 'Birch', role: 'member' })
        : reply.clone(),
  )
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AcceptInvite link={{ kind, token: 'tok' }} auth={auth} />
    </QueryClientProvider>,
  )
  return fetchMock
}

const anInvite = () => Response.json({ kind: 'invite', role: 'admin', username: null })

test('reads the link from the address', () => {
  window.history.replaceState(null, '', '/?reset=abc')
  expect(readInviteLink()).toEqual({ kind: 'reset', token: 'abc' })
  window.history.replaceState(null, '', '/?board=x')
  expect(readInviteLink()).toBeNull()
})

test('where one click is enough, there is nothing to fill in until the person asks', async () => {
  const ways = {
    password: true,
    mail: true,
    services: ['google'],
    sign_up: 'invite' as const,
    terms_url: '',
    privacy_url: '',
  }
  show('invite', anInvite(), { ...signedOut, data: { ...signedOut.data!, ways } })
  expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Password')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Use a username and password' }))
  expect(screen.getByLabelText('Password')).toBeInTheDocument()
})

test('joins with a username, a name and a password', async () => {
  const fetchMock = show(
    'invite',
    Response.json({ kind: 'invite', role: 'member', username: null }),
  )
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Ann Lee' } })
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ann ' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-enough-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Join tiko' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  const [url, init] = fetchMock.mock.calls[1]
  expect(url).toBe('/api/invites/tok/accept')
  expect(JSON.parse(String(init?.body))).toEqual({
    username: 'ann',
    name: 'Ann Lee',
    password: 'long-enough-password',
  })
})

test('asks only for a new password on a reset link', async () => {
  show('reset', Response.json({ kind: 'reset', role: null, username: 'ann' }))
  expect(await screen.findByText('Set a new password for ann.')).toBeInTheDocument()
  expect(screen.getByLabelText('New password')).toBeInTheDocument()
  expect(screen.queryByLabelText('Username')).not.toBeInTheDocument()
})

test('says when a link has expired', async () => {
  const message = 'This invite link has expired. Ask your admin for a new one.'
  show('invite', Response.json({ error: { code: 'invite_expired', message } }, { status: 410 }))
  expect(await screen.findByText(message)).toBeInTheDocument()
})

test('someone who joined already is let in, not told the link expired', async () => {
  const message = 'This invite link has expired. Ask your admin for a new one.'
  const me = { ...ann, role: 'member' as const, workspace: { id: 'w1', name: 'Default' } }
  const fetchMock = show(
    'invite',
    Response.json({ error: { code: 'invite_expired', message, workspace: 'w1' } }, { status: 410 }),
    { isPending: false, data: { signed_in: true, me } },
  )
  await waitFor(() => expect(replacePage).toHaveBeenCalledWith('/w/w1'))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(message)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Go to sign in' })).toBeNull()
})

test('an expired invite into another workspace says so, and never opens their own', async () => {
  const message = 'This invite link has expired. Ask your admin for a new one.'
  const me = { ...ann, workspaces: [{ id: 'w1', name: 'Acme', role: 'member' as const }] }
  show('invite', Response.json({ error: { code: 'invite_expired', message } }, { status: 410 }), {
    isPending: false,
    data: { signed_in: true, me },
  })
  expect(await screen.findByText(message)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Open tiko' })).toBeInTheDocument()
  expect(replacePage).not.toHaveBeenCalled()
})

test('a signed-in person outside a workspace joins with their account', async () => {
  const fetchMock = show('invite', anInvite(), {
    isPending: false,
    data: { signed_in: true, me: ann },
  })
  expect(
    await screen.findByText('You are invited to a workspace as an admin. Join as Ann Lee?'),
  ).toBeInTheDocument()
  expect(screen.queryByLabelText('Username')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Join' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  expect(fetchMock.mock.calls[1][0]).toBe('/api/invites/tok/join')
})

const toBirch = () =>
  Response.json({
    kind: 'invite',
    role: 'member',
    username: null,
    workspace: { id: 'w2', name: 'Birch' },
  })
const acme = { id: 'w1', name: 'Acme', role: 'member' as const }

test('someone in another workspace joins with the account they have', async () => {
  const me = { ...ann, workspaces: [acme] }
  const fetchMock = show('invite', toBirch(), { isPending: false, data: { signed_in: true, me } })
  expect(await screen.findByText('You are invited to Birch. Join as Ann Lee?')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Join' }))
  await waitFor(() => expect(replacePage).toHaveBeenCalledWith('/w/w2'))
  expect(fetchMock.mock.calls[1][0]).toBe('/api/invites/tok/join')
})

test('someone in it already is offered to open it, and the link is not used', async () => {
  const me = { ...ann, workspaces: [acme, { id: 'w2', name: 'Birch', role: 'member' as const }] }
  show('invite', toBirch(), { isPending: false, data: { signed_in: true, me } })
  expect(await screen.findByText('You are already in Birch.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument()
})

test('a demo visitor is told to sign up first', async () => {
  const me = { ...ann, workspaces: [acme], demo_expires_at: '2027-01-01T00:00:00Z' }
  show('invite', toBirch(), { isPending: false, data: { signed_in: true, me } })
  expect(await screen.findByText(/^Sign up to join Birch/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument()
})

test('a newcomer sees which workspace the invite is to', async () => {
  show('invite', toBirch())
  expect(
    await screen.findByText('You are invited to Birch. Pick how you sign in.'),
  ).toBeInTheDocument()
})

test('signs in from the invite instead of making a new account', async () => {
  show('invite', anInvite())
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Username')).toBeRequired()
})
