import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Me } from '@/api/auth'
import { Planning } from '@/settings/sections/Planning'

afterEach(() => vi.unstubAllGlobals())

const types = [
  { id: 't1', name: 'Discovery', hue: 75, archived: false },
  { id: 't2', name: 'Build', hue: 250, archived: false },
]

const people = [
  { id: 'p1', name: 'Oleg', teams: ['Web'], source: 'tracker', archived: false, off: [] },
]

const fields = [
  {
    id: 'priority',
    name: 'Priority',
    archived: false,
    type: 'text' as const,
    options: [],
    kind: 'own' as const,
  },
  {
    id: 'f7',
    name: 'Quarter',
    archived: false,
    type: 'text' as const,
    options: [],
    kind: 'own' as const,
  },
]
const week = (start: string, stages = 0, overlap = false, off = false) => ({
  start,
  stages,
  overlap,
  off,
})
const workload = {
  weeks: [
    week('2026-10-12'),
    week('2026-10-19', 1),
    week('2026-10-26', 2, true),
    week('2026-11-02', 1, false, true),
    ...['11-09', '11-16', '11-23', '11-30', '12-07', '12-14', '12-21', '12-28'].map((d) =>
      week(`2026-${d}`),
    ),
  ],
  stages: [
    {
      board: 'b1',
      boardName: 'Payments',
      row: 'Payment API',
      type: 't2',
      start: '2026-10-19',
      end: '2026-10-30',
    },
    { board: null, boardName: null, row: null, type: null, start: '2026-10-26', end: '2026-11-06' },
  ],
}
const views = [{ id: 'v1', name: 'Web in Q4', filters: { team: ['Web'], f7: ['Q4'] } }]

function show(role: 'admin' | 'member', enabled: boolean) {
  let state = {
    enabled,
    types: enabled ? types : [],
    people: enabled ? people : [],
    fields: enabled ? fields : [],
    views: enabled ? views : [],
    daysOff: [] as string[],
  }
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    if (url.endsWith('/workload')) return Response.json(workload)
    if (url === '/api/planning' && init?.method === 'PATCH') {
      state = {
        enabled: body.enabled,
        types: body.enabled ? types : [],
        people: body.enabled ? people : [],
        fields: body.enabled ? fields : [],
        views: body.enabled ? views : [],
        daysOff: [] as string[],
      }
    }
    if (url === '/api/planning/types') return Response.json({ id: 't9', archived: false, ...body })
    if (url === '/api/planning/people')
      return Response.json({
        id: 'p9',
        teams: [],
        source: 'manual',
        archived: false,
        off: [],
        ...body,
      })
    if (url.startsWith('/api/planning/people/'))
      return Response.json({ ...state.people.find((p) => url.endsWith(p.id)), ...body })
    if (url === '/api/planning/fields') return Response.json({ id: 'f9', archived: false, ...body })
    if (url.startsWith('/api/planning/fields/'))
      return Response.json({ ...fields.find((f) => url.endsWith(f.id)), ...body })
    if (url.startsWith('/api/planning/views/')) return new Response(null, { status: 204 })
    if (url === '/api/planning/days-off') return Response.json({ dates: [...body.dates].sort() })
    if (url.startsWith('/api/planning/types/'))
      return Response.json({ ...types.find((t) => url.endsWith(t.id)), ...body })
    return Response.json(state)
  })
  vi.stubGlobal('fetch', fetchMock)
  const me = { role } as Me
  const queryClient = new QueryClient()
  render(
    <QueryClientProvider client={queryClient}>
      <Planning me={me} />
    </QueryClientProvider>,
  )
  return Object.assign(fetchMock, { queryClient })
}

const openTab = async (name: string) =>
  fireEvent.mouseDown(await screen.findByRole('tab', { name }), { button: 0 })

test('an admin turns Planning on and sees the stage types', async () => {
  show('admin', false)
  const toggle = await screen.findByRole('switch', { name: 'Cut Gantt rows into stages' })
  await waitFor(() => expect(toggle).toBeEnabled())
  fireEvent.click(toggle)
  expect(await screen.findByLabelText('Name of Discovery')).toBeInTheDocument()
})

