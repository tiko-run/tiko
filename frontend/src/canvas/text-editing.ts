import { useSyncExternalStore } from 'react'
import type { Line, Mark } from '@/lib/marks'

export type LinkDraft = { href: string; words: string; exists: boolean }

/** A text being edited, as the bar over its element sees it. */
export type TextSession = {
  id: string
  /** Looks at the caret or of the selected words. */
  on: Record<Mark, boolean>
  list: Line['list'] | undefined
  link: boolean
  /** Set while the link form is open. */
  draft: LinkDraft | null
  toggle: (mark: Mark) => void
  toggleList: (list: NonNullable<Line['list']>) => void
  openLink: () => void
  /** False when the link does not fit. */
  setLink: (href: string, words: string) => boolean
  removeLink: () => void
  /** Closes the link form and returns to the words. */
  closeLink: () => void
}

/** Focus that moves into something marked with this stays in the editing. */
export const TEXT_TOOLS = 'data-text-tools'

let session: TextSession | null = null
const listeners = new Set<() => void>()

export function setTextSession(next: TextSession | null) {
  session = next
  for (const listener of listeners) listener()
}

/** Ends the session of an element; another one may have started already. */
export function endTextSession(id: string) {
  if (session?.id === id) setTextSession(null)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useTextSession() {
  return useSyncExternalStore(
    subscribe,
    () => session,
    () => null,
  )
}

/** Whether a text is being edited: for the board, which must not draw again on every key. */
export function useTextEditing() {
  return useSyncExternalStore(
    subscribe,
    () => session !== null,
    () => false,
  )
}

/** The element whose text is edited here; like `useTextEditing`, it stays quiet while typing. */
export function useEditedId() {
  return useSyncExternalStore(
    subscribe,
    () => session?.id ?? null,
    () => null,
  )
}

type Editor = typeof import('@/canvas/nodes/RichEditor')
let editor: Editor | null = null

/** The editor is a chunk of its own: viewers and guests never download it. */
export const loadRichEditor = () =>
  import('@/canvas/nodes/RichEditor').then((loaded) => (editor = loaded))

/** The editor once it is here. */
export const richEditor = () => editor
