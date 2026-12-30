import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createLiveView, SETTLE_MS } from '@/canvas/live-view'

// The part of xyflow's store a pan touches, over a real board element.
function board(node: { dragging?: boolean } = {}) {
  document.body.innerHTML =
    '<div class="react-flow"><div class="react-flow__viewport"></div><div class="react-flow__nodesselection" style="transform: translate(0px,0px) scale(1) translate(40px,70px)"></div></div>'
  const drawn = document.querySelector<HTMLElement>('.react-flow__viewport')!
  let state = {
    domNode: document.querySelector('.react-flow'),
    transform: [0, 0, 1],
    nodes: [node],
    connection: { inProgress: false },
    userSelectionActive: false,
    paneDragging: false,
  }
  const listeners = new Set<() => void>()
  const setState = vi.fn((next: Partial<typeof state>) => {
    state = { ...state, ...next }
    listeners.forEach((listener) => listener())
  })
  const live = createLiveView({
    getState: () => state,
    setState,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  } as never)
  stop = live.start()
  return { live, drawn, setState, at: () => state.transform }
}

let stop = () => {}
const swipe = () => window.dispatchEvent(new Event('wheel'))
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  stop()
  vi.useRealTimers()
})

test('a swipe moves the drawn board on each step and the store once it stops', () => {
  const { live, drawn, setState, at } = board()
  for (const x of [10, 20, 30]) {
    swipe()
    live.move({ x, y: 0, zoom: 1 })
    expect(drawn.style.transform).toBe(`translate(${x}px,0px) scale(1)`)
    expect(live.get()).toEqual([x, 0, 1])
    // The frame around several picked elements goes along, and stays around them.
    const frame = document.querySelector<HTMLElement>('.react-flow__nodesselection')
    expect(frame?.style.transform).toBe(`${drawn.style.transform} translate(40px,70px)`)
  }
  expect(setState).not.toHaveBeenCalled()
  vi.advanceTimersByTime(SETTLE_MS)
  expect(setState).toHaveBeenCalledOnce()
  expect(at()).toEqual([30, 0, 1])
})

test('a shield covers the elements in a swipe and is gone before a press', () => {
  const { live } = board()
  const covers = () =>
    document.querySelector<HTMLElement>('.swipe-shield')?.style.pointerEvents === 'auto'
  expect(covers()).toBe(false)
  for (let i = 1; i < 5; i++) {
    swipe()
    live.move({ x: i, y: 0, zoom: 1 })
    vi.advanceTimersByTime(40)
    expect(covers()).toBe(true)
  }
  vi.advanceTimersByTime(20)
  expect(covers()).toBe(false)
})

test('a press on the shield reaches what is under it', () => {
  const { live, drawn } = board()
  const heard: string[] = []
  for (const type of ['pointerdown', 'mousedown', 'click'])
    drawn.addEventListener(type, () => heard.push(type))
  document.elementFromPoint = () => drawn
  swipe()
  live.move({ x: 5, y: 0, zoom: 1 })
  const shield = document.querySelector('.swipe-shield')!
  for (const type of ['pointerdown', 'mousedown'])
    shield.dispatchEvent(new MouseEvent(type, { bubbles: true }))
  document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  expect(heard).toEqual(['pointerdown', 'mousedown', 'click'])
})

test('a press right after a swipe finds the store up to date', () => {
  const { live, at } = board()
  swipe()
  live.move({ x: 50, y: 5, zoom: 1 })
  window.dispatchEvent(new MouseEvent('pointerdown'))
  expect(at()).toEqual([50, 5, 1])
})

test('a zoom, a move by the app and an element in hand tell the store at once', () => {
  const zoomed = board()
  swipe()
  zoomed.live.move({ x: 0, y: 0, zoom: 2 })
  expect(zoomed.at()).toEqual([0, 0, 2])
  stop()

  const app = board()
  vi.advanceTimersByTime(SETTLE_MS * 2)
  app.live.move({ x: 7, y: 0, zoom: 1 })
  expect(app.at()).toEqual([7, 0, 1])
  stop()

  const held = board({ dragging: true })
  swipe()
  held.live.move({ x: 9, y: 0, zoom: 1 })
  expect(held.at()).toEqual([9, 0, 1])
})
