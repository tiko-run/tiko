import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { TaskSource } from '@/settings/sections/TaskSource'

afterEach(() => vi.unstubAllGlobals())

const settings = {
  provider: 'jira',
  refresh_interval_s: 30,
  secret_key_configured: true,
  jira: {
    base_url: 'https://jira.example.com',
    token_state: 'set',
    kind: 'dc',
    start_field: 'customfield_10022',
    child_links: ['link:10500:out'],
  },
  public_links: true,
  locked: [],
}

function show(saved = settings, current = settings) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/settings/jira/date-fields')
      return Response.json([
        { id: 'customfield_10015', name: 'Start date' },
        { id: 'customfield_10022', name: 'Target start' },
      ])
    if (url === '/api/settings/jira/link-types')
      return Response.json([
        { id: 'link:10500:out', name: 'is parent of' },
        { id: 'link:10500:in', name: 'is child of' },
      ])
    return Response.json(init?.method === 'PUT' ? saved : current)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TaskSource />
    </QueryClientProvider>,
  )
  return fetchMock
}

test('the chosen start field is shown by its name and saved with the form', async () => {
  const fetchMock = show()
  expect(await screen.findByText('Target start')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({ method: 'PUT' }),
    ),
  )
  const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!
  expect(JSON.parse(String(put[1]!.body)).jira_start_field).toBe('customfield_10022')
})

test('a new Jira URL hides the field until it is saved', async () => {
  show()
  const url = await screen.findByLabelText('Jira address')
  fireEvent.change(url, { target: { value: 'https://other.example.com' } })
  expect(screen.queryByText('Start date field')).not.toBeInTheDocument()
})

test('links that count as children show by name and save with the form', async () => {
  const fetchMock = show()
  expect(await screen.findByText('is parent of')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({ method: 'PUT' }),
    ),
  )
  const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!
  expect(JSON.parse(String(put[1]!.body)).jira_child_links).toEqual(['link:10500:out'])
})

test('a saved link type Jira no longer lists can be unticked', async () => {
  const gone = {
    ...settings,
    jira: { ...settings.jira, child_links: ['link:1:out', 'link:999:out'] },
  }
  const fetchMock = show(gone, gone)
  fireEvent.pointerDown(
    await screen.findByRole('button', { name: /Links that count as children/ }),
    { button: 0, ctrlKey: false },
  )
  fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'link:999:out' }))
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await waitFor(() =>
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true),
  )
  const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!
  expect(JSON.parse(String(put[1]!.body)).jira_child_links).toEqual(['link:1:out'])
})
