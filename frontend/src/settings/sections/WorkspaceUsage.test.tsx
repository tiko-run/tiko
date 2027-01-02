import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { WorkspaceUsage } from '@/settings/sections/WorkspaceUsage'

afterEach(() => vi.unstubAllGlobals())

const GB = 1024 ** 3
function show(usage: unknown[], more = {}) {
  const body = { usage, message: null, action: null, ...more }
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(body)),
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <WorkspaceUsage />
    </QueryClientProvider>,
  )
  return { ...view, client }
}

test('says what is taken of each limit, and when it is nearly gone', async () => {
  show(
    [
      { kind: 'boards', used: 10, limit: 10 },
      { kind: 'bytes', used: 0.96 * GB, limit: GB },
      { kind: 'minutes', used: 1, limit: 2 },
    ],
    { message: 'Ask us.', action: { label: 'Contact us', url: 'https://example.com/more' } },
  )
  expect(await screen.findByText('10 of 10')).toBeVisible()
  expect(screen.getByText('Full. What is here keeps working.')).toBeVisible()
  expect(screen.getByRole('meter', { name: 'Media' })).toHaveAttribute(
    'aria-valuetext',
    '983 MB of 1 GB',
  )
  expect(screen.getByText('Nearly full.')).toBeVisible()
  expect(screen.getAllByRole('meter')).toHaveLength(2)
  expect(screen.getByRole('link', { name: 'Contact us' })).toHaveAttribute(
    'href',
    'https://example.com/more',
  )
})

test('is not there without limits', async () => {
  const { container, client } = show([])
  await vi.waitFor(() => expect(client.getQueryState(['usage'])?.status).toBe('success'))
  // The render that follows the answer.
  await act(async () => {})
  expect(container).toBeEmptyDOMElement()
})
