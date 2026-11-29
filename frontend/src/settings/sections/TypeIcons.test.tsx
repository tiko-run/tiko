import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Lightbulb, Layers, CircleCheck } from 'lucide-react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Settings } from '@/api/settings'
import { typeIcon } from '@/canvas/nodes/TaskBits'
import { TypeIcons } from '@/settings/sections/TypeIcons'

afterEach(() => vi.unstubAllGlobals())

test('an own icon wins, whatever the case; a known type keeps its icon; others get the default', () => {
  const own = { hypothesis: 'lightbulb' }
  expect(typeIcon('Hypothesis', own)).toBe(Lightbulb)
  expect(typeIcon('Epic', own)).toBe(Layers)
  expect(typeIcon('Initiative', own)).toBe(CircleCheck)
  expect(typeIcon('Epic', { epic: 'no-such-icon' })).toBe(Layers)
  // Names of Object's own members are no icons and no types.
  expect(typeIcon('Epic', { epic: 'constructor' })).toBe(Layers)
  expect(typeIcon('Constructor', {})).toBe(CircleCheck)
})

const settings = {
  provider: 'jira',
  refresh_interval_s: 30,
  secret_key_configured: true,
  jira: { base_url: null, token_state: 'none', kind: null, start_field: null, child_links: [] },
  public_links: true,
  api_keys: false,
  full_keys: false,
  type_icons: { initiative: 'flag' },
  locked: [],
} as Settings

test('a type gets an icon and leaves it again', async () => {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    Response.json({ ...settings, ...JSON.parse(String(init?.body)) }),
  )
  vi.stubGlobal('fetch', fetchMock)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TypeIcons settings={settings} />
    </QueryClientProvider>,
  )
  fireEvent.change(screen.getByLabelText('Task type'), { target: { value: ' Hypothesis ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalled())
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
    type_icons: { initiative: 'flag', hypothesis: 'lightbulb' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Remove initiative' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ type_icons: {} })
})