test('a member sees the switch read-only and can still add a type', async () => {
  const fetchMock = show('member', true)
  expect(
    await screen.findByText('Only an admin can switch Planning on or off.'),
  ).toBeInTheDocument()
  expect(screen.getByRole('switch', { name: 'Cut Gantt rows into stages' })).toBeDisabled()
  const field = await screen.findByLabelText('New stage type')
  fireEvent.change(field, { target: { value: 'Testing' } })
  fireEvent.submit(field)
  expect(await screen.findByLabelText('Name of Testing')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/planning/types',
    expect.objectContaining({ method: 'POST', body: '{"name":"Testing","hue":25}' }),
  )
})

test('an archived type moves to the archived list', async () => {
  show('member', true)
  fireEvent.click(await screen.findByRole('button', { name: 'Archive Build' }))
  expect(await screen.findByRole('button', { name: 'Restore' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Name of Build')).toBeNull()
})

test('a person is added by hand with teams, and archived', async () => {
  const fetchMock = show('member', true)
  await openTab('People')
  expect(await screen.findByText('Tracker assignee')).toBeInTheDocument()
  expect(screen.getByLabelText('Teams of Oleg')).toHaveValue('Web')
  fireEvent.change(screen.getByLabelText('New person'), { target: { value: 'Petra' } })
  const teams = screen.getByLabelText('Teams of the new person')
  fireEvent.change(teams, { target: { value: 'Web, Core, web' } })
  fireEvent.submit(teams)
  expect(await screen.findByLabelText('Name of Petra')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/planning/people',
    expect.objectContaining({
      method: 'POST',
      body: '{"name":"Petra","teams":["Web","Core","web"]}',
    }),
  )
  expect(screen.getByText('Added by hand')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Archive Oleg' }))
  expect(await screen.findByRole('button', { name: 'Restore Oleg' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Name of Oleg')).toBeNull()
})

test('a rename by someone else shows in a field nobody is typing in', async () => {
  const fetchMock = show('member', true)
  await openTab('People')
  const { queryClient } = fetchMock
  expect(await screen.findByLabelText('Name of Oleg')).toHaveValue('Oleg')
  act(() =>
    queryClient.setQueryData(['planning'], (was: { people: object[] }) => ({
      ...was,
      people: [{ ...people[0], name: 'Oleg K' }],
    })),
  )
  const field = await screen.findByLabelText('Name of Oleg K')
  expect(field).toHaveValue('Oleg K')
  fireEvent.focus(field)
  fireEvent.blur(field)
  // Leaving it untouched sends nothing, so the other person's rename stays.
  const writes = fetchMock.mock.calls.filter(([url]) =>
    String(url).startsWith('/api/planning/people/'),
  )
  expect(writes).toEqual([])
})

test("time off is added and removed in the person's card", async () => {
  const listed = show('member', true)
  await openTab('People')
  const off = { id: 'o1', start: '2026-10-05', end: '2026-10-09' }
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/planning/people/p1/off') return Response.json({ ...people[0], off: [off] })
    if (url === '/api/planning/people/p1/off/o1') return Response.json(people[0])
    return listed(url, init)
  })
  vi.stubGlobal('fetch', fetchMock)
  fireEvent.click(await screen.findByRole('button', { name: 'Add time off for Oleg' }))
  fireEvent.change(screen.getByLabelText('Oleg is away from'), {
    target: { value: '2026-10-05' },
  })
  const until = screen.getByLabelText('Oleg is away until')
  fireEvent.change(until, { target: { value: '2026-10-09' } })
  fireEvent.submit(until)
  const remove = await screen.findByRole('button', {
    name: 'Remove time off Mon Oct 5 – Fri Oct 9 of Oleg',
  })
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/planning/people/p1/off',
    expect.objectContaining({ method: 'POST', body: '{"start":"2026-10-05","end":"2026-10-09"}' }),
  )
  fireEvent.click(remove)
  await waitFor(() => expect(screen.queryByRole('button', { name: /Remove time off/ })).toBeNull())
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/planning/people/p1/off/o1',
    expect.objectContaining({ method: 'DELETE' }),
  )
})

test('time off cannot end before it starts', async () => {
  show('member', true)
  await openTab('People')
  fireEvent.click(await screen.findByRole('button', { name: 'Add time off for Oleg' }))
  fireEvent.change(screen.getByLabelText('Oleg is away from'), {
    target: { value: '2026-10-09' },
  })
  const until = screen.getByLabelText('Oleg is away until')
  fireEvent.change(until, { target: { value: '2026-10-05' } })
  expect(within(until.closest('form')!).getByRole('button', { name: 'Add' })).toBeDisabled()
})

test('a field is added and archived, the seeded ones too', async () => {
  const fetchMock = show('member', true)
  await openTab('Fields')
  const field = await screen.findByLabelText('New field')
  fireEvent.change(field, { target: { value: 'Budget code' } })
  fireEvent.submit(field)
  expect(await screen.findByLabelText('Name of field Budget code')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/planning/fields',
    expect.objectContaining({ method: 'POST', body: '{"name":"Budget code"}' }),
  )
  expect(screen.getByRole('button', { name: 'Archive field Priority' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Archive field Quarter' }))
  expect(await screen.findByRole('button', { name: 'Restore field Quarter' })).toBeInTheDocument()
})

test('a late answer to a rename does not bring an archived field back', async () => {
  const fetchMock = show('member', true)
  await openTab('Fields')
  const field = await screen.findByLabelText('Name of field Quarter')
  let late: () => void = () => {}
  const plain = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    if (url.endsWith('/fields/f7') && body.name) {
      await new Promise<void>((done) => (late = done))
    }
    return plain(url, init)
  })
  fireEvent.change(field, { target: { value: 'Qtr' } })
  fireEvent.blur(field)
  fireEvent.click(screen.getByRole('button', { name: 'Archive field Quarter' }))
  expect(await screen.findByRole('button', { name: 'Restore field Quarter' })).toBeInTheDocument()
  late()
  await new Promise((done) => setTimeout(done, 20))
  expect(screen.getByRole('button', { name: 'Restore field Quarter' })).toBeInTheDocument()
})

test('a day off is added and removed', async () => {
  const fetchMock = show('member', true)
  await openTab('Days off')
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-02T12:00:00') })
  fireEvent.click(await screen.findByRole('button', { name: 'Add days' }))
  fireEvent.click(screen.getByRole('button', { name: 'Wednesday, November 4, 2026' }))
  vi.useRealTimers()
  expect(await screen.findByText('Wed Nov 4, 2026')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/planning/days-off',
    expect.objectContaining({ method: 'PUT', body: '{"dates":["2026-11-04"]}' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Remove day off 2026-11-04' }))
  expect(await screen.findByText('None')).toBeInTheDocument()
})

test('a saved view is deleted for every board', async () => {
  const fetchMock = show('member', true)
  await openTab('Views')
  fireEvent.click(await screen.findByRole('button', { name: 'Delete view Web in Q4' }))
  expect(await screen.findByText(/No views yet/)).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/planning/views/v1',
    expect.objectContaining({ method: 'DELETE' }),
  )
})

test("a person's workload shows the weeks and every stage", async () => {
  show('member', true)
  await openTab('People')
  fireEvent.click(await screen.findByRole('button', { name: 'Workload of Oleg' }))
  const weeks = await screen.findByRole('list', { name: 'Weeks of Oleg' })
  expect(within(weeks).getAllByRole('listitem')).toHaveLength(12)
  expect(weeks.querySelectorAll('[data-overlap]')).toHaveLength(1)
  const link = screen.getByRole('link', { name: /Payment API · Payments/ })
  expect(link.getAttribute('href')).toBe('/?board=b1')
  expect(within(link).getByText('Build')).toBeInTheDocument()
  expect(screen.getByText('Busy')).toBeInTheDocument()
})

test("a webhook's person shows where it comes from and keeps name and teams read-only", async () => {
  const api = show('admin', true)
  await openTab('People')
  await screen.findByRole('textbox', { name: 'Name of Oleg' })
  act(() =>
    api.queryClient.setQueryData(['planning'], (was: { people: object[] }) => ({
      ...was,
      people: [{ ...people[0], name: 'Ann Lee', teams: ['Payments'], from_hook: 'Unit list' }],
    })),
  )
  expect(await screen.findByText('From Unit list')).toBeInTheDocument()
  expect(screen.getByText('Ann Lee')).toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: 'Name of Ann Lee' })).toBeNull()
  expect(screen.queryByRole('textbox', { name: 'Teams of Ann Lee' })).toBeNull()
  // Archiving stays a hand edit.
  expect(screen.getByRole('button', { name: 'Archive Ann Lee' })).toBeEnabled()
})
