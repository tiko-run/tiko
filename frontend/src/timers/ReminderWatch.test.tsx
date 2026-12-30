import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { MyReminder } from '@/api/reminders'
import { REMINDERS } from '@/home/reminders'
import * as focus from '@/focus/alerts'
import { claim, ring } from './alerts'
import { ReminderWatch } from './ReminderWatch'
import { TimerNotes } from './TimerNotes'
import { useElsewhereNotes } from './useElsewhereNotes'

const NOW = new Date(2026, 11, 30, 12, 0).getTime()
const MINUTE = 60_000
const shown: { title: string; body?: string; tag?: string; click: () => void }[] = []

class FakeNotification {
  static permission = 'granted'
  onclick: (() => void) | null = null
  constructor(title: string, options?: NotificationOptions) {
    shown.push({ title, body: options?.body, tag: options?.tag, click: () => this.onclick?.() })
  }
  close() {}
}

function reminder(id: string, minutes: number, board = 'retro', extra: Partial<MyReminder> = {}) {
  const at = new Date(NOW + minutes * MINUTE).toISOString()
  return {
    board: { id: board, name: board },
    id,
    note: id,
    at,
    due_at: at,
    snoozed_until: null,
    repeat: null,
    watch: null,
    holder: null,
    ...extra,
  }
}

let fired: MyReminder[] = []
let today: MyReminder[] = []
let watching = 0
let owner = 'u1'
let checks = 0
let onCheck = () => 0

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  vi.stubGlobal('Notification', FakeNotification)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path === '/api/me/reminders/check') {
        checks++
        return Response.json({ fired: onCheck() })
      }
      if (path === '/api/settings') return Response.json({}, { status: 500 })
      return Response.json({
        person: owner,
        fired,
        fired_total: fired.length,
        today,
        today_total: today.length,
        watching,
      })
    }),
  )
  localStorage.clear()
  shown.length = 0
  fired = []
  today = []
  watching = checks = 0
  owner = 'u1'
  onCheck = () => 0
  window.history.replaceState(null, '', '/?board=roadmap')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

function Notes() {
  return <TimerNotes notes={useElsewhereNotes('roadmap')} />
}

async function openPage() {
  const client = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const page = render(
    <>
      <ReminderWatch person="u1" />
      <Notes />
    </>,
    { wrapper },
  )
  await later(10)
  return { ...page, client }
}

test('a reminder of another board rings once, with a note that names the board', async () => {
  today = [reminder('ping', 1)]
  await openPage()
  expect(shown).toHaveLength(0)
  await later(MINUTE)
  expect(shown).toMatchObject([
    { title: 'ping', body: 'On retro · 12:01', tag: 'tiko-timer-retro:ping' },
  ])
  expect(screen.getByText('retro · Went off at 12:01')).toBeInTheDocument()
  await later(2 * MINUTE)
  expect(shown).toHaveLength(1)
  act(() => shown[0].click())
  expect(window.location.search).toBe('?board=retro&element=ping')
})

test('what went off before the page came is quiet: no sound, no note', async () => {
  fired = Array.from({ length: 50 }, (_, i) => reminder(`old${i}`, -1 - i))
  await openPage()
  await later(3 * MINUTE)
  expect(shown).toHaveLength(0)
  expect(screen.queryByRole('region')).toBeNull()
})

test('what went off while the computer slept is quiet too', async () => {
  today = [reminder('a', 30), reminder('b', 60)]
  await openPage()
  // Timers stand still while it sleeps; the clock does not.
  vi.setSystemTime(NOW + 90 * MINUTE)
  await later(MINUTE)
  expect(shown).toHaveLength(0)
})

test('the open board rings for its own', async () => {
  today = [reminder('own', 1, 'roadmap')]
  await openPage()
  await later(2 * MINUTE)
  expect(shown).toHaveLength(0)
  expect(screen.queryByRole('region')).toBeNull()
})

test('a board and its copy ring apart', async () => {
  today = [reminder('same', 1, 'retro'), reminder('same', 1, 'copy')]
  await openPage()
  await later(2 * MINUTE)
  expect(shown.map((n) => n.tag).sort()).toEqual(['tiko-timer-copy:same', 'tiko-timer-retro:same'])
})

test('a status reminder rings after the check, and nothing is asked with none waiting', async () => {
  await openPage()
  await later(2 * MINUTE)
  expect(checks).toBe(0)
  watching = 1
  onCheck = () => {
    if (fired.length) return 0
    const watch = { key: 'DEMO-7', status: 'In Review', changedTo: 'Done' }
    fired = [reminder('', (Date.now() - NOW) / MINUTE, 'retro', { watch })]
    return 1
  }
  await later(MINUTE)
  expect(checks).toBeGreaterThan(0)
  expect(shown).toMatchObject([{ title: 'DEMO-7 moved to Done' }])
})

test('a note goes once the reminder is done anywhere', async () => {
  today = [reminder('ping', 1)]
  const { client } = await openPage()
  await later(MINUTE)
  expect(screen.getByRole('region')).toBeInTheDocument()
  today = []
  await act(() => client.invalidateQueries({ queryKey: REMINDERS }))
  await later(10)
  expect(screen.queryByRole('region')).toBeNull()
})

/** Locks that let one in at a time, as a browser gives them to its tabs. */
function withLocks() {
  let queue = Promise.resolve()
  const locks = { request: (_: string, act: () => void) => (queue = queue.then(act)) }
  vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: locks } }))
}

test('two tabs that ask for one alert at once: one gets it', async () => {
  withLocks()
  const won: string[][] = []
  claim(['k'], (keys) => won.push(keys))
  claim(['k'], (keys) => won.push(keys))
  await later(10)
  expect(won).toEqual([['k']])
})

test('a tab that cannot sound leaves the chime to one that can', async () => {
  withLocks()
  const sound = vi.spyOn(focus, 'canChime').mockReturnValue(false)
  const chime = vi.spyOn(focus, 'chime').mockImplementation(() => {})
  const alert = { key: 'k', tag: 'k', title: 'Ping', body: '', open: () => {} }
  ring([alert])
  await later(1500)
  sound.mockReturnValue(true)
  ring([alert])
  ring([alert])
  await later(10)
  expect(chime).toHaveBeenCalledTimes(1)
  expect(shown).toHaveLength(1)
  sound.mockRestore()
  chime.mockRestore()
})

test('a list of another account sets nothing off, and the tab asks who it is now', async () => {
  owner = 'u2'
  today = [reminder('theirs', 1)]
  const { client } = await openPage()
  const asked = vi.spyOn(client, 'invalidateQueries')
  await later(2 * MINUTE)
  expect(shown).toHaveLength(0)
  expect(asked).toHaveBeenCalledWith({ queryKey: ['auth'] })
})

test('a burst longer than any list rings once across tabs', async () => {
  withLocks()
  const sound = vi.spyOn(focus, 'canChime').mockReturnValue(true)
  const chime = vi.spyOn(focus, 'chime').mockImplementation(() => {})
  const many = Array.from({ length: 500 }, (_, i) => ({
    key: `k${i}`,
    tag: `k${i}`,
    title: 'Ping',
    body: '',
    open: () => {},
  }))
  ring(many)
  ring(many)
  await later(10)
  expect(chime).toHaveBeenCalledTimes(1)
  expect(shown).toHaveLength(500)
  sound.mockRestore()
  chime.mockRestore()
})
