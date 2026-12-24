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
export function useLockedOut(
  editing: boolean,
  draft: string,
  unsaved: () => boolean,
  close: () => void,
) {
  const locked = useContext(LockedContext)
  const latest = useRef({ draft, unsaved, close })
  useEffect(() => {
    latest.current = { draft, unsaved, close }
  })
  useEffect(() => {
    if (!editing || !locked) return
    const { draft: typed, unsaved: changed, close: leave } = latest.current
    const lost = changed()
    leave()
    if (!lost) return
    toast('Locked while you were typing', {
      description: 'Your text is not saved.',
      duration: KEPT_MS,
      action: { label: 'Copy text', onClick: () => void copyTyped(typed) },
    })
  }, [editing, locked])
}
