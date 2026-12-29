import { useKeyPress, type XYPosition } from '@xyflow/react'
import {
  useEffect,
  useRef,
  useState,
  type SyntheticEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { faded } from '@/canvas/selection-props'
import type { AppNode, StickyColor } from '@/canvas/types'

/** Marks a sticky note that new ones are pulled off. */
export const STACK = 'sticky-stack'

const SLOP = 3
const OWN = 'a, button, input, textarea, [contenteditable="true"], .nodrag, .react-flow__handle'

/** The notes under the top one. */
export function Pile({ color, opacity }: { color: StickyColor; opacity?: number }) {
  return [8, 4].map((by) => (
    <div
      key={by}
      aria-hidden
      className="absolute inset-0 rounded-md shadow-raised"
      style={{
        translate: `${by}px ${by}px`,
        background: faded(
          `color-mix(in oklch, var(--sticky-${color}) ${100 - by * 1.5}%, black)`,
          opacity,
        ),
      }}
    />
  ))
}

/** The size a note takes on the board; one that grows with its text has only a measured one. */
export const stickySize = (node: AppNode) => ({
  width: node.width ?? node.measured?.width ?? 200,
  height: node.height ?? node.measured?.height ?? 200,
})

/** The note in the hand, before it is let go. */
export function PulledNote({
  at,
  color,
  size,
  zoom,
}: {
  at: XYPosition
  color: StickyColor
  size: { width: number; height: number }
  zoom: number
}) {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 rounded-md shadow-lifted"
      style={{
        left: at.x,
        top: at.y,
        width: size.width * zoom,
        height: size.height * zoom,
        background: `var(--sticky-${color})`,
      }}
    />
  )
}

/** Where a pulled note is: the middle of it, in screen pixels. */
export type Pulled = { id: string; at: XYPosition }

/** The stack a press starts a pull on: one that is not selected, or is locked and cannot move. */
function stackAt(target: Element): string | undefined {
  if (!target.closest(`.${STACK}`) || target.closest(OWN)) return undefined
  const node = target.closest<HTMLElement>('.react-flow__node')
  if (!node || (node.classList.contains('selected') && !node.classList.contains('locked')))
    return undefined
  return node.dataset.id
}

/**
 * A drag that starts on a stack takes a new note off it, held by its middle; `onPull` gets it
 * where it is let go. Escape or letting go over the stack puts it back.
 */
export function useStackPull(enabled: boolean, onPull: (pulled: Pulled) => void) {
  const [pulled, setPulled] = useState<Pulled | null>(null)
  // The press belongs to the pull: xyflow would move the stack with it.
  const pressed = useRef(false)
  // Held Space pans the board, from a stack too.
  const panning = useKeyPress('Space')
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (!enabled) stop.current?.()
  }, [enabled])
  useEffect(() => () => stop.current?.(), [])

  const onPointerDownCapture = (event: ReactPointerEvent) => {
    pressed.current = false
    // Shift selects and Alt copies the stack itself.
    if (!enabled || panning || event.button !== 0 || !event.isPrimary) return
    if (event.shiftKey || event.altKey) return
    const id = stackAt(event.target as Element)
    if (!id) return
    pressed.current = true
    const from = { x: event.clientX, y: event.clientY }
    const pointer = event.pointerId
    const home = (event.target as Element).closest(`.${STACK}`)!.getBoundingClientRect()
    let moving = false
    const mine = (e: PointerEvent) => e.pointerId === pointer
    const move = (e: PointerEvent) => {
      if (!mine(e)) return
      moving ||= Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLOP
      if (moving) setPulled({ id, at: { x: e.clientX, y: e.clientY } })
    }
    const finish = () => {
      stop.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', escape, true)
      setPulled(null)
    }
    const cancel = (e: PointerEvent) => mine(e) && finish()
    const up = (e: PointerEvent) => {
      if (!mine(e)) return
      finish()
      const { clientX: x, clientY: y } = e
      const back = x >= home.left && x <= home.right && y >= home.top && y <= home.bottom
      if (moving && !back) onPull({ id, at: { x, y } })
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !moving) return
      e.stopPropagation()
      finish()
    }
    stop.current = finish
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', escape, true)
  }

  // xyflow drags on mouse and touch events, not on pointer ones.
  const hold = (event: SyntheticEvent) => {
    if (pressed.current) event.stopPropagation()
  }

  return { pulled, onPointerDownCapture, onMouseDownCapture: hold, onTouchStartCapture: hold }
}
