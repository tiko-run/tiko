import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
// As text: the image of the web app is built without docs/, where an import would not resolve.
import sheets from '../../../docs/guide/src/data/trackers.json?raw'
import { CardSources } from '@/canvas/Toolbar'
import { MyTracker } from '@/settings/sections/MyTracker'
import {
  isKnownSource,
  isOpaqueKey,
  isWritable,
  prefixNoun,
  sourceLabel,
  sourceMark,
} from '@/sources/registry'

type Answer = { answer: string; by?: string }
type Tracker = {
  id: string
  name: string
  connects: boolean
  readable_key: boolean
  support: { search: Answer; prefixes: Answer; write_status: Answer }
}

const { trackers } = JSON.parse(sheets) as { trackers: Tracker[] }
const works = (answer: Answer) => answer.answer === 'works'
/** Trackers a person connects on any instance. Jira is read when the instance is set to it. */
const anywhere = trackers.filter((t) => t.connects && t.id !== 'jira')

afterEach(() => vi.unstubAllGlobals())

/** Shows a screen to a person who has connected every tracker. */
function show(screenOf: ReactElement, provider = 'jira', prefixes: string[] = []) {
  const tokens = Object.fromEntries(trackers.map((t) => [t.id, 'set']))
  const answers: Record<string, unknown> = {
    '/api/me/tracker': { provider, base_url: 'https://jira.example.com', tokens },
    '/api/me/caldav': { state: 'set', address: 'https://cloud.example.com/', username: 'ann' },
    '/api/me/key-prefixes': { choices: prefixes.map((prefix) => ({ prefix, source: provider })) },
    '/api/me/caldav/lists': { lists: [] },
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Response.json(answers[url] ?? { fields: [], functions: [], keywords: [] }),
    ),
  )
  render(<QueryClientProvider client={new QueryClient()}>{screenOf}</QueryClientProvider>)
}

const me = {
  id: 'u1',
  username: 'ann',
  name: 'Ann Lee',
  role: 'admin' as const,
  server_admin: true,
  workspace: null,
}

test('the web app knows every tracker by the name of its support sheet', () => {
  for (const { id, name, support, readable_key } of trackers) {
    expect(isKnownSource(id), `${id} is missing in sources/registry.ts`).toBe(true)
    expect(sourceMark(id)?.name).toBe(name)
    expect(isOpaqueKey(id), `whether the key of ${id} may be shown`).toBe(!readable_key)
    const by = works(support.search) ? support.search.by : undefined
    expect(sourceMark(id)?.search?.by, `how ${id} is searched`).toBe(by)
    expect(isWritable(id), `whether ${id} takes changes`).toBe(works(support.write_status))
    if (id !== 'demo') expect(prefixNoun(id) !== 'a prefix', id).toBe(works(support.prefixes))
  }
})

test('every tracker a person connects has its form in Connections', async () => {
  show(<MyTracker me={me} />)
  for (const { id, name } of trackers.filter((t) => t.connects)) {
    const row = await screen.findByRole('button', {
      name: new RegExp(`^(Connect|Manage) ${name}$`),
    })
    if (row.getAttribute('aria-expanded') !== 'true') fireEvent.click(row)
    const form = row.parentElement?.querySelector('form')
    expect(form?.querySelector('input'), `${id} has nothing to fill in`).toBeTruthy()
    expect(form?.querySelector('button[type=submit]'), `${id} cannot be saved`).toBeTruthy()
  }
})

test('every tracker that can be searched has a tab in the card tool', async () => {
  show(<CardSources onAdd={vi.fn()} onDone={vi.fn()} />)
  const searched = anywhere.filter((t) => works(t.support.search)).map((t) => t.name)
  await screen.findByRole('radio', { name: 'CalDAV' })
  const tabs = screen.getAllByRole('radio').map((tab) => tab.textContent)
  expect(tabs.toSorted()).toEqual(['Keys and queries', 'tiko', ...searched].toSorted())
})

test('key prefixes offer the tracker of the instance and those that claim a bare key', async () => {
  const claiming = anywhere.filter((t) => works(t.support.prefixes)).map((t) => t.id)
  for (const provider of ['jira', 'demo']) {
    show(<MyTracker me={me} />, provider, ['CORE'])
    await screen.findByRole('radiogroup', { name: 'Tracker for CORE' })
    const offered = screen.getAllByRole('radio').map((option) => option.textContent)
    expect(offered.toSorted()).toEqual([provider, 'tiko', ...claiming].map(sourceLabel).toSorted())
    cleanup()
  }
})
