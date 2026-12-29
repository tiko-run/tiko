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
  // What a drop writes is built on the content of that moment: others edit during a drag.
  const plan = useRef(onPlan)
  useEffect(() => {
    plan.current = onPlan
  }, [onPlan])
  // The pointer that holds the task; another finger neither moves it nor takes a second one.
  const holder = useRef<number | null>(null)

  const press = (event: PointerEvent, { task, grip, span, lane }: Press) => {
    if (stop.current && holder.current !== event.pointerId) return
    stop.current?.()
    dragged.current = false
    if (!onPlan || event.button !== 0) return
    const { clientX, clientY, pointerId } = event
    holder.current = pointerId
    const held = dayAt(root.current, clientX, clientY)
    let latest: Drag | null = null
    let cancelled = false

    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId || cancelled) return
      if (!dragged.current && Math.hypot(e.clientX - clientX, e.clientY - clientY) < SLOP) return
      dragged.current = true
      const day = dayAt(root.current, e.clientX, e.clientY)
      if (day === undefined) return
      const from = grip === 'move' ? (held ?? day) : grip === 'start' ? span.start : span.end
      const days = dragSpan(span, grip, day - from)
      latest = { task, lane, ...days }
      setDrag(latest)
    }
    const finish = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return
      stop.current?.()
      // After the click of this release.
      setTimeout(() => (dragged.current = false))
      if (latest && (latest.start !== span.start || latest.end !== span.end))
        plan.current?.(task, { start: latest.start, end: latest.end })
    }
    // Before the expanded view's own Esc, which would close it. The press lasts until its
    // release, whose click must not open the task either.
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || cancelled) return
      e.stopPropagation()
      cancelled = true
      latest = null
      setDrag(null)
    }
    const abort = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointerId) return
      stop.current?.()
      dragged.current = false
    }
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
