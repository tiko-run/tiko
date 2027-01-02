import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { leaveFor, type Said } from '@/lib/came-back'
import { openServiceWindow, type ServiceWindow } from '@/lib/service-window'

/** Opens the page of a service in a small window, or in this tab where there is no room for one.
 * `onBack` is called only in the first case: a tab that left comes back as a new page. */
export function useService(
  ask: (name: string) => Promise<{ url: string }>,
  onBack: (said: Said) => void,
) {
  const opened = useRef<ServiceWindow | null>(null)
  const back = useRef(onBack)
  useEffect(() => {
    back.current = onBack
  })
  useEffect(() => () => opened.current?.close(), [])
  const start = useMutation({
    mutationFn: ask,
    onSuccess: ({ url }) => (opened.current ? opened.current.go(url) : leaveFor(url)),
    onError: () => opened.current?.close(),
  })
  const go = (name: string) => {
    opened.current?.close()
    opened.current = openServiceWindow((said) => back.current(said))
    start.mutate(name)
  }
  return { go, isPending: start.isPending, error: start.error }
}
