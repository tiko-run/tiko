import { useStore, useStoreApi, type Transform, type Viewport } from '@xyflow/react'
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { isPainting } from '@/canvas/paint/enabled'
import type { AppEdge, AppNode } from '@/canvas/types'

/** The board has stopped when it stood still this long. */
export const SETTLE_MS = 120
// Longer than between two steps of a swipe, shorter than it takes to press after one.
const SHIELD_MS = 60
const TREMBLE_PX = 6

/**
 * A press that comes while the shield is still up belongs to what is under it. The browser has
 * aimed it already, so it is handed on, and so is the click that follows.
 */
function handOn(shield: HTMLElement) {
  let under: Element | null = null
  const pass = (event: MouseEvent, copy: MouseEvent) => {
    event.stopPropagation()
    under?.dispatchEvent(copy)
  }
  shield.addEventListener('pointerdown', (event) => {
    shield.style.pointerEvents = 'none'
    under = document.elementFromPoint(event.clientX, event.clientY)
    pass(event, new PointerEvent('pointerdown', event))
  })
  shield.addEventListener('mousedown', (event) => {
    pass(event, new MouseEvent('mousedown', event))
    const click = (after: MouseEvent) => {
      const at = document.elementFromPoint(after.clientX, after.clientY)
      if (at && under?.contains(at)) pass(after, new MouseEvent('click', after))
    }
    window.addEventListener('click', click, { capture: true, once: true })
    // A drag may end with no click at all; the next one is then not of this press.
    const forget = () => window.removeEventListener('click', click, true)
    window.addEventListener('mouseup', () => setTimeout(forget), { capture: true, once: true })
  })
}

type Store = ReturnType<typeof useStoreApi<AppNode, AppEdge>>

/**
 * Where the board is right now. In xyflow each step of a pan is a change of its store, and every
 * element and arrow is asked about it: 5 ms a step on 2000 elements. So a pan by hand moves the
 * drawn board directly and the store learns where it is once it stops, or before anyone could act on
 * it. A zoom, and a pan with an element in hand, tell the store at once: handles and guides are
 * drawn from it.
 */
