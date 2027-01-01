import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from './App'
import { Toaster } from '@/components/ui/sonner'
import { loadPage } from '@/lib/page-load'
import { setWorkspace } from '@/lib/workspace'

vi.mock('@/lib/page-load', () => ({ loadPage: vi.fn() }))
vi.mock('@/canvas/Canvas', () => ({
  default: ({ boardId }: { boardId: string }) => <p>Canvas of {boardId}</p>,
}))

const acme = { id: 'acme', name: 'Acme', role: 'admin' }
const birch = { id: 'birch', name: 'Birch', role: 'member' }
const board = (id: string, name: string) => ({
  id,
  name,
  created_at: '2026-10-01T09:00:00Z',
  updated_at: '2026-10-20T09:00:00Z',
  my_role: 'owner',
  owner: { id: 'u1', name: 'Mira' },
  public: false,
})
const BOARDS: Record<string, ReturnType<typeof board>[]> = {
  acme: [board('a1', 'Roadmap')],
  birch: [board('b1', 'Sprint')],
}

/** A server with two workspaces; `places` is what Mira is in, and may change under the page. */
function server(places: { id: string; name: string; role: string }[]) {
  const state = {
    places,
    lookupDown: false,
    person: 'u1',
    canCreate: undefined as boolean | undefined,
    refusal: null as object | null,
    closed: undefined as { id: string; name: string; erased_at: string }[] | undefined,
  }
  const refuse = (status: number, code: string) =>
    Response.json({ error: { code, message: code } }, { status })
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
    const path = url.split('?')[0]
    if (path === '/api/auth/status') {
      const only = state.places.length === 1 ? state.places[0] : null
      return Response.json({
        signed_in: true,
        me: {
          id: state.person,
          username: 'mira',
          name: 'Mira',
          server_admin: false,
          role: only?.role ?? null,
          workspace: only && { id: only.id, name: only.name },
          workspaces: state.places,
          can_create_workspace: state.canCreate,
          closed_workspaces: state.closed,
        },
      })
    }
    if (path.startsWith('/api/workspaces/'))
      return state.refusal
        ? Response.json({ error: state.refusal }, { status: 409 })
        : new Response(null, { status: 204 })
    if (path === '/api/workspaces')
      return state.refusal
        ? Response.json({ error: state.refusal }, { status: 409 })
        : Response.json({ id: 'cedar', name: 'Cedar', role: 'admin', owner: true }, { status: 201 })
    const home = Object.keys(BOARDS).find(
      (id) => path === `/api/boards/${BOARDS[id][0].id}/workspace`,
    )
    if (state.lookupDown && /^\/api\/boards\/[^/]+\/workspace$/.test(path))
      return refuse(503, 'unavailable')
    if (home)
      return state.places.some((p) => p.id === home)
        ? Response.json({ id: home })
        : refuse(404, 'not_found')
    if (/^\/api\/boards\/[^/]+\/workspace$/.test(path)) return refuse(404, 'not_found')
    const named = /^\/api\/w\/([^/]+)(\/.*)$/.exec(path)
    if (named && !state.places.some((p) => p.id === named[1]))
      return refuse(404, 'workspace_not_found')
    if (named?.[2] === '/boards') return Response.json({ boards: BOARDS[named[1]], all: [] })
    return refuse(404, 'not_found')
  })
  vi.stubGlobal('fetch', fetch)
  return { state, fetch, asked: () => fetch.mock.calls.map(([url]) => url) }
}

let client: QueryClient
function open(address: string) {
  window.history.replaceState(null, '', address)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <App />
      <Toaster />
    </QueryClientProvider>,
  )
}
const here = () => window.location.pathname + window.location.search

