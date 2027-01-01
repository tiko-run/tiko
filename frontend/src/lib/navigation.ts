import { useSyncExternalStore } from 'react'
import { homePath, inApp } from '@/lib/workspace'

const NAVIGATED = 'tiko:navigate'

/** The board named in the address, or null for Home. */
export function boardInAddress(): string | null {
  return new URLSearchParams(window.location.search).get('board')
}

function readRename(): boolean {
  return new URLSearchParams(window.location.search).has('rename')
}

function readElement(): string | null {
  // An empty mark names nothing to move to.
  return new URLSearchParams(window.location.search).get('element') || null
}

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange)
  window.addEventListener(NAVIGATED, onChange)
  return () => {
    window.removeEventListener('popstate', onChange)
    window.removeEventListener(NAVIGATED, onChange)
  }
}

/** The board in the address, kept in step with Back and Forward; null on Home and in prerender. */
export function useAddressBoard(): string | null {
  return useSyncExternalStore(subscribe, boardInAddress, () => null)
}

/** Whether the board was just made and its name should open for typing. */
export function useRenameOnOpen(): boolean {
  return useSyncExternalStore(subscribe, readRename, () => false)
}

/** The element a link points at, until the board has moved to it. */
export function useAddressElement(): string | null {
  return useSyncExternalStore(subscribe, readElement, () => null)
}

type Options = {
  /** A redirect, such as a board that is gone, takes the place of the current entry. */
  replace?: boolean
  rename?: boolean
  /** The element the board moves to once it is open. */
  element?: string
}

/** Opens a board, or Home with null, as a new history entry so Back returns. */
export function goTo(
  board: string | null,
  { replace = false, rename = false, element }: Options = {},
) {
  const url = new URL(window.location.href)
  // A board's address names no workspace: the board knows its own.
  if (inApp()) url.pathname = board ? '/' : homePath()
  if (board) url.searchParams.set('board', board)
  else url.searchParams.delete('board')
  if (rename) url.searchParams.set('rename', '1')
  else url.searchParams.delete('rename')
  if (element) url.searchParams.set('element', element)
  else url.searchParams.delete('element')
  if (url.href === window.location.href) return
  if (replace) window.history.replaceState(null, '', url)
  else window.history.pushState(null, '', url)
  window.dispatchEvent(new Event(NAVIGATED))
}

/** Opens a board at an element from any page; a public link's page is left for good. */
export function openAt(board: string, element: string) {
  if (inApp()) goTo(board, { element })
  else window.location.assign(boardHref(board, element))
}

/** Swaps a public link's page for the board itself, in place, so Back does not return to it. */
export function leavePublicLink(board: string) {
  window.history.replaceState(null, '', boardHref(board, readElement()))
  window.dispatchEvent(new Event(NAVIGATED))
}

/** Names an element of the open board in the address, for the board to move to. */
export function setElement(element: string) {
  const url = new URL(window.location.href)
  url.searchParams.set('element', element)
  window.history.replaceState(window.history.state, '', url)
  window.dispatchEvent(new Event(NAVIGATED))
}

/** Drops the one-time rename mark from the address once the name field has opened. */
export const clearRename = () => clearMark('rename')

/** Drops the element from the address once the board has moved: a reload opens the person's own view. */
export const clearElement = () => clearMark('element')

function clearMark(name: 'rename' | 'element') {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(name)) return
  url.searchParams.delete(name)
  window.history.replaceState(window.history.state, '', url)
  window.dispatchEvent(new Event(NAVIGATED))
}

/** The address of a board, or of one element on it, for links that open it in a new tab. */
export function boardHref(board: string, element?: string | null): string {
  const href = `/?board=${encodeURIComponent(board)}`
  return element ? `${href}&element=${encodeURIComponent(element)}` : href
}

let firstBoard = false

/** "Try the demo" lands on the visitor's welcome board, with Home one step back. */
export function openFirstBoard() {
  firstBoard = true
}

export function takeFirstBoard(): boolean {
  const wanted = firstBoard
  firstBoard = false
  return wanted
}
