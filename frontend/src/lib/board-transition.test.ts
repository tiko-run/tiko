import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import {
  foldIntoPicture,
  openedFrom,
  openFromPicture,
  useBoardLayer,
  useBoardMove,
} from '@/lib/board-transition'

const board = () => new URLSearchParams(window.location.search).get('board')

afterEach(() => {
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '/')
  delete (Element.prototype as Partial<Element>).animate
  vi.unstubAllGlobals()
})

test('where nothing can play a board just opens, and Home too', () => {
  openFromPicture('b1')
  expect(board()).toBe('b1')
  foldIntoPicture('b1')
  expect(board()).toBeNull()
})

test('the picture stands in only for the board it was clicked on', () => {
  document.body.innerHTML = '<div data-board-picture="b1"><img src="/p.svg"></div>'
  openFromPicture('b1')
  expect(openedFrom('b1')).toMatch(/\/p\.svg$/)
  expect(openedFrom('b2')).toBeUndefined()
})

test('leaving plays first and changes the address once it is over', async () => {
  let end = () => {}
  const animate = vi.fn(() => ({ finished: new Promise<void>((r) => (end = r)), cancel: vi.fn() }))
  Element.prototype.animate = animate as never
  document.body.innerHTML = '<div data-board-picture="b1"></div>'
  window.history.replaceState(null, '', '/?board=b1')
  const layer = { current: document.createElement('div') }
  const { result } = renderHook(() => {
    useBoardLayer(layer, 'b1')
    return useBoardMove().phase
  })
  act(() => foldIntoPicture('b1'))
  expect(result.current).toBe('leaving')
  await waitFor(() => expect(animate).toHaveBeenCalledOnce())
  expect(board()).toBe('b1')
  await act(async () => end())
  expect(board()).toBeNull()
  expect(result.current).toBe('still')
})

test('reduced motion skips it', () => {
  Element.prototype.animate = vi.fn() as never
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  window.history.replaceState(null, '', '/?board=b1')
  foldIntoPicture('b1')
  expect(board()).toBeNull()
})