beforeEach(() => {
  localStorage.clear()
  vi.mocked(loadPage).mockClear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

test('/ opens the first workspace by name, and the address names it', async () => {
  const { asked } = server([acme, birch])
  open('/')
  expect(await screen.findByRole('link', { name: /Roadmap/ })).toBeInTheDocument()
  expect(here()).toBe('/w/acme')
  // Nothing was asked before the workspace was known, nor of the other one.
  expect(asked().filter((url) => !url.startsWith('/api/auth/'))).not.toContain('/api/boards')
  expect(asked().filter((url) => url.includes('birch'))).toEqual([])
})

test('/ opens the one used last in this browser', async () => {
  server([acme, birch])
  localStorage.setItem('tiko.workspace', 'birch')
  open('/')
  expect(await screen.findByRole('link', { name: /Sprint/ })).toBeInTheDocument()
  expect(here()).toBe('/w/birch')
})

test('one that is gone from the last used gives way to the first', async () => {
  server([acme, birch])
  localStorage.setItem('tiko.workspace', 'cedar')
  open('/')
  expect(await screen.findByRole('link', { name: /Roadmap/ })).toBeInTheDocument()
})

test('a person in one workspace sees neither its address nor a switcher', async () => {
  const { asked } = server([birch])
  open('/w/birch')
  expect(await screen.findByRole('link', { name: /Sprint/ })).toBeInTheDocument()
  expect(here()).toBe('/')
  expect(asked()).toContain('/api/w/birch/boards')
  fireEvent.keyDown(screen.getByRole('button', { name: 'Main menu' }), { key: 'Enter' })
  await screen.findByRole('menuitem', { name: 'Sign out' })
  expect(screen.queryByRole('menuitem', { name: 'Birch' })).toBeNull()
  expect(screen.queryByRole('button', { name: /Workspace/ })).toBeNull()
})

test('a board opens in its own workspace, whatever the address or the last one says', async () => {
  server([acme, birch])
  localStorage.setItem('tiko.workspace', 'acme')
  open('/w/acme?board=b1')
  expect(await screen.findByText('Canvas of b1')).toBeInTheDocument()
  expect(here()).toBe('/?board=b1')
})

test('a board of nobody they know says so, in the workspace used last', async () => {
  server([acme, birch])
  open('/?board=gone')
  expect(await screen.findByText("You don't have access to this board.")).toBeInTheDocument()
  expect(loadPage).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Go to your boards' }))
  expect(here()).toBe('/w/acme')
})

test('a link into the other workspace loads the page there, and Back returns', async () => {
  server([acme, birch])
  open('/w/acme')
  await screen.findByRole('link', { name: /Roadmap/ })
  act(() => {
    window.history.pushState(null, '', '/?board=b1')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await waitFor(() => expect(loadPage).toHaveBeenCalledWith())
  expect(screen.queryByText('Canvas of b1')).toBeNull()
  expect(screen.queryByText("You don't have access to this board.")).toBeNull()

  vi.mocked(loadPage).mockClear()
  act(() => {
    window.history.pushState(null, '', '/w/birch')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(loadPage).toHaveBeenCalledWith()
})

test('a link into a workspace joined in another tab opens there', async () => {
  const { state } = server([acme])
  open('/')
  await screen.findByRole('link', { name: /Roadmap/ })
  state.places = [acme, birch]
  act(() => {
    window.history.pushState(null, '', '/?board=b1')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await waitFor(() => expect(loadPage).toHaveBeenCalledWith())
  expect(screen.queryByText("You don't have access to this board.")).toBeNull()
})

test.each(['/?board=b1', '/w/acme'])(
  'a failed lookup of a board is an error to try again, not a lost access (from %s)',
  async (start) => {
    const { state } = server([acme, birch])
    state.lookupDown = true
    localStorage.setItem('tiko.workspace', 'acme')
    open(start)
    if (start === '/w/acme') {
      await screen.findByRole('link', { name: /Roadmap/ })
      act(() => {
        window.history.pushState(null, '', '/?board=b1')
        window.dispatchEvent(new PopStateEvent('popstate'))
      })
    }
    const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 4000 })
    expect(screen.queryByText("You don't have access to this board.")).toBeNull()
    state.lookupDown = false
    fireEvent.click(again)
    if (start === '/w/acme') await waitFor(() => expect(loadPage).toHaveBeenCalledWith())
    else expect(await screen.findByText('Canvas of b1')).toBeInTheDocument()
  },
)

test('another account on this tab sees nothing of the last one while a lookup fails', async () => {
  const { state } = server([acme, birch])
  open('/?board=a1')
  await screen.findByText('Canvas of a1')
  expect(screen.getByRole('button', { name: 'Roadmap' })).toBeInTheDocument()
  state.person = 'u2'
  state.lookupDown = true
  await act(() => client.refetchQueries({ queryKey: ['auth'] }))
  await screen.findByRole('button', { name: 'Try again' }, { timeout: 4000 })
  expect(screen.queryByRole('button', { name: 'Roadmap' })).toBeNull()
  expect(screen.queryByText('Canvas of a1')).toBeNull()
  expect(client.getQueryData(['boards'])).toBeUndefined()
})

test('Back from a board of one workspace to Home of the other keeps that address', async () => {
  server([acme, birch])
  open('/?board=b1')
  await screen.findByText('Canvas of b1')
  act(() => {
    window.history.replaceState(null, '', '/w/acme')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await waitFor(() => expect(loadPage).toHaveBeenCalledWith())
  expect(here()).toBe('/w/acme')
})

test('Home names the open workspace at the top and switches to another one', async () => {
  server([acme, birch])
  open('/')
  await screen.findByRole('link', { name: /Roadmap/ })
  const names = screen.getByRole('button', { name: 'Workspace: Acme' })
  fireEvent.click(names)
  const acmeRow = await screen.findByRole('option', { name: /Acme/ })
  expect(within(acmeRow).getByLabelText('Open now')).toBeInTheDocument()
  fireEvent.click(acmeRow)
  expect(loadPage).not.toHaveBeenCalled()
  expect(screen.queryByRole('listbox')).toBeNull()
  fireEvent.click(names)
  fireEvent.click(await screen.findByRole('option', { name: 'Birch' }))
  expect(loadPage).toHaveBeenCalledWith('/w/birch')
})

test('typing narrows the workspaces, arrows move and Enter opens', async () => {
  server([acme, birch, { id: 'birch-ops', name: 'Birch Operations', role: 'member' }])
  open('/')
  await screen.findByRole('link', { name: /Roadmap/ })
  fireEvent.click(screen.getByRole('button', { name: 'Workspace: Acme' }))
  const field = await screen.findByRole('combobox', { name: 'Find a workspace' })
  fireEvent.change(field, { target: { value: 'cedar' } })
  expect(screen.getByText('No such workspace')).toBeInTheDocument()
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(loadPage).not.toHaveBeenCalled()
  fireEvent.change(field, { target: { value: 'BIR' } })
  expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual([
    'Birch',
    'Birch Operations',
  ])
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(loadPage).toHaveBeenCalledWith('/w/birch-ops')
})

test('an address of a workspace that is not theirs opens nothing by itself', async () => {
  const { asked } = server([acme])
  open('/w/birch')
  expect(await screen.findByText('There is no such workspace.')).toBeInTheDocument()
  expect(here()).toBe('/w/birch')
  expect(asked().every((url) => url.startsWith('/api/auth/'))).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Acme' }))
  expect(loadPage).toHaveBeenCalledWith('/w/acme')
})

test('a tab of a workspace they left never works in the one they joined (US1.8)', async () => {
  const { state, fetch, asked } = server([acme])
  open('/')
  await screen.findByRole('link', { name: /Roadmap/ })
  state.places = [birch]
  fetch.mockClear()
  await act(() => client.refetchQueries({ queryKey: ['boards'] }))
  expect(await screen.findByText('You are no longer in this workspace.')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Sprint/ })).toBeNull()
  expect(asked().filter((url) => url.includes('birch') || url === '/api/boards')).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Birch' }))
  expect(loadPage).toHaveBeenCalledWith('/w/birch')
})

test('with no workspace left it is the screen of someone in none', async () => {
  const { state } = server([acme])
  open('/')
  await screen.findByRole('link', { name: /Roadmap/ })
  state.places = []
  await act(() => client.refetchQueries({ queryKey: ['boards'] }))
  expect(await screen.findByText('You are not in a workspace.')).toBeInTheDocument()
})

test('tabs on two workspaces each lead for their own reminders', async () => {
  const names: string[] = []
  const request = vi.fn((name: string) => {
    names.push(name)
    return new Promise(() => {})
  })
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request } }))
  const { useLeadTab } = await import('@/timers/tabs')
  const Tab = () => <p>{String(useLeadTab())}</p>
  for (const id of ['acme', 'birch']) {
    setWorkspace({ id, person: 'u1', several: true })
    render(<Tab />).unmount()
  }
  expect(names).toEqual(['tiko.reminders:acme', 'tiko.reminders:birch'])
})

/** Home of someone who may create a workspace, with the menu open. */
async function openMenu(
  places: { id: string; name: string; role: string }[],
  closed?: { id: string; name: string; erased_at: string }[],
) {
  const served = server(places)
  served.state.canCreate = true
  served.state.closed = closed
  open('/')
  fireEvent.click(await screen.findByRole('button', { name: /^Workspace: / }))
  return { ...served, row: await screen.findByRole('option', { name: 'New workspace' }) }
}

async function askFor(name: string) {
  const dialog = await screen.findByRole('dialog', { name: 'New workspace' })
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), {
    target: { value: name },
  })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
  return dialog
}

