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

const folds = new Map<string, boolean>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** A viewer may unfold a block for themselves: kept here, for the element comes and goes. */
export const useOwnFold = (id: string) => useSyncExternalStore(subscribe, () => folds.get(id))
export function setOwnFold(id: string, collapsed: boolean) {
  folds.set(id, collapsed)
  listeners.forEach((listener) => listener())
}

/** What else a code block looks like depends on, besides its data. */
export function useCodeLook(id: string, language: CodeLanguage) {
  const ready = useHighlighter(language)
  return `${useOwnFold(id)} ${ready?.language}`
}
