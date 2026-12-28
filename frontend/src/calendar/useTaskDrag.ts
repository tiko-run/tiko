import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import type { Drag, Press } from '@/calendar/edit'
import type { Task } from '@/api/tasks'
import { dragSpan, type Day, type Span } from '@/modules/gantt/timeline'

// A press that moves less is a click on the task.
const SLOP = 4

/** The day under the pointer, whatever lies over its cell. */
function dayAt(root: HTMLElement | null, x: number, y: number): Day | undefined {
  const cell = document
    .elementsFromPoint(x, y)
    .find((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.day !== undefined)
  return cell && root?.contains(cell) ? Number(cell.dataset.day) : undefined
}

/** Moving and stretching tasks over the days of one calendar. */
export function useTaskDrag(
  root: RefObject<HTMLElement | null>,
  onPlan: ((task: Task, days: Span) => void) | undefined,
) {
  const [drag, setDrag] = useState<Drag | null>(null)
  // The click that ends a drag must not open the task.
  const dragged = useRef(false)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const press = (event: PointerEvent, { task, grip, span, lane }: Press) => {
    dragged.current = false
    if (!onPlan || event.button !== 0) return
    const { clientX, clientY } = event
    const held = dayAt(root.current, clientX, clientY)
    let latest: Drag | null = null

    const move = (e: globalThis.PointerEvent) => {
      if (!dragged.current && Math.hypot(e.clientX - clientX, e.clientY - clientY) < SLOP) return
      dragged.current = true
      const day = dayAt(root.current, e.clientX, e.clientY)
      if (day === undefined) return
      const days = span
        ? dragSpan(
            span,
            grip,
            day - (grip === 'move' ? (held ?? day) : grip === 'start' ? span.start : span.end),
          )
        : { start: day, end: day }
      latest = { task, lane, ...days }
      setDrag(latest)
    }
    const finish = () => {
      stop.current?.()
      // After the click of this release.
      setTimeout(() => (dragged.current = false))
      if (latest && (latest.start !== span?.start || latest.end !== span?.end))
        onPlan(task, { start: latest.start, end: latest.end })
    }
    // Before the expanded view's own Esc, which would close it.
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      stop.current?.()
    }
    const abort = () => stop.current?.()
    stop.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', abort)
      window.removeEventListener('keydown', cancel, true)
      stop.current = null
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', abort)
    window.addEventListener('keydown', cancel, true)
  }

  /** Whether the click now handled ends a drag. */
  const wasDrag = () => dragged.current
  return { drag, press, wasDrag }
}
