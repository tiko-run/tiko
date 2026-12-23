import { useStore, useStoreApi } from '@xyflow/react'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import type { AppNode } from '@/canvas/types'
import { boardHref, clearElement, useAddressElement } from '@/lib/navigation'

// The element may be newer than the saved board: the live one gets this long to bring it.
const WAIT_MS = 1500

/** Copies the address of one element; where the browser offers no clipboard, shows it instead. */
export async function copyElementLink(board: string, element: string) {
  const link = new URL(boardHref(board, element), window.location.origin).href
  try {
    await navigator.clipboard.writeText(link)
    toast.success('Link copied', { description: 'It opens the board at this element.' })
  } catch {
    // tiko opened by an IP address over HTTP has no clipboard.
    toast.error('Could not copy. Copy the link by hand:', { description: link, duration: 20_000 })
  }
}

/**
 * Moves the board once to the element its address names. True while there is one to move to, so
 * the board does not fit its content first. It waits until the board is `settled`: the flow is
 * made anew when the live connection opens the board for editing, and would lose the move.
 */
export function useElementLink(
  nodes: AppNode[],
  exists: (id: string) => boolean,
  { settled, synced }: { settled: boolean; synced: boolean },
  jump: (id: string, panZoom: unknown) => void,
): boolean {
  const target = useAddressElement()
  const ready = useStore((state) => state.panZoom !== null && state.width > 0)
  const store = useStoreApi()
  const latest = useRef({ exists, jump })
  useEffect(() => {
    latest.current = { exists, jump }
  })
  useEffect(() => {
    if (!target || !ready || !settled) return
    if (latest.current.exists(target)) {
      // After the frame that drew the board, so the move starts from a laid out one.
      const frame = requestAnimationFrame(() => {
        latest.current.jump(target, store.getState().panZoom)
        clearElement()
      })
      return () => cancelAnimationFrame(frame)
    }
    const timer = setTimeout(() => {
      toast(
        synced
          ? 'The element this link points at is not on the board any more'
          : 'The element this link points at is not in the last saved version of the board',
      )
      clearElement()
    }, WAIT_MS)
    return () => clearTimeout(timer)
  }, [target, ready, settled, synced, nodes, store])
  return target !== null
}
