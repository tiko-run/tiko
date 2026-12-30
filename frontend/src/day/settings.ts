import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { getDay, saveDay, type DaySettings } from '@/api/day'
import { toastError } from '@/lib/toast'

const SAVE_MS = 400

const key = (person: string) => ['my-day', person]

/** Read with the page, not when My day opens: it never shows the defaults first. */
export function useDaySettings(person: string) {
  return useQuery({ queryKey: key(person), queryFn: getDay, staleTime: Infinity })
}

/** Shows a change at once and sends it a moment later, or as the page goes. */
export function useSaveDay(person: string) {
  const queryClient = useQueryClient()
  const unsent = useRef<DaySettings['widgets']>({})
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const send = useRef(() => {
    clearTimeout(timer.current)
    const widgets = unsent.current
    if (Object.keys(widgets).length === 0) return
    unsent.current = {}
    saveDay(widgets).catch(toastError)
  })
  useEffect(() => {
    const now = send.current
    window.addEventListener('pagehide', now)
    return () => {
      window.removeEventListener('pagehide', now)
      now()
    }
  }, [])

  return (widget: string, settings: Record<string, unknown>) => {
    queryClient.setQueryData<DaySettings>(key(person), (was) => {
      // What a newer page keeps with the widget stays.
      const next = { ...was?.widgets[widget], ...settings }
      // Left out of JSON on the way, so it must not come back from what was there.
      for (const name of Object.keys(next)) if (next[name] === undefined) delete next[name]
      unsent.current[widget] = next
      return { widgets: { ...was?.widgets, [widget]: next } }
    })
    clearTimeout(timer.current)
    timer.current = setTimeout(send.current, SAVE_MS)
  }
}
