import { useContext, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { LockedContext } from '@/canvas/readonly'

// The toast is the only place the text is left in.
const KEPT_MS = 60_000

async function copyTyped(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success('Text copied')
  } catch {
    // tiko opened by an IP address over HTTP has no clipboard.
    toast('Copy your text by hand:', { description: text, duration: KEPT_MS })
  }
}

/**
 * Closes an open editor when someone locks its element: the text would not be saved. What was
 * typed can still be copied from the toast.
 */
export function useLockedOut(editing: boolean, draft: string, saved: string, close: () => void) {
  const locked = useContext(LockedContext)
  const latest = useRef({ draft, saved, close })
  useEffect(() => {
    latest.current = { draft, saved, close }
  })
  useEffect(() => {
    if (!editing || !locked) return
    const { draft: typed, saved: before, close: leave } = latest.current
    leave()
    if (typed === before) return
    toast('Locked while you were typing', {
      description: 'Your text is not saved.',
      duration: KEPT_MS,
      action: { label: 'Copy text', onClick: () => void copyTyped(typed) },
    })
  }, [editing, locked])
}
