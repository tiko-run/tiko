import { useStoreApi } from '@xyflow/react'
import { useEffect, useSyncExternalStore } from 'react'

export type Wheel = 'auto' | 'scroll' | 'zoom'
const WHEEL_KEY = 'tiko.wheel'

function read(): Wheel {
  try {
    const stored = localStorage.getItem(WHEEL_KEY)
    return stored === 'scroll' || stored === 'zoom' ? stored : 'auto'
  } catch {
    return 'auto'
  }
}

let wheel: Wheel | undefined
const listeners = new Set<() => void>()

/** What the mouse wheel does on the board, as set in Preferences. */
export function readWheel(): Wheel {
  return (wheel ??= read())
}

export function writeWheel(value: Wheel) {
  wheel = value
  try {
    localStorage.setItem(WHEEL_KEY, value)
  } catch {
    // Private mode or blocked storage: the choice lasts until reload.
  }
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useWheel = () => useSyncExternalStore(subscribe, readWheel)

type Delta = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode'> & { wheelDeltaY?: number }

/**
 * A mouse wheel rather than a trackpad swipe. Firefox counts a mouse in lines; Chrome and Safari
 * give a trackpad a legacy wheelDeltaY of exactly -3 × deltaY and a mouse notches of 120.
 * Mice with free-spinning or touch wheels pass as trackpads; Preferences can force Zoom for them.
 */
export function isMouseWheel(event: Delta) {
  if (event.deltaMode !== 0) return true
  if (event.deltaX !== 0) return false
  const legacy = event.wheelDeltaY
  if (legacy) return Math.abs(legacy + 3 * event.deltaY) > 1
  return Number.isInteger(event.deltaY) && Math.abs(event.deltaY) >= 50
}

/** The board goes as far as the fingers do; xyflow's own speed is half of that. */
export const PAN_SPEED = 1
// Same speed as d3-zoom's wheel.
const zoomFactor = (event: Delta) =>
  2 ** (-event.deltaY * (event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002))

/** Sideways pixels for Shift + wheel: macOS turns it into deltaX, Windows and Linux keep deltaY. */
export function sidewaysDelta(event: Delta) {
  const delta = event.deltaX !== 0 ? event.deltaX : event.deltaY
  // Firefox counts lines; Windows set to scroll a screen at a time counts pages.
  const unit = event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? window.innerWidth : 1
  return delta * unit * PAN_SPEED
}

/** What this tiko code does with a wheel event before xyflow sees it; null leaves it to xyflow. */
export function wheelAction(
  event: Delta & Pick<WheelEvent, 'shiftKey' | 'ctrlKey' | 'metaKey'>,
  mode: Wheel,
) {
  // Ctrl, Cmd and a pinch (ctrlKey on macOS) already zoom in xyflow.
  if (event.ctrlKey || event.metaKey) return null
  if (mode === 'zoom') return event.shiftKey ? 'sideways' : null
  if (mode === 'auto' && !event.shiftKey && isMouseWheel(event)) return 'zoom'
  return null
}

// Wheel events closer than this are one swipe, its coasting included.
const SWIPE_GAP_MS = 150

/** Whether something between the pointer and the `.nowheel` block can scroll that way. */
export function scrollsInside(target: Element, event: Pick<WheelEvent, 'deltaX' | 'deltaY'>) {
  const block = target.closest('.nowheel')
  const down = Math.abs(event.deltaY) >= Math.abs(event.deltaX)
  const delta = down ? event.deltaY : event.deltaX
  for (let at: Element | null = target; block && at; at = at === block ? null : at.parentElement) {
    const style = getComputedStyle(at)
    if (!/auto|scroll/.test(down ? style.overflowY : style.overflowX)) continue
    const room = down ? at.scrollHeight - at.clientHeight : at.scrollWidth - at.clientWidth
    const from = down ? at.scrollTop : at.scrollLeft
    if (delta < 0 ? from > 0 : from < room - 1) return true
  }
  return false
}

/**
 * A swipe belongs to where it began. One that began on the board is not taken over by a block
 * that comes under the pointer, and a block with nothing to scroll takes none at all: xyflow
 * leaves every wheel over `.nowheel` to it, and the board stopped dead there.
 */
export function useSwipeOwner(element: HTMLElement | null) {
  useEffect(() => {
    if (!element) return
    let last = -Infinity
    let inside = false
    const passed = new WeakSet<Event>()
    const onWheel = (event: WheelEvent) => {
      if (passed.has(event)) return
      const target = event.target as Element
      if (event.timeStamp - last > SWIPE_GAP_MS) inside = scrollsInside(target, event)
      last = event.timeStamp
      if (!target.closest('.nowheel') || (inside && !event.ctrlKey)) return
      const pane = element.querySelector('.react-flow__pane')
      if (!pane) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const copy = new WheelEvent('wheel', event)
      // The browser does not copy it, and it tells a mouse from a trackpad.
      const { wheelDeltaY } = event as Delta
      Object.defineProperty(copy, 'wheelDeltaY', { value: wheelDeltaY })
      passed.add(copy)
      pane.dispatchEvent(copy)
    }
    element.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => element.removeEventListener('wheel', onWheel, { capture: true })
  }, [element])
}

/**
 * The wheel modes over xyflow: Zoom turns off its pan on scroll and pans on Shift here,
 * Auto keeps it for trackpads and zooms here on a mouse wheel.
 */
export function useWheelMode(element: HTMLElement | null, mode: Wheel) {
  const store = useStoreApi()
  useEffect(() => {
    if (mode === 'scroll' || !element) return
    const onWheel = (event: WheelEvent) => {
      if ((event.target as Element).closest('.nowheel')) return
      const action = wheelAction(event, mode)
      if (!action) return
      // Capture on the surface runs before xyflow's listener below it.
      event.preventDefault()
      event.stopPropagation()
      const state = store.getState()
      if (action === 'sideways') {
        void state.panBy({ x: -sidewaysDelta(event), y: 0 })
        return
      }
      if (!state.panZoom) return
      // Not from the store: in a pan it is a moment behind (canvas/live-view.ts).
      const { x, y, zoom: k } = state.panZoom.getViewport()
      const zoom = Math.min(state.maxZoom, Math.max(state.minZoom, k * zoomFactor(event)))
      const box = state.domNode?.getBoundingClientRect()
      const px = event.clientX - (box?.left ?? 0)
      const py = event.clientY - (box?.top ?? 0)
      void state.panZoom.setViewport({
        x: px - ((px - x) * zoom) / k,
        y: py - ((py - y) * zoom) / k,
        zoom,
      })
    }
    element.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => element.removeEventListener('wheel', onWheel, { capture: true })
  }, [element, mode, store])
}
