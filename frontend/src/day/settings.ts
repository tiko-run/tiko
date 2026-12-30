import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { getDay, saveDay, type DaySettings } from '@/api/day'
import { toastError } from '@/lib/toast'

const SAVE_MS = 400

type Widgets = DaySettings['widgets']
/** `unread`: the account did not answer, so these are only the changes made here. */
type Kept = DaySettings & { unread?: boolean }

const key = (person: string) => ['my-day', person]

/** Read with the page, not when My day opens: it never shows the defaults first. */
export function useDaySettings(person: string) {
  return useQuery<Kept>({ queryKey: key(person), queryFn: getDay, staleTime: Infinity })
}

/** What a newer page keeps with a widget stays; a field set to undefined goes. */
function withChanges(was: Widgets, changes: Widgets): Widgets {
  const all = { ...was }
  for (const [widget, fields] of Object.entries(changes)) {
    const next = { ...was[widget], ...fields }
    for (const name of Object.keys(next)) if (next[name] === undefined) delete next[name]
    all[widget] = next
  }
  return all
}

function daySaver(queryClient: QueryClient, person: string) {
  let unsent: Widgets = {}
  let timer: ReturnType<typeof setTimeout> | undefined
  let sending = false

  const kept = () => queryClient.getQueryData<Kept>(key(person))
  const waiting = () => Object.keys(unsent).length > 0

  // The server replaces a widget whole, so all of its fields go.
  const write = () => {
    const changes = unsent
    unsent = {}
    const widgets = withChanges(kept()?.widgets ?? {}, changes)
    queryClient.setQueryData<Kept>(key(person), { widgets })
    return saveDay(Object.fromEntries(Object.keys(changes).map((id) => [id, widgets[id]])))
  }

  // One at a time: an older change must not arrive after a newer one.
  const send = async () => {
    clearTimeout(timer)
    if (sending) return
    sending = true
    try {
      while (waiting()) {
        // Without what the account has, the write would erase it.
        if (kept()?.unread) queryClient.setQueryData<Kept>(key(person), await getDay())
        await write()
      }
    } catch (error) {
      toastError(error as Error)
    } finally {
      sending = false
    }
  }

  return {
    send: () => void send(),
    /** The page goes and waits for nothing. */
    leave: () => {
      clearTimeout(timer)
      if (waiting() && !kept()?.unread) write().catch(() => {})
    },
    change: (widget: string, fields: Record<string, unknown>) => {
      unsent[widget] = { ...unsent[widget], ...fields }
      queryClient.setQueryData<Kept>(key(person), (was) => ({
        widgets: withChanges(was?.widgets ?? {}, { [widget]: fields }),
        ...((!was || was.unread) && { unread: true }),
      }))
      clearTimeout(timer)
      timer = setTimeout(() => void send(), SAVE_MS)
    },
  }
}

/** Shows a change at once and sends it a moment later, or as the page goes. */
export function useSaveDay(person: string) {
  const queryClient = useQueryClient()
  const saver = useMemo(() => daySaver(queryClient, person), [queryClient, person])
  useEffect(() => {
    window.addEventListener('pagehide', saver.leave)
    return () => {
      window.removeEventListener('pagehide', saver.leave)
      saver.send()
    }
  }, [saver])
  return saver.change
}
