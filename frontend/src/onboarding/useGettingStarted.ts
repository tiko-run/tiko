import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { saveOnboarding, useOnboarding, type Item, type OnboardingChange } from '@/api/onboarding'
import { openSettings } from '@/settings/store'
import { setChecklistOpen } from '@/onboarding/checklist-open'
import { onOnboardingDone } from '@/onboarding/done'

// In the order they are listed: a board shows real work only once a tracker is connected.
export const LABELS: Record<Item, string> = {
  tracker: 'Connect your tracker',
  add_card: 'Add a task card',
  paste_link: 'Paste a task link onto the board',
  search_filter: 'Search with a filter',
  set_timer: 'Set a reminder',
  timer_list: 'Open the list of reminders',
  gantt_task: 'Put a task into a Gantt chart',
}

// Long enough for the check to play once before the list goes.
const ALL_DONE_MS = 2400

/** Getting started: ticks items for as long as the person is signed in, wherever they do them. */
export function useGettingStarted(demo: boolean) {
  const queryClient = useQueryClient()
  const state = useOnboarding().data
  const change = (next: OnboardingChange) => saveOnboarding(queryClient, next)
  const [coaching, setCoaching] = useState<Exclude<Item, 'tracker'> | null>(null)
  const stopCoaching = useCallback(() => setCoaching(null), [])
  const items = (Object.keys(LABELS) as Item[]).filter((item) => !(demo && item === 'tracker'))
  const done = items.filter((item) => state?.done[item])
  const allDone = done.length === items.length

  const latest = useRef({ state, change })
  latest.current = { state, change }
  // Items sent this session: two quick events for one item, or one before the state has
  // loaded, still make one request. The server keeps an item's first time anyway.
  const sent = useRef(new Set<Item>())
  useEffect(
    () =>
      onOnboardingDone((item) => {
        const { state: now, change: send } = latest.current
        if (sent.current.has(item) || now?.done[item]) return
        sent.current.add(item)
        send({ done: [item] })
      }),
    [],
  )

  // The list goes away by itself only when its last item is done now, not when Help
  // brings back a list that was finished before.
  const wasAllDone = useRef<boolean | null>(null)
  const finished = useRef(false)
  if (state && wasAllDone.current !== allDone) {
    if (wasAllDone.current === false && allDone) finished.current = true
    wasAllDone.current = allDone
  }
  const hidden = state?.hidden ?? true
  useEffect(() => {
    if (hidden || !finished.current) return
    const timer = setTimeout(() => {
      finished.current = false
      latest.current.change({ hidden: true })
    }, ALL_DONE_MS)
    return () => clearTimeout(timer)
  }, [hidden, allDone])

  const showMe = (item: Item) => {
    setChecklistOpen(false)
    if (item === 'tracker') openSettings('tracker')
    else setCoaching(item)
  }

  return {
    items,
    isDone: (item: Item) => !!state?.done[item],
    done: done.length,
    // The tour comes first; the list shows up once it is over.
    shown: !!state?.tour_seen && !state.hidden,
    justFinished: finished.current,
    coaching,
    stopCoaching,
    showMe,
    hide: () => change({ hidden: true }),
  }
}

export type GettingStartedState = ReturnType<typeof useGettingStarted>
