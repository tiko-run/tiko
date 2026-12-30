import { useEffect, useState } from 'react'
import type { MyReminders } from '@/api/reminders'

/** What tabs of one browser tell each other about reminders. */
export type Word = { person: string; list?: MyReminders }

const NAME = 'tiko.reminders'
let channel: BroadcastChannel | null | undefined

const open = () =>
  (channel ??= typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(NAME))

/** With a list: here is the latest one. Without: something changed, read it again. */
export function tellTabs(word: Word) {
  open()?.postMessage(word)
}

export function onTabs(hear: (word: Word) => void) {
  const listen = (event: MessageEvent<Word>) => hear(event.data)
  open()?.addEventListener('message', listen)
  return () => open()?.removeEventListener('message', listen)
}

/**
 * Whether this tab does the asking for every tab of the browser. The lock passes on by itself when
 * its tab closes. Where there are no locks, as on plain HTTP, each tab asks for itself.
 */
export function useLeadTab() {
  const [lead, setLead] = useState(() => !navigator.locks)
  useEffect(() => {
    if (!navigator.locks) return
    const leaving = new AbortController()
    let release = () => {}
    void navigator.locks
      .request(NAME, { signal: leaving.signal }, () => {
        setLead(true)
        return new Promise<void>((done) => (release = done))
      })
      .catch(() => {
        // Left before its turn came.
      })
    return () => {
      leaving.abort()
      release()
    }
  }, [])
  return lead
}
