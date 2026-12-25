import { useKeyPress } from '@xyflow/react'
import { useRef, type PointerEvent } from 'react'
import { groupsOf } from '@/canvas/groups'
import type { AppNode } from '@/canvas/types'

/**
 * A press on an element of a group takes the whole group, before a drag asks what is selected. A
 * click on a group that was selected already picks the one element.
 */
export function useGroupPress(
  enabled: boolean,
  getNodes: () => AppNode[],
  select: (ids: string[]) => void,
) {
  // Held Space pans the board, from any spot.
  const panning = useKeyPress('Space')
  const pickOnClick = useRef<string | null>(null)

  const onPointerDownCapture = (event: PointerEvent) => {
    pickOnClick.current = null
    if (!enabled || panning || event.button !== 0 || !event.isPrimary || event.shiftKey) return
    const target = event.target as Element
    // A reaction goes to its own element and selects nothing.
    if (target.closest('.reactions')) return
    const id = target.closest<HTMLElement>('.react-flow__node')?.dataset.id
    const members = [...groupsOf(getNodes()).values()].find((ms) => ms.some((n) => n.id === id))
    if (!id || !members) return
    if (members.every((n) => n.selected)) pickOnClick.current = id
    else if (!members.find((n) => n.id === id)?.selected) select(members.map((n) => n.id))
  }

  const onNodeClick = (id: string) => {
    if (pickOnClick.current === id) select([id])
    pickOnClick.current = null
  }

  return { onPointerDownCapture, onNodeClick }
}
