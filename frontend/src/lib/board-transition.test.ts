import { afterEach, expect, test, vi } from 'vitest'
import { foldIntoPicture, openedFrom, openFromPicture } from '@/lib/board-transition'

const board = () => new URLSearchParams(window.location.search).get('board')

afterEach(() => {
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '/')
  delete (document as { startViewTransition?: unknown }).startViewTransition
  vi.unstubAllGlobals()
})

test('where the browser has no view transitions a board just opens, and Home too', () => {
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

test('reduced motion skips the transition', () => {
  const start = vi.fn()
  Object.assign(document, { startViewTransition: start })
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  document.body.innerHTML = '<div data-board-picture="b1"></div>'
  openFromPicture('b1')
  expect(start).not.toHaveBeenCalled()
  expect(board()).toBe('b1')
})
