import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createDetail } from '@/canvas/detail'
import { createLiveView, SETTLE_MS } from '@/canvas/live-view'

type Box = { x: number; type?: string; dragging?: boolean }

// The part of xyflow's store the detail reads: a screen of 1000 by 1000 and elements in a row.
function board(boxes: Record<string, Box>, zoom = 1) {
  const listeners = new Set<(state: unknown, was: unknown) => void>()
  let state = {
    width: 1000,
    height: 1000,
    panZoom: {},
    nodes: [],
    transform: [0, 0, zoom],
    nodeLookup: new Map(
      Object.entries(boxes).map(([id, { x, ...rest }]) => [
        id,
        {
          ...rest,
          measured: { width: 100, height: 100 },
          internals: { positionAbsolute: { x, y: 0 } },
        },
      ]),
    ),
  }
  const store = {
    getState: () => state,
    subscribe: (listener: (state: unknown, was: unknown) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const live = createLiveView(store as never)
  const detail = createDetail(store as never, live)
  for (const id of Object.keys(boxes)) detail.watch(id, id === 'picture', () => {})
  const stopLive = live.start()
  const stop = detail.start()
  return {
    detail,
    stop: () => {
      stop()
      stopLive()
    },
    view(x: number, scale: number) {
      const was = state
      state = { ...state, transform: [x, 0, scale] }
      listeners.forEach((listener) => listener(state, was))
    },
    full: () => Object.keys(boxes).filter((id) => detail.isFull(id, id === 'picture')),
  }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
const settle = () => vi.advanceTimersByTime(SETTLE_MS * 3)

test('the first view is full at once, then what is just off screen', () => {
  const { full } = board({ seen: { x: 0 }, near: { x: 1300 }, away: { x: 5000 } })
  expect(full()).toEqual(['seen'])
  settle()
  expect(full()).toEqual(['seen', 'near'])
})

test('a zoom changes no element until it ends', () => {
  const { detail, full, view } = board({ seen: { x: 0 }, away: { x: 5000 } })
  settle()
  for (const zoom of [0.6, 0.3, 0.15, 0.15001]) {
    view(0, zoom)
    vi.advanceTimersByTime(SETTLE_MS - 20)
    expect(full()).toEqual(['seen'])
    expect(detail.isFar()).toBe(false)
  }
  settle()
  expect(detail.isFar()).toBe(true)
  expect(full()).toEqual([])
  view(0, 0.5)
  expect(full()).toEqual([])
  settle()
  expect(full()).toEqual(['seen'])
})

test('a pan draws what comes into view, a module only once it stops', () => {
  const { full, view } = board({ note: { x: 5000 }, plan: { x: 5000, type: 'module' } })
  settle()
  view(-4800, 1)
  vi.advanceTimersByTime(40)
  expect(full()).toEqual(['note'])
  settle()
  expect(full()).toEqual(['note', 'plan'])
})

test('an element far behind goes back to a block, one just passed or dragged stays', () => {
  const { full, view } = board({ far: { x: 0 }, held: { x: 0, dragging: true }, near: { x: 900 } })
  settle()
  view(-2000, 1)
  settle()
  expect(full()).toEqual(['held', 'near'])
})

test('a picture stays itself far out, and is a block only off screen', () => {
  const { full } = board({ picture: { x: 0 }, note: { x: 0 } }, 0.1)
  settle()
  expect(full()).toEqual(['picture'])
})
