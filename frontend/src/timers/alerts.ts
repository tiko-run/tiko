import { canChime, chime, notifyPermission } from '@/focus/alerts'

const KEY = 'tiko.timers.notified'
// Kept apart, so a burst of one kind never pushes out the other before the next tab has looked.
const SOUND_KEY = 'tiko.timers.sounded'
// Twice the longest list there is; the oldest are forgotten first.
const LIMIT = 1000

/** One alert per timer and moment: a snooze or a new time alerts again. A copy of a board keeps
 * the ids of its timers, so the board is part of the name. */
export function alertKey(board: string, id: string, at: number) {
  return `${board}:${id}@${at}`
}

function load(store: string): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(store) ?? '[]')
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

function mark(store: string, keys: string[]) {
  try {
    localStorage.setItem(store, JSON.stringify([...load(store), ...keys].slice(-LIMIT)))
  } catch {
    // Without storage a reload may alert once more; nothing else breaks.
  }
}

/** Hands over those keys no tab of this browser has taken yet, each to one tab only. */
export function claim(keys: string[], take: (won: string[]) => void, store = KEY) {
  const look = () => {
    const had = new Set(load(store))
    const won = keys.filter((key) => !had.has(key))
    if (won.length === 0) return
    mark(store, won)
    take(won)
  }
  if (keys.length === 0) return
  // Without locks, as on plain HTTP, two tabs may read before either writes: both alert.
  if (!navigator.locks) return look()
  void navigator.locks.request(KEY, look)
}

export type Alert = {
  key: string
  /** The same in every tab, so the browser shows one notification. */
  tag: string
  title: string
  body: string
  open: () => void
}

/** A chime and a browser notification for each, once per browser. They are taken apart: the first
 * tab to notice may be one nobody clicked in, and that one cannot sound. */
export function ring(alerts: Alert[]) {
  if (canChime())
    claim(
      alerts.map((alert) => alert.key),
      chime,
      SOUND_KEY,
    )
  claim(
    alerts.map((alert) => alert.key),
    (won) => {
      for (const alert of alerts) if (won.includes(alert.key)) show(alert)
    },
  )
}

function show({ tag, title, body, open }: Alert) {
  if (notifyPermission() !== 'granted') return
  try {
    const notification = new Notification(title, { body, tag: `tiko-timer-${tag}` })
    notification.onclick = () => {
      window.focus()
      open()
      notification.close()
    }
  } catch {
    // Some mobile browsers allow notifications only from a service worker.
  }
}
