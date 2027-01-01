import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { BACK_WITHIN_MS, watchContext } from '@/canvas/paint/context-loss'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function watched() {
  const canvas = document.createElement('canvas')
  const back = vi.fn()
  const gone = vi.fn()
  watchContext(canvas, { back, gone })
  const tell = (type: string) => {
    const event = new Event(type, { cancelable: true })
    canvas.dispatchEvent(event)
    return event
  }
  return {
    back,
    gone,
    lose: () => tell('webglcontextlost'),
    restore: () => tell('webglcontextrestored'),
  }
}

test('asks for the context back and draws on when it comes', () => {
  const { back, gone, lose, restore } = watched()
  expect(lose().defaultPrevented).toBe(true)
  restore()
  vi.advanceTimersByTime(BACK_WITHIN_MS)
  expect(back).toHaveBeenCalledOnce()
  expect(gone).not.toHaveBeenCalled()
})

test('gives up on one that does not come back in time', () => {
  const { gone, lose } = watched()
  lose()
  vi.advanceTimersByTime(BACK_WITHIN_MS - 1)
  expect(gone).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(gone).toHaveBeenCalledOnce()
})

test('gives up at the second loss', () => {
  const { back, gone, lose, restore } = watched()
  lose()
  restore()
  vi.advanceTimersByTime(0)
  lose()
  restore()
  vi.advanceTimersByTime(0)
  expect(gone).toHaveBeenCalledOnce()
  expect(back).toHaveBeenCalledOnce()
})
