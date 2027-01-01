import { useStoreApi } from '@xyflow/react'
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { SETTLE_MS, type LiveView } from '@/canvas/live-view'
import { isPainting, SAFARI } from '@/canvas/paint/enabled'
import { turnedBounds } from '@/canvas/turn'
import type { AppEdge, AppNode, Turned } from '@/canvas/types'

// At 20% and below text is under 3 screen pixels: elements are drawn as blocks.
export const FAR_ZOOM = 0.2
// Screens around the visible one: elements this near are drawn in full ahead of a pan, and ones
// past the wider ring go back to blocks. The gap keeps a small pan from redrawing the same ones.
const AHEAD = 0.5
const KEEP = 1.5
// Past this ring the browser is told to skip elements and arrows: walking over all of them took
// longer than moving the board. Wide enough for the fastest swipe between two passes.
const SHOWN = 1
// The marks are looked over once the board has moved this part of a screen.
const REMARK = 0.25
// Elements change a few at a time, and no more start in a frame that has used this much of it.
const CHUNK = 4
const BUDGET_MS = 5
// During a pan batches are small and far apart: the board needs the rest of the frame.
const PAN_EVERY_MS = 50
const PAN_BUDGET_MS = 1.5

type Store = ReturnType<typeof useStoreApi<AppNode, AppEdge>>
type Entry = { full: boolean; anyZoom: boolean; redraw: () => void }
type Span = { left: number; top: number; right: number; bottom: number }

/**
 * Decides which elements are drawn in full and which as blocks. Every element stays mounted and
 * a zoom changes none of them, so the browser only scales what it has; the changes come after
 * it, in small batches. Culling by the viewport instead rebuilt hundreds of elements mid-pinch.
 */
