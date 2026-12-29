import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { setChecklistOpen } from '@/onboarding/checklist-open'
import { HelpButton } from '@/board/HelpButton'

afterEach(() => vi.unstubAllGlobals())
// Its open state is shared, so it would stay open for the next test.
afterEach(() => act(() => setChecklistOpen(false)))

const RELEASES = 'https://github.com/tiko-run/tiko/releases/tag'

function release(version: string, level = 'feature') {
  return { version, url: `${RELEASES}/v${version}`, level, installer: false }
}

function info(overrides: object = {}) {
  return {
    version: '2026.10.6',
    update_check: true,
    latest: null,
    update_available: false,
    level: null,
    newer: [],
    installer: false,
    ...overrides,
  }
}

function renderWith(body: object, ...more: object[]) {
  const answers = [body, ...more]
  const fetch = vi.fn(
    // Getting started asks for its own state too; only version requests use up the answers.
    async (url: string, _init?: RequestInit) =>
      url.includes('/version')
        ? new Response(JSON.stringify(answers.shift() ?? body), { status: 200 })
        : new Response('null', { status: 500 }),
  )
  vi.stubGlobal('fetch', fetch)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HelpButton />
    </QueryClientProvider>,
  )
  return fetch
}

test('shows the running version and project links', async () => {
  renderWith(info({ latest: release('2026.10.6') }))
  fireEvent.click(screen.getByRole('button', { name: 'Help' }))
  expect(await screen.findByRole('link', { name: 'v2026.10.6' })).toHaveAttribute(
    'href',
    `${RELEASES}/v2026.10.6`,
  )
  expect(screen.getByRole('link', { name: /GitHub/ })).toHaveAttribute(
    'href',
    'https://github.com/tiko-run/tiko',
  )
  expect(screen.getByRole('link', { name: 'Report a bug or idea' })).toHaveAttribute(
    'href',
    'https://github.com/tiko-run/tiko/issues/new/choose',
  )
  expect(screen.queryByText(/is available/)).toBeNull()
  expect(screen.getByText('You are on the latest version')).toBeInTheDocument()
})

test('lists the missed releases with their levels', async () => {
  renderWith(
    info({
      latest: release('2026.11.2'),
      update_available: true,
      level: 'hotfix',
      newer: [release('2026.11.2'), release('2026.11.1', 'hotfix')],
    }),
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Help, update available' }))
  expect(await screen.findByText('2 new versions available')).toBeInTheDocument()
  const list = screen.getByRole('list', { name: 'New releases' })
  expect(list).toHaveTextContent('v2026.11.2v2026.11.1Hotfix')
  expect(screen.getByRole('link', { name: 'v2026.11.1' })).toHaveAttribute(
    'href',
    `${RELEASES}/v2026.11.1`,
  )
  expect(screen.queryByText(/security fix/)).toBeNull()
})

test('marks a security update on the button and in the panel', async () => {
  renderWith(
    info({
      latest: release('2026.11.1', 'security'),
      update_available: true,
      level: 'security',
      newer: [release('2026.11.1', 'security')],
    }),
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Help, security update available' }))
  expect(await screen.findByText('Includes a security fix. Update soon.')).toBeInTheDocument()
  expect(screen.getByText('Security')).toBeInTheDocument()
})

test('check now asks the server at once', async () => {
  const fetch = renderWith(
    info(),
    info({ latest: release('2026.11.1'), update_available: true, newer: [release('2026.11.1')] }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Help' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Check now' }))
  expect(await screen.findByText('New version available')).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledWith(
    '/api/version/check',
    expect.objectContaining({ method: 'POST' }),
  )
})

test('no check button when update checks are off', async () => {
  renderWith(info({ update_check: false }))
  fireEvent.click(screen.getByRole('button', { name: 'Help' }))
  expect(await screen.findByRole('link', { name: 'v2026.10.6' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull()
})

test('does not claim the latest version before GitHub answered', async () => {
  renderWith(info())
  fireEvent.click(screen.getByRole('button', { name: 'Help' }))
  expect(await screen.findByText('No answer from GitHub yet')).toBeInTheDocument()
})

test('keeps the reload of a watched update when the new version already answers', async () => {
  const before = info({
    latest: release('2026.11.1'),
    update_available: true,
    newer: [release('2026.11.1')],
  })
  const after = info({ version: '2026.11.1', latest: release('2026.11.1') })
  const running = {
    state: 'running',
    step: 'download',
    target: '2026.11.1',
    downloaded: 0,
    total: 0,
    error: null,
    log: [],
  }
  let status: object = running
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      const body =
        path === '/api/update'
          ? { available: true, hosting: null, status }
          : path === '/api/version/check'
            ? after
            : before
      return new Response(JSON.stringify(body), { status: 200 })
    }),
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HelpButton admin />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Help, update available' }))
  expect(await screen.findByText('Updating to v2026.11.1…')).toBeInTheDocument()
  status = { ...running, state: 'done', step: 'done' }
  fireEvent.click(screen.getByRole('button', { name: 'Check now' }))
  expect(
    await screen.findByRole('button', { name: 'Reload' }, { timeout: 3000 }),
  ).toBeInTheDocument()
})