test('a server that lets people create one offers it, to someone in one workspace too', async () => {
  const { fetch, row } = await openMenu([birch])
  expect(here()).toBe('/')
  // One workspace leaves nothing to look for.
  expect(screen.queryByRole('combobox', { name: 'Find a workspace' })).toBeNull()
  fireEvent.click(row)
  await askFor('  Cedar ')
  await waitFor(() => expect(loadPage).toHaveBeenCalledWith('/w/cedar'))
  const sent = fetch.mock.calls.find(([url]) => url === '/api/workspaces')
  expect(JSON.parse(String(sent?.[1]?.body))).toEqual({ name: 'Cedar' })
})

test('one more than allowed is refused in the words of the server', async () => {
  const { state, row } = await openMenu([acme, birch])
  state.refusal = {
    code: 'workspace_limit',
    message: 'One more needs a word with us.',
    action: { label: 'Contact us', url: 'https://example.com/more' },
  }
  fireEvent.click(row)
  const dialog = await askFor('Cedar')
  expect(await within(dialog).findByText('One more needs a word with us.')).toBeInTheDocument()
  expect(within(dialog).queryByRole('textbox')).toBeNull()
  const link = within(dialog).getByRole('link', { name: 'Contact us' })
  expect(link).toHaveAttribute('href', 'https://example.com/more')
  expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
  expect(loadPage).not.toHaveBeenCalled()
})

