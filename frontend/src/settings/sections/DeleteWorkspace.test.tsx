import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Me } from '@/api/auth'
import { loadPage } from '@/lib/page-load'
import { DeleteWorkspace } from './DeleteWorkspace'

vi.mock('@/lib/page-load', () => ({ loadPage: vi.fn() }))

const ME: Me = {
  id: 'u1',
  username: 'mira',
  name: 'Mira',
  role: 'admin',
  server_admin: false,
  workspace: { id: 'birch', name: 'Birch' },
  can_create_workspace: true,
}
const told = { allowed: true, boards: 12, trashed: 3, people: 5 }

function open(closing: object = told, me: Me = ME, refusal?: string) {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith('/closing')) return Response.json(closing)
    return refusal
      ? Response.json({ error: { code: 'forbidden', message: refusal } }, { status: 403 })
      : new Response(null, { status: 204 })
  })
  vi.stubGlobal('fetch', fetch)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <DeleteWorkspace me={me} />
    </QueryClientProvider>,
  )
  return fetch
}

async function ask() {
  fireEvent.click(await screen.findByRole('button', { name: 'Delete…' }))
  return screen.findByRole('dialog', { name: 'Delete Birch?' })
}

beforeEach(() => vi.mocked(loadPage).mockClear())
afterEach(() => vi.unstubAllGlobals())

test('it says what goes, and deletes only once the name is typed', async () => {
  const fetch = open()
  const dialog = await ask()
  expect(dialog).toHaveTextContent('12 boards and 3 in the trash')
  expect(dialog).toHaveTextContent('5 other people lose access.')
  expect(dialog).toHaveTextContent('48 hours')
  const button = within(dialog).getByRole('button', { name: 'Delete' })
  const field = within(dialog).getByRole('textbox', { name: /Type Birch/ })
  expect(button).toBeDisabled()
  fireEvent.change(field, { target: { value: 'birch' } })
  expect(button).toBeDisabled()
  fireEvent.change(field, { target: { value: 'Birch' } })
  fireEvent.click(button)
  await waitFor(() => expect(loadPage).toHaveBeenCalledWith('/'))
  const sent = fetch.mock.calls.find(([url]) => url.endsWith('/workspace/close'))
  expect(JSON.parse(String(sent?.[1]?.body))).toEqual({ name: 'Birch' })
})

// The server counts characters, not UTF-16 units, and keeps a mark that `trim` takes away.
test.each(['😀'.repeat(40), '\uFEFFBirch'])('any name it has can be typed (%#)', async (name) => {
  open(told, { ...ME, workspace: { id: 'birch', name } })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete…' }))
  const dialog = await screen.findByRole('dialog')
  const field = within(dialog).getByRole('textbox')
  // jsdom does not cut a value that is set, only what a browser would type.
  expect(field).not.toHaveAttribute('maxlength')
  fireEvent.change(field, { target: { value: name } })
  expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeEnabled()
})

test('one board and nobody else read as such, and a refusal stays in the dialog', async () => {
  open({ allowed: true, boards: 1, trashed: 0, people: 0 }, ME, 'Only the owner can delete it.')
  const dialog = await ask()
  expect(dialog).toHaveTextContent('1 board, public links')
  expect(dialog).not.toHaveTextContent('access.')
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Birch' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Only the owner')
  expect(loadPage).not.toHaveBeenCalled()
})

test('the workspace the server came with has no such button', async () => {
  const fetch = open({ ...told, allowed: false })
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  expect(screen.queryByRole('button')).toBeNull()
})

test('a server where people create none is not even asked', () => {
  const fetch = open(told, { ...ME, can_create_workspace: undefined })
  expect(fetch).not.toHaveBeenCalled()
  expect(screen.queryByRole('button')).toBeNull()
})
