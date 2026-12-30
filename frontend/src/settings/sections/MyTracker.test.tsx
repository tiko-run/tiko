import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { toast } from 'sonner'
import type { Me } from '@/api/auth'
import { MyTracker } from '@/settings/sections/MyTracker'

const me: Me = {
  id: 'u1',
  username: 'ann',
  name: 'Ann Lee',
  role: 'admin',
  server_admin: true,
  workspace: null,
}

afterEach(() => vi.unstubAllGlobals())

function show(tracker: Record<string, unknown>, person = me) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/me/tracker' && init?.method === 'PUT') {
      const source = JSON.parse(String(init.body)).source as string
      const tokens = { ...(tracker.tokens as Record<string, string>), [source]: 'set' }
      return Response.json({ ...tracker, tokens })
    }
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    if (url === '/api/settings/jira/test') return Response.json({ ok: true, user: 'Ann Lee' })
    return Response.json(tracker)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MyTracker me={person} />
    </QueryClientProvider>,
  )
  return fetchMock
}

const jira = {
  provider: 'jira',
  base_url: 'https://jira.example.com',
  tokens: { jira: 'none', github: 'none', caldav: 'none' },
}

test('saves my own token and tests it', async () => {
  const fetchMock = show(jira)
  fireEvent.change(await screen.findByLabelText('Personal access token'), {
    target: { value: ' my-token ' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save token' }))
  expect(await screen.findByText(/Your token is stored/)).toBeInTheDocument()
  const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
  expect(JSON.parse(String(put?.[1]?.body))).toEqual({ token: 'my-token', source: 'jira' })
  fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
  expect(await screen.findByText('Connected as Ann Lee')).toBeInTheDocument()
})

test('says demo tasks need no token', async () => {
  show({ provider: 'demo', base_url: null, tokens: { jira: 'none', github: 'none' } })
  expect(await screen.findByText(/demo tasks, which need no token/)).toBeInTheDocument()
  expect(screen.queryByLabelText('Personal access token')).toBeNull()
})

test('leads an admin from demo tasks to where Jira is chosen, and tells others who to ask', async () => {
  const demo = { provider: 'demo', base_url: null, tokens: { jira: 'none', github: 'none' } }
  show(demo)
  fireEvent.click(await screen.findByRole('button', { name: 'Open Tracker' }))
  expect(new URLSearchParams(window.location.search).get('settings')).toBe('task-source')
  cleanup()
  show(demo, { ...me, role: 'member' })
  expect(await screen.findByText(/ask an admin/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Open Tracker' })).toBeNull()
})

test('asks to enter a token again after the URL changed', async () => {
  show({ ...jira, tokens: { ...jira.tokens, jira: 'unreadable' } })
  // Its form is open at once: the token is what the person came for.
  expect(await screen.findByText(/no longer works here/)).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove token' })).toBeVisible())
})

test('saves and removes my GitHub token on any instance', async () => {
  const fetchMock = show({
    provider: 'demo',
    base_url: null,
    tokens: { jira: 'none', github: 'none' },
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Connect GitHub' }))
  expect(await screen.findByText(/Public issues and pull requests work without one/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Which token to create' })).toHaveAttribute(
    'href',
    'https://docs.tiko.run/github-issues/#your-own-token',
  )
  fireEvent.change(screen.getByLabelText('GitHub token'), { target: { value: ' gh-token ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save GitHub token' }))
  expect(await screen.findByText(/Your token is stored/)).toBeInTheDocument()
  const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
  expect(JSON.parse(String(put?.[1]?.body))).toEqual({ token: 'gh-token', source: 'github' })
  fireEvent.click(screen.getByRole('button', { name: 'Remove GitHub token' }))
  await waitFor(() =>
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/me/tracker?source=github')).toBe(
      true,
    ),
  )
})

test('says whose Todoist account was connected', async () => {
  const success = vi.spyOn(toast, 'success')
  show({
    provider: 'demo',
    base_url: null,
    tokens: { jira: 'none', todoist: 'none' },
    connected_as: 'Ann Example',
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Connect Todoist' }))
  fireEvent.change(screen.getByLabelText('Todoist API token'), { target: { value: 'td' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Todoist API token' }))
  await waitFor(() => expect(success).toHaveBeenCalledWith('Connected as Ann Example'))
})

test('on Jira Cloud asks for my e-mail next to the API token', async () => {
  const fetchMock = show({ ...jira, base_url: 'https://example.atlassian.net', kind: 'cloud' })
  const save = await screen.findByRole('button', { name: 'Save token' })
  fireEvent.change(screen.getByLabelText('API token'), { target: { value: 'api-token' } })
  expect(save).toBeDisabled()
  expect(screen.getByRole('link', { name: 'Create an API token' })).toHaveAttribute(
    'href',
    'https://id.atlassian.com/manage-profile/security/api-tokens',
  )
  fireEvent.change(screen.getByLabelText('Atlassian account e-mail'), {
    target: { value: ' ann.lee@example.com ' },
  })
  fireEvent.click(save)
  expect(await screen.findByText(/Your token is stored/)).toBeInTheDocument()
  const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
  expect(JSON.parse(String(put?.[1]?.body))).toEqual({
    token: 'api-token',
    source: 'jira',
    email: 'ann.lee@example.com',
  })
})

test('saves my Linear key and says who it signs in as', async () => {
  const fetchMock = show({ provider: 'demo', base_url: null, tokens: { linear: 'none' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Connect Linear' }))
  expect(await screen.findByText(/Linear cards show only their keys/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'How to create a key' })).toHaveAttribute(
    'href',
    'https://docs.tiko.run/linear/#your-api-key',
  )
  fireEvent.change(screen.getByLabelText('Linear API key'), { target: { value: ' lin-key ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Linear API key' }))
  expect(await screen.findByText(/Your token is stored/)).toBeInTheDocument()
  const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
  expect(JSON.parse(String(put?.[1]?.body))).toEqual({ token: 'lin-key', source: 'linear' })
})

test('lists remembered key prefixes, switches and removes them', async () => {
  let choices = [{ prefix: 'CORE', source: 'linear' }]
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/me/key-prefixes/')) {
      if (init?.method === 'DELETE') {
        choices = []
        return new Response(null, { status: 204 })
      }
      choices = [{ prefix: 'CORE', source: JSON.parse(String(init?.body)).source as string }]
      return Response.json({ choices })
    }
    if (url === '/api/me/key-prefixes') return Response.json({ choices })
    return Response.json(jira)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MyTracker me={me} />
    </QueryClientProvider>,
  )
  const group = await screen.findByRole('radiogroup', { name: 'Tracker for CORE' })
  expect(within(group).getByRole('radio', { name: /Linear/ })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  fireEvent.click(within(group).getByRole('radio', { name: /Jira/ }))
  await waitFor(() =>
    expect(within(group).getByRole('radio', { name: /Jira/ })).toHaveAttribute(
      'aria-checked',
      'true',
    ),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Forget CORE' }))
  await waitFor(() => expect(screen.queryByText('Key prefixes')).toBeNull())
})
