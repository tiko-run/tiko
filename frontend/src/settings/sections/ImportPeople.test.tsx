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
      <ImportPeople />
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
