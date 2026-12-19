import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { ImportPeople } from '@/settings/sections/ImportPeople'

afterEach(() => vi.unstubAllGlobals())

const answer = (dry_run: boolean) => ({
  counts: { added: 1, changed: 1, archived: 1, unarchived: 0, owned_elsewhere: 2 },
  added: ['Bob Stone'],
  changed: ['Cid'],
  archived: ['Old'],
  dry_run,
})

test('an import checks first, shows what changes, then applies the same table', async () => {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    Response.json(answer(JSON.parse(String(init?.body)).dry_run)),
  )
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImportPeople admin />
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Import…' }))
  fireEvent.change(await screen.findByRole('textbox', { name: 'People table' }), {
    target: { value: 'name\tteams\nBob Stone\tCore\nCid\tWeb;Core' },
  })
  expect(screen.getByText('2 people')).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('Archive people added by hand who are not in the table'))
  fireEvent.click(screen.getByRole('button', { name: 'Check' }))
  expect(await screen.findByText('Bob Stone')).toBeInTheDocument()
  expect(screen.getByText('2 come from a webhook and stay as they are.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  const [dry, real] = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
  expect(dry).toEqual({
    people: [
      { name: 'Bob Stone', teams: ['Core'] },
      { name: 'Cid', teams: ['Web', 'Core'] },
    ],
    archive_missing: true,
    dry_run: true,
  })
  expect(real).toEqual({ ...dry, dry_run: false })
})

test('a check is for the table it saw, and its refusal stays under the table', async () => {
  let refuse = true
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    refuse
      ? Response.json(
          { error: { code: 'validation_failed', message: 'people: too many' } },
          { status: 422 },
        )
      : Response.json(answer(JSON.parse(String(init?.body)).dry_run)),
  )
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImportPeople admin />
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Import…' }))
  const box = await screen.findByRole('textbox', { name: 'People table' })
  fireEvent.change(box, { target: { value: 'name\nBob Stone' } })
  fireEvent.click(screen.getByRole('button', { name: 'Check' }))
  expect(await screen.findByText('people: too many')).toBeInTheDocument()
  fireEvent.change(box, { target: { value: 'name\nBob' } })
  expect(screen.queryByText('people: too many')).toBeNull()
  refuse = false
  fireEvent.click(screen.getByRole('button', { name: 'Check' }))
  expect(await screen.findByRole('button', { name: 'Import' })).toBeInTheDocument()
  // Another table after the check needs a check of its own.
  fireEvent.change(box, { target: { value: 'name\nBob\nCid' } })
  expect(screen.queryByRole('button', { name: 'Import' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Check' })).toBeInTheDocument()
})

test('a member imports without archiving the rest', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(answer(true))),
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImportPeople admin={false} />
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Import…' }))
  await screen.findByRole('textbox', { name: 'People table' })
  expect(
    screen.queryByLabelText('Archive people added by hand who are not in the table'),
  ).toBeNull()
})
