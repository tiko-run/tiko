import { useEffect, useState } from 'react'
import type { MyReminders } from '@/api/reminders'
import { inWorkspace } from '@/lib/workspace'

/** What tabs of one browser tell each other about reminders. */
export type Word = { person: string; list?: MyReminders }

// Tabs on another workspace have a list and a lead of their own.
const name = () => inWorkspace('tiko.reminders')
let channel: BroadcastChannel | null = null

function open() {
  if (typeof BroadcastChannel === 'undefined') return null
  if (channel?.name !== name()) {
    channel?.close()
    channel = new BroadcastChannel(name())
  }
  return channel
}

/** With a list: here is the latest one. Without: something changed, read it again. */
export function tellTabs(word: Word) {
  open()?.postMessage(word)
}

export function onTabs(hear: (word: Word) => void) {
  const listen = (event: MessageEvent<Word>) => hear(event.data)
  const heard = open()
  heard?.addEventListener('message', listen)
  return () => heard?.removeEventListener('message', listen)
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
      .request(name(), { signal: leaving.signal }, () => {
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
