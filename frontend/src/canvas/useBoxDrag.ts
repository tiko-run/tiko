import { useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent } from 'react'
import { useKeyPress } from '@xyflow/react'
import { STACK } from '@/canvas/stack'

const SLOP = 3
// What takes its own press inside an element: a card's links (one in text gives way to a drag), buttons, fields, a module's content, arrows.
const OWN = 'a:not(.text-link), button, input, textarea, .nodrag, .react-flow__handle'

const on = (target: Element, node: string) =>
  target.closest(node) !== null && target.closest(OWN) === null

const onLocked = (target: Element) => on(target, '.react-flow__node.locked')

// A frame is dragged by its title, or by any spot once it is selected.
const onFrameInside = (target: Element) =>
  on(target, '.react-flow__node-frame:not(.selected)') && target.closest('.frame-title') === null

/**
 * A drag that starts on a locked element or inside a frame draws the selection box, as on the
 * empty board: once the pointer moves, the press is handed to the pane. Without a move it stays
 * a click.
 */
export function useBoxDrag(enabled: boolean) {
  // Held Space pans the board, from any spot.
  const panning = useKeyPress('Space')
  const press = useRef<{ x: number; y: number; id: number; frame: boolean } | null>(null)

  const onPointerDownCapture = (event: PointerEvent) => {
    press.current = null
    const target = event.target as Element
    // Shift draws the box over any element by itself; a finger pans, as on the empty board.
    if (!enabled || panning || event.button !== 0 || !event.isPrimary || event.shiftKey) return
    if (event.pointerType === 'touch') return
    // Alt drags a copy, of a frame too.
    const frame = onFrameInside(target) && !event.altKey
    // A locked stack still gives notes.
    if (!frame && (!onLocked(target) || target.closest(`.${STACK}`))) return
    press.current = { x: event.clientX, y: event.clientY, id: event.pointerId, frame }
  }

  // xyflow drags on mouse events: without this one the frame would move along with the box.
  const onMouseDownCapture = (event: ReactMouseEvent) => {
    if (press.current?.frame) event.stopPropagation()
  }

  const onPointerMoveCapture = (event: PointerEvent) => {
    const from = press.current
    if (!from || event.pointerId !== from.id) return
    if (!(event.buttons & 1)) {
      press.current = null
      return
    }
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) <= SLOP) return
    press.current = null
    const pane = event.currentTarget.querySelector('.react-flow__pane')
    pane?.dispatchEvent(
      new window.PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        clientX: from.x,
        clientY: from.y,
        button: 0,
        buttons: 1,
        pointerId: from.id,
        pointerType: event.pointerType,
        isPrimary: true,
      }),
    )
  }

  return { onPointerDownCapture, onMouseDownCapture, onPointerMoveCapture }
}

/**
 * Someone who double-clicks a locked note wants its text, not a closer look: xyflow zooms on a
 * node it cannot drag, as on the empty board. With the hand tool that is every node. `far` keeps
 * the zoom, which every element has there.
 */
export function useNoLockedZoom(surface: HTMLElement | null, far: boolean, hand: boolean) {
  useEffect(() => {
    if (!surface || far) return
    const stop = (event: MouseEvent) => {
      const target = event.target as Element
      if (hand ? on(target, '.react-flow__node') : onLocked(target)) event.stopPropagation()
    }
    surface.addEventListener('dblclick', stop, true)
    return () => surface.removeEventListener('dblclick', stop, true)
  }, [surface, far, hand])
}