test('a refusal without an action has only Close, and another error keeps the name', async () => {
  const { state, row } = await openMenu([acme, birch])
  state.refusal = { code: 'conflict', message: 'Try again.' }
  fireEvent.click(row)
  const dialog = await askFor('Cedar')
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Try again.')
  expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Cedar')
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Cedar 2' } })
  await waitFor(() => expect(within(dialog).queryByRole('alert')).toBeNull())
  state.refusal = { code: 'workspace_limit', message: 'No more.' }
  fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }))
  expect(await within(dialog).findByText('No more.')).toBeInTheDocument()
  expect(within(dialog).queryByRole('link')).toBeNull()
})

test('the keyboard reaches New workspace, whatever is typed', async () => {
  await openMenu([acme, birch])
  const field = screen.getByRole('combobox', { name: 'Find a workspace' })
  fireEvent.change(field, { target: { value: 'bir' } })
  expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual([
    'Birch',
    'New workspace',
  ])
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  expect(screen.getByRole('option', { name: 'New workspace', selected: true })).toBeInTheDocument()
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(await screen.findByRole('dialog', { name: 'New workspace' })).toBeInTheDocument()
})

test('with one workspace the arrows work without a field', async () => {
  await openMenu([birch])
  const list = screen.getByRole('listbox', { name: 'Workspaces' })
  fireEvent.keyDown(list, { key: 'ArrowDown' })
  fireEvent.keyDown(list, { key: 'Enter' })
  expect(await screen.findByRole('dialog', { name: 'New workspace' })).toBeInTheDocument()
})