export function createLiveView(store: Store) {
  const listeners = new Set<() => void>()
  let view: Transform = store.getState().transform
  let wheeledAt = -Infinity
  let wheeledOver = { x: 0, y: 0 }
  // Looked up once per set of nodes, not on every step.
  let known: { nodes: AppNode[] | null; dragged: boolean } = { nodes: null, dragged: false }
  const dragged = () => {
    const { nodes } = store.getState()
    if (known.nodes !== nodes) known = { nodes, dragged: nodes.some((node) => node.dragging) }
    return known.dragged
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  // Takes the pointer over the board in a swipe, so nothing under it lights up or takes the wheel.
  // Stays in place between swipes: adding it makes the browser restyle the whole board.
  const shield = document.createElement('div')
  shield.className = 'swipe-shield'
  const lift = () => {
    shield.style.pointerEvents = 'none'
  }
  lift()
  handOn(shield)
  let shieldTimer: ReturnType<typeof setTimeout> | undefined
  // The frame around several picked elements is not inside the board but follows it on its own.
  let layers: {
    board: HTMLElement
    frame: HTMLElement | null
    /** Where the frame is on the board: xyflow puts it after the place of the board itself. */
    framed: string
    dots: SVGPatternElement | null
  } | null = null
  let picked: { nodes: AppNode[] | null; any: boolean } = { nodes: null, any: false }
  // Grips are drawn from the store's zoom, so it has to follow with something picked. Several
  // elements on the canvas have none.
  const anyPicked = () => {
    const { nodes } = store.getState()
    if (picked.nodes !== nodes)
      picked = { nodes, any: nodes.filter((node) => node.selected).length === 1 }
    return picked.any
  }
  // An element or an arrow in hand is placed by the store, also when it drags the board along.
  const held = () => {
    const { connection, userSelectionActive, paneDragging } = store.getState()
    if (connection.inProgress || userSelectionActive || dragged()) return true
    // Moved by the app, which may ask the store where the board is right after.
    return !paneDragging && performance.now() - wheeledAt > SETTLE_MS
  }

  const flush = () => {
    clearTimeout(timer)
    clearTimeout(shieldTimer)
    lift()
    layers = null
    if (store.getState().transform !== view) store.setState({ transform: view })
  }

  const draw = () => {
    if (!layers) {
      const root = store.getState().domNode
      const board = root?.querySelector<HTMLElement>('.react-flow__viewport')
      if (!board) return flush()
      const frame = root?.querySelector<HTMLElement>('.react-flow__nodesselection') ?? null
      layers = {
        board,
        frame,
        framed: /scale\([^)]*\)(.*)$/.exec(frame?.style.transform ?? '')?.[1] ?? '',
        dots: root?.querySelector('.react-flow__background pattern') ?? null,
      }
    }
    const { board, frame, framed, dots } = layers
    // Not under a hand that drags the board: the press belongs to what it is on.
    if (!store.getState().paneDragging) {
      shield.style.pointerEvents = 'auto'
      clearTimeout(shieldTimer)
      shieldTimer = setTimeout(lift, SHIELD_MS)
    }
    const [x, y, zoom] = view
    board.style.transform = `translate(${x}px,${y}px) scale(${zoom})`
    if (frame) frame.style.transform = board.style.transform + framed
    if (!dots) return
    if (isPainting()) {
      // The grid of 16 (Canvas.tsx), the way xyflow draws it.
      const gap = String(16 * zoom)
      dots.setAttribute('width', gap)
      dots.setAttribute('height', gap)
      dots.setAttribute('patternTransform', `translate(-${8 * zoom},-${8 * zoom})`)
      dots.firstElementChild?.setAttribute('r', String(zoom / 2))
      dots.firstElementChild?.setAttribute('cx', String(zoom / 2))
      dots.firstElementChild?.setAttribute('cy', String(zoom / 2))
    }
    dots.setAttribute('x', String(x % dots.width.baseVal.value))
    dots.setAttribute('y', String(y % dots.height.baseVal.value))
  }

  return {
    get: () => view,
    /** A pan by hand is on, and the store is behind. */
    panning: () => layers !== null,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** xyflow moved the board. */
    move({ x, y, zoom }: Viewport) {
      const zoomed = zoom !== view[2]
      view = [x, y, zoom]
      if (held() || (zoomed && (!isPainting() || anyPicked()))) flush()
      else {
        draw()
        clearTimeout(timer)
        timer = setTimeout(flush, SETTLE_MS)
      }
      listeners.forEach((listener) => listener())
    },
    flush,
    start() {
      // xyflow sets the first view itself.
      const sync = () => {
        const { transform } = store.getState()
        if (layers || transform === view) return
        view = transform
        listeners.forEach((listener) => listener())
      }
      sync()
      const cover = () => {
        const board = store.getState().domNode?.querySelector('.react-flow__viewport')
        if (board && !shield.isConnected) board.parentElement?.append(shield)
      }
      cover()
      const stop = store.subscribe(() => {
        if (!shield.isConnected) cover()
        sync()
      })
      const act = () => {
        if (layers) flush()
      }
      const wheel = (event: WheelEvent) => {
        wheeledAt = performance.now()
        wheeledOver = { x: event.clientX, y: event.clientY }
      }
      // On the way to something to press; fingers on a trackpad only make the pointer tremble.
      const aim = ({ clientX, clientY }: PointerEvent) => {
        if (Math.hypot(clientX - wheeledOver.x, clientY - wheeledOver.y) > TREMBLE_PX) lift()
      }
      window.addEventListener('pointermove', aim, true)
      window.addEventListener('wheel', wheel, { capture: true, passive: true })
      const events = ['pointerdown', 'keydown', 'dragover', 'drop'] as const
      events.forEach((name) => window.addEventListener(name, act, true))
      return () => {
        stop()
        window.removeEventListener('wheel', wheel, true)
        window.removeEventListener('pointermove', aim, true)
        events.forEach((name) => window.removeEventListener(name, act, true))
        flush()
        shield.remove()
      }
    },
  }
}

export type LiveView = ReturnType<typeof createLiveView>

export const LiveViewContext = createContext<LiveView | null>(null)

export function useCreateLiveView() {
  const store = useStoreApi<AppNode, AppEdge>()
  const [live] = useState(() => createLiveView(store))
  useEffect(() => live.start(), [live])
  return live
}

const never = () => () => {}

/** What is made of the zoom, on every step of it: the store may hear of a zoom only at its end. */
export function useLiveZoom<T extends number>(select: (zoom: number) => T): T {
  const live = useContext(LiveViewContext)
  const settled = useStore((state) => select(state.transform[2]))
  const now = useSyncExternalStore(live?.subscribe ?? never, () =>
    live ? select(live.get()[2]) : null,
  )
  return now ?? settled
}

/** Where the board is on every step of a pan too, for what is drawn outside of it. */
export function useLiveTransform(): Transform {
  const live = useContext(LiveViewContext)
  const settled = useStore((state) => state.transform)
  const now = useSyncExternalStore(live?.subscribe ?? never, () => live?.get() ?? null)
  return now ?? settled
}