export function createDetail(store: Store, live: LiveView) {
  const entries = new Map<string, Entry>()
  const sized = new Set<string>()
  const farListeners = new Set<() => void>()
  let far = false
  let ready = false
  let busy = false
  const idleListeners = new Set<() => void>()
  let zoomedAt = -Infinity
  let movedAt = -Infinity
  let drawnAt = -Infinity
  let marked = live.get()
  let frame = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  /** Where the element is on screen. */
  const spanOf = (id: string): Span | null => {
    const node = store.getState().nodeLookup.get(id)
    if (!node) return null
    const [tx, ty, zoom] = live.get()
    const flat = {
      ...node.internals.positionAbsolute,
      width: node.measured.width ?? node.width ?? 0,
      height: node.measured.height ?? node.height ?? 0,
    }
    const box = turnedBounds(flat, (node.data as Turned | undefined)?.rotation ?? 0)
    const left = box.x * zoom + tx
    const top = box.y * zoom + ty
    return {
      left,
      top,
      right: left + box.width * zoom,
      bottom: top + box.height * zoom,
    }
  }

  /** Whether it is within `ring` screens of the visible part of the board. */
  const inRing = (span: Span | null, ring: number) => {
    const { width, height } = store.getState()
    return (
      !!span &&
      span.right >= -ring * width &&
      span.left <= (1 + ring) * width &&
      span.bottom >= -ring * height &&
      span.top <= (1 + ring) * height
    )
  }
  const within = (id: string, ring: number) => inRing(spanOf(id), ring)

  const strayed = () => {
    const { width, height } = store.getState()
    const [x, y] = live.get()
    return Math.abs(x - marked[0]) > REMARK * width || Math.abs(y - marked[1]) > REMARK * height
  }

  /** Marks what is far away for index.css. On the elements themselves: React has no part in it. */
  const skipFar = (reveal = false, moving = reveal) => {
    marked = live.get()
    // Drawn by the GPU, elements leave empty boxes, and only Safari minds them: over the canvas
    // each takes a layer of its own, and with 2000 any change of the page takes 50 ms.
    if (isPainting() && !SAFARI) return
    const { domNode, edgeLookup } = store.getState()
    const mark = (element: Element, away: boolean) => {
      if (away !== element.hasAttribute('data-away') && !(away && reveal))
        element.toggleAttribute('data-away', away)
    }
    for (const element of domNode?.querySelectorAll<HTMLElement>('.react-flow__node') ?? [])
      // On the move the boxes of what is drawn are out of the way already (canvas/paint/stage.ts).
      if (!(isPainting() && moving && element.hasAttribute('data-drawn')))
        mark(element, !within(element.dataset.id ?? '', SHOWN))
    if (isPainting() && moving) return
    for (const element of domNode?.querySelectorAll<SVGElement>('.react-flow__edge') ?? []) {
      const edge = edgeLookup.get(element.dataset.id ?? '')
      const from = edge && spanOf(edge.source)
      const to = edge && spanOf(edge.target)
      // An arrow is drawn between its ends, and bends out by less than the ring.
      const between = from &&
        to && {
          left: Math.min(from.left, to.left),
          top: Math.min(from.top, to.top),
          right: Math.max(from.right, to.right),
          bottom: Math.max(from.bottom, to.bottom),
        }
      mark(element, !!between && !inRing(between, SHOWN))
    }
  }

  const change = (ids: string[], full: boolean) =>
    flushSync(() => {
      for (const id of ids) {
        const entry = entries.get(id)
        if (!entry) continue
        entry.full = full
        if (full) sized.add(id)
        entry.redraw()
      }
    })

  const wake = () => {
    busy = true
    if (!frame) frame = requestAnimationFrame(step)
  }

  const wakeIn = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(wake, ms)
  }

  const step = () => {
    frame = 0
    const now = performance.now()
    // Zooming out brings in what was far away.
    if (now - zoomedAt < SETTLE_MS) skipFar(true)
    if (now - zoomedAt < SETTLE_MS) return wakeIn(SETTLE_MS - (now - zoomedAt))
    const { nodeLookup } = store.getState()
    const isFar = live.get()[2] <= FAR_ZOOM
    if (isFar !== far) {
      far = isFar
      flushSync(() => farListeners.forEach((listener) => listener()))
      return wake()
    }
    const moving = now - movedAt < SETTLE_MS
    if (moving && !strayed() && now - drawnAt < PAN_EVERY_MS)
      return wakeIn(PAN_EVERY_MS - (now - drawnAt))
    // In a frame of its own: together with new elements it would not fit in one.
    if (moving && strayed()) {
      skipFar(false, true)
      return wake()
    }
    if (!moving) skipFar()
    drawnAt = now
    const seen: string[] = []
    const near: string[] = []
    const gone: string[] = []
    const unsized: string[] = []
    for (const [id, entry] of entries) {
      const allowed = entry.anyZoom || !far
      if (entry.full) {
        const node = nodeLookup.get(id)
        if (!moving && !node?.dragging && !(allowed && within(id, KEEP))) gone.push(id)
      } else if (allowed && within(id, AHEAD)) {
        // A module takes longer than a frame to draw: it waits for the pan to end.
        if (moving && nodeLookup.get(id)?.type === 'module') continue
        ;(within(id, 0) ? seen : near).push(id)
      } else if (allowed && !moving && !sized.has(id) && nodeLookup.get(id)?.type === 'task_card') {
        unsized.push(id)
      }
    }
    const queue: [string[], boolean][] = [
      [seen, true],
      [near, true],
      [gone, false],
      // A card learns its size when first drawn in full, and a new size is the whole board's
      // business: better now, while it stands still, than on a swipe.
      [unsized.slice(0, CHUNK * 4), true],
    ]
    const start = performance.now()
    const size = moving ? 1 : CHUNK
    for (const [ids, full] of queue) {
      for (let i = 0; i < ids.length; i += size) {
        if (performance.now() - start > (moving ? PAN_BUDGET_MS : BUDGET_MS)) return wake()
        change(ids.slice(i, i + size), full)
      }
    }
    if (unsized.length) return wake()
    if (moving) return wakeIn(SETTLE_MS - (now - movedAt))
    busy = false
    idleListeners.forEach((listener) => listener())
  }

  /** The first view is drawn whole, before anyone could see blocks turn into elements. */
  const open = () => {
    const { width, height, panZoom } = store.getState()
    if (ready || !panZoom || !width || !height) return
    ready = true
    far = live.get()[2] <= FAR_ZOOM
    const first = [...entries].filter(([id, e]) => (e.anyZoom || !far) && within(id, 0))
    for (const [id, entry] of first) {
      entry.full = true
      sized.add(id)
    }
    first.forEach(([, entry]) => entry.redraw())
    farListeners.forEach((listener) => listener())
    wake()
  }

  return {
    start() {
      open()
      let zoom = live.get()[2]
      const stopLive = live.subscribe(() => {
        const next = live.get()[2]
        if (next === zoom) movedAt = performance.now()
        else zoomedAt = performance.now()
        zoom = next
        if (ready) wake()
        else open()
      })
      const stopStore = store.subscribe((state, was) => {
        if (!ready) return open()
        if (state.nodes !== was.nodes || state.width !== was.width || state.height !== was.height)
          wake()
      })
      return () => {
        stopLive()
        stopStore()
        cancelAnimationFrame(frame)
        frame = 0
        clearTimeout(timer)
      }
    },
    isFull(id: string, anyZoom: boolean) {
      const known = entries.get(id)
      if (known) return known.full
      // An element added in view is full from its first frame.
      const full = ready && (anyZoom || !far) && within(id, 0)
      entries.set(id, { full, anyZoom, redraw: () => {} })
      if (full) sized.add(id)
      return full
    },
    watch(id: string, anyZoom: boolean, redraw: () => void) {
      const full = this.isFull(id, anyZoom)
      entries.set(id, { full, anyZoom, redraw })
      if (ready) wake()
      return () => void entries.delete(id)
    },
    /** Elements are changing between block and full, or the board moves. */
    isBusy: () => busy,
    onIdle(listener: () => void) {
      idleListeners.add(listener)
      return () => void idleListeners.delete(listener)
    },
    isFar: () => far,
    watchFar(listener: () => void) {
      farListeners.add(listener)
      return () => void farListeners.delete(listener)
    },
  }
}

export type Detail = ReturnType<typeof createDetail>

export const DetailContext = createContext<Detail | null>(null)

/** The board's detail, and whether it is zoomed far out; the answer waits for a zoom to end. */
export function useBoardDetail(live: LiveView) {
  const store = useStoreApi<AppNode, AppEdge>()
  const [detail] = useState(() => createDetail(store, live))
  useEffect(() => detail.start(), [detail])
  const far = useSyncExternalStore(detail.watchFar, detail.isFar)
  return { detail, far }
}

const never = () => () => {}

/** Whether to draw the element in full; null off a board, where nobody decides. */
export function useFull(id: string, anyZoom = false): boolean | null {
  const detail = useContext(DetailContext)
  const [subscribe] = useState(() =>
    detail ? (redraw: () => void) => detail.watch(id, anyZoom, redraw) : never,
  )
  return useSyncExternalStore(subscribe, () => (detail ? detail.isFull(id, anyZoom) : null))
}
