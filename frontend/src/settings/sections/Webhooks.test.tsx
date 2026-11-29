import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Webhooks } from '@/settings/sections/Webhooks'

afterEach(() => vi.unstubAllGlobals())

const hook = {
  id: 'h1',
  name: 'Unit people',
  kind: 'people',
  paused: false,
  created_at: '2026-11-29T10:00:00+00:00',
}

function show(history = true) {
  let hooks: (typeof hook)[] = []
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/webhooks' && init?.method === 'POST') {
      hooks = [hook]
      return Response.json({ webhook: hook, secret: 'tikohook_secret' }, { status: 201 })
    }
    if (url === '/api/webhooks') return Response.json(hooks)
    if (url === '/api/webhooks/h1/deliveries' && !history)
      return Response.json(
        { error: { code: 'internal', message: 'The history did not load.' } },
        { status: 500 },
      )
    if (url === '/api/webhooks/h1/deliveries')
      return Response.json([
        { at: '2026-11-29T10:05:00+00:00', code: 200, summary: { added: 3, changed: 0 } },
        { at: '2026-11-29T10:01:00+00:00', code: 422, summary: { error: 'people[1].key: twice' } },
      ])
    return Response.json({}, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Webhooks />
    </QueryClientProvider>,
  )
  return fetchMock
}

test('a new webhook shows its secret once and its address, then its deliveries', async () => {
  const api = show()
  fireEvent.change(await screen.findByRole('textbox', { name: 'Webhook name' }), {
    target: { value: 'Unit people' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add webhook' }))
  expect(await screen.findByDisplayValue('tikohook_secret')).toBeInTheDocument()
  expect(screen.getByText('Copy this secret now. It is not shown again.')).toBeInTheDocument()
  const sent = api.mock.calls.find(([url, init]) => url === '/api/webhooks' && init?.method)
  expect(JSON.parse(String(sent![1]!.body))).toEqual({ name: 'Unit people', kind: 'people' })
  const address = await screen.findByRole('textbox', { name: 'Address of Unit people' })
  expect((address as HTMLInputElement).value).toMatch(/\/api\/hooks\/h1$/)
  // An uncopied secret is never replaced by another one.
  expect(screen.getByRole('button', { name: 'New secret for Unit people' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(screen.queryByDisplayValue('tikohook_secret')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'Unit people' }))
  expect(await screen.findByText('3 added')).toBeInTheDocument()
  expect(screen.getByText('people[1].key: twice')).toBeInTheDocument()
})

test('a history that fails to load says so and can be tried again', async () => {
  show(false)
  fireEvent.change(await screen.findByRole('textbox', { name: 'Webhook name' }), {
    target: { value: 'Unit people' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add webhook' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Unit people' }))
  expect(await screen.findByText('The history did not load.')).toBeInTheDocument()
  expect(screen.queryByText('No deliveries yet.')).toBeNull()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
})
