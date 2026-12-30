import { useStoreApi } from '@xyflow/react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { CodeLanguage } from '@/canvas/code/languages'

export type Highlighter = typeof import('@/canvas/code/highlight')
type Ready = { language: CodeLanguage; module: Highlighter }

const loaded = new Map<CodeLanguage, Highlighter>()
const readyFor = (language: CodeLanguage): Ready | null => {
  const module = loaded.get(language)
  return module ? { language, module } : null
}

/** The highlighter with this language, or null until both have loaded; at once from then on. */
export function useHighlighter(language: CodeLanguage) {
  const [ready, setReady] = useState(() => readyFor(language))
  useEffect(() => {
    if (language === 'plain') return
    let live = true
    // The highlighter is a chunk of its own: a board without code never downloads it.
    import('@/canvas/code/highlight')
      .then(async (module) => {
        await module.prepare(language)
        loaded.set(language, module)
        if (live) setReady((was) => (was?.language === language ? was : { language, module }))
      })
      // A language that fails to load leaves the code plain; the next mount tries again.
      .catch(() => {})
    return () => {
      live = false
    }
  }, [language])
  return ready
}

type Board = ReturnType<typeof useStoreApi>['getState']
// By board: a copy of a board has the same ids in it. xyflow wraps its store anew for each
// element, and only what is inside is one for the board.
const folds = new WeakMap<Board, Map<string, boolean>>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** A viewer may unfold a block for themselves: kept here, for the element comes and goes. */
export function useOwnFold(id: string) {
  const board = useStoreApi().getState
  const own = useSyncExternalStore(subscribe, () => folds.get(board)?.get(id))
  const setOwn = (collapsed: boolean) => {
    folds.set(board, new Map(folds.get(board)).set(id, collapsed))
    listeners.forEach((listener) => listener())
  }
  return [own, setOwn] as const
}

/** What else a code block looks like depends on, besides its data. */
export function useCodeLook(id: string, language: CodeLanguage) {
  const ready = useHighlighter(language)
  const [own] = useOwnFold(id)
  return `${own} ${ready?.language}`
}