test('someone in no workspace can create their first', async () => {
  const { state } = server([])
  state.canCreate = true
  open('/')
  fireEvent.click(await screen.findByRole('button', { name: 'New workspace' }))
  await askFor('Cedar')
  await waitFor(() => expect(loadPage).toHaveBeenCalledWith('/w/cedar'))
})

test('a server that does not say so offers nothing', async () => {
  server([acme, birch])
  open('/')
  fireEvent.click(await screen.findByRole('button', { name: 'Workspace: Acme' }))
  expect(await screen.findAllByRole('option')).toHaveLength(2)
  expect(screen.queryByText('New workspace')).toBeNull()
})

test('a workspace on its way is not left behind by Cancel, Esc or a second try', async () => {
  const { fetch, row } = await openMenu([birch])
  fireEvent.click(row)
  const served = fetch.getMockImplementation()!
  let answer = () => {}
  fetch.mockImplementation(async (url, init) => {
    if (url === '/api/workspaces') await new Promise<void>((done) => (answer = done))
    return served(url, init)
  })
  const dialog = await askFor('Cedar')
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled())
  fireEvent.keyDown(dialog, { key: 'Escape' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
  expect(screen.getByRole('dialog', { name: 'New workspace' })).toBeInTheDocument()
  answer()
  await waitFor(() => expect(loadPage).toHaveBeenCalledWith('/w/cedar'))
  expect(fetch.mock.calls.filter(([url]) => url === '/api/workspaces')).toHaveLength(1)
})

const oak = () => ({
  id: 'oak',
  name: 'Oak',
  erased_at: new Date(Date.now() + 30.5 * 3600 * 1000).toISOString(),
})

test('a deleted workspace waits in the menu, and a click brings it back', async () => {
  const { fetch } = await openMenu([acme], [oak()])
  const row = screen.getByRole('option', { name: 'Restore Oak, 31 hours left' })
  expect(row).toHaveTextContent('Deleted, 31 hours left')
  fireEvent.click(row)
  await waitFor(() => expect(loadPage).toHaveBeenCalledWith('/w/oak'))
  const sent = fetch.mock.calls.find(([url]) => url === '/api/workspaces/oak/reopen')
  expect(sent?.[1]?.method).toBe('POST')
})

test('the keyboard goes through the deleted ones too, and a refusal is told', async () => {
  const { state } = await openMenu([acme], [oak()])
  state.refusal = { code: 'workspace_limit', message: 'One more needs a word with us.' }
  const field = screen.getByRole('combobox', { name: 'Find a workspace' })
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  expect(screen.getByRole('option', { name: /^Restore Oak/, selected: true })).toBeInTheDocument()
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  expect(screen.getByRole('option', { name: 'New workspace', selected: true })).toBeInTheDocument()
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  fireEvent.keyDown(field, { key: 'Enter' })
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
  expect(await screen.findByText('One more needs a word with us.')).toBeInTheDocument()
  expect(loadPage).not.toHaveBeenCalled()
})

test('someone whose only workspace is deleted can restore it', async () => {
  const { state } = server([])
  state.canCreate = true
  state.closed = [oak()]
  open('/')
  fireEvent.click(await screen.findByRole('button', { name: 'Restore Oak' }))
  await waitFor(() => expect(loadPage).toHaveBeenCalledWith('/w/oak'))
})
