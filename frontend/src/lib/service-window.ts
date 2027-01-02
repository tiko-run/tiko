import { SAID, type Said } from '@/lib/came-back'

// In the small window's own storage: whom to tell once it is back from the service.
const TELL = 'tiko.tell'
const SIZE = { width: 500, height: 680 }
// A page that hears answers at once; one that was closed never does.
const ANSWER_MS = 1200

const channel = (id: string) => new BroadcastChannel(`tiko.sign-in.${id}`)

export type ServiceWindow = { go: (url: string) => void; close: () => void }

/** A small window for the page of a service, so this one stays as it is. Called right in the
 * click, or the browser blocks it. Null where there is no room for one: a phone, a blocked
 * window; the service then opens in this tab. `onBack` gets what the server said. */
export function openServiceWindow(onBack: (said: Said) => void): ServiceWindow | null {
  const small = window.matchMedia?.('(pointer: coarse), (max-width: 719px)').matches ?? true
  if (small || typeof BroadcastChannel === 'undefined') return null
  const left = window.screenX + Math.max(0, (window.outerWidth - SIZE.width) / 2)
  const top = window.screenY + Math.max(0, (window.outerHeight - SIZE.height) / 2)
  const place = `popup,width=${SIZE.width},height=${SIZE.height},left=${left},top=${top}`
  const opened = window.open('about:blank', '_blank', place)
  if (!opened) return null
  const id = crypto.randomUUID?.() ?? String(Math.random()).slice(2)
  try {
    opened.sessionStorage.setItem(TELL, id)
  } catch {
    opened.close()
    return null
  }
  const line = channel(id)
  const close = () => {
    line.close()
    opened.close()
  }
  // Not by `opener` or `closed`: services cut that tie on their pages.
  line.onmessage = ({ data }: MessageEvent<{ said?: unknown }>) => {
    if (!Array.isArray(data?.said)) return
    line.postMessage({ heard: true })
    const said: Said = {}
    for (const [name, value] of data.said as [string, string][])
      if (SAID.includes(name)) said[name] = String(value)
    onBack(said)
    // A moment for the answer to leave before the line is cut.
    setTimeout(close, 300)
  }
  return { go: (url) => opened.location.replace(url), close }
}

/** In the small window, back from the service: tells the page it was opened from and closes.
 * Anywhere else, or when nobody is there to hear, runs `start`. */
export function tellOpener(start: () => void) {
  let id: string | null = null
  try {
    id = sessionStorage.getItem(TELL)
    sessionStorage.removeItem(TELL)
  } catch {
    // Storage blocked: an ordinary page.
  }
  if (!id || typeof BroadcastChannel === 'undefined') {
    start()
    return
  }
  const line = channel(id)
  const alone = setTimeout(() => {
    line.close()
    start()
  }, ANSWER_MS)
  line.onmessage = ({ data }: MessageEvent<{ heard?: boolean }>) => {
    if (!data?.heard) return
    clearTimeout(alone)
    line.close()
    window.close()
    // A browser may not let the page close itself after other sites were in the window.
    const root = document.getElementById('root')
    if (root) root.textContent = 'Done. You can close this window.'
  }
  line.postMessage({ said: [...new URLSearchParams(window.location.search)] })
}
