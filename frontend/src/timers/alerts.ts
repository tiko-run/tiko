import { canChime, chime, notifyPermission } from '@/focus/alerts'

const KEY = 'tiko.timers.notified'
// Enough for every timer of a busy board; the oldest are forgotten first.
const LIMIT = 200

/** One alert per timer and moment: a snooze or a new time alerts again. A copy of a board keeps
 * the ids of its timers, so the board is part of the name. */
export function alertKey(board: string, id: string, at: number) {
  return `${board}:${id}@${at}`
}

function load(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

function mark(keys: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...load(), ...keys].slice(-LIMIT)))
  } catch {
    // Without storage a reload may alert once more; nothing else breaks.
  }
}

// How long a tab that cannot sound leaves an alert to one that can.
const YIELD_MS = 400

/** Hands over those keys no tab of this browser has taken yet, each to one tab only. */
export function claim(keys: string[], take: (won: string[]) => void) {
  const look = () => {
    const had = new Set(load())
    const won = keys.filter((key) => !had.has(key))
    if (won.length === 0) return
    mark(won)
    take(won)
  }
  if (keys.length === 0) return
  // Without locks, as on plain HTTP, two tabs may read before either writes: both alert.
  if (!navigator.locks) return look()
  const request = () => void navigator.locks.request(KEY, look)
  if (canChime()) request()
  else setTimeout(request, YIELD_MS)
}

export type Alert = {
  key: string
  /** The same in every tab, so the browser shows one notification. */
  tag: string
  title: string
  body: string
  open: () => void
}

/** A chime and a browser notification for each, once per browser. */
export function ring(alerts: Alert[]) {
  claim(
    alerts.map((alert) => alert.key),
    (won) => {
      chime()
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
