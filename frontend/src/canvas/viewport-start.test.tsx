import { act, renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { useViewportStart, viewportStarted } from '@/canvas/viewport-start'

test('every open popover hears the board move, a closed one does not', () => {
  const first = vi.fn()
  const last = vi.fn()
  const closed = vi.fn()
  renderHook(() => useViewportStart(true, first))
  renderHook(() => useViewportStart(true, last))
  const { unmount } = renderHook(() => useViewportStart(true, closed))
  renderHook(() => useViewportStart(false, closed))
  unmount()
  act(viewportStarted)
  expect(first).toHaveBeenCalledOnce()
  expect(last).toHaveBeenCalledOnce()
  expect(closed).not.toHaveBeenCalled()
})
