import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ERROR_MS } from '@/lib/toast'
import { useAddressBoard, useAddressElement } from '@/lib/navigation'
import { overMyDay, useShortcut } from '@/lib/shortcuts'
import { setMyDay, toggleMyDay, useMyDayOpen } from './open'
import { useDaySettings, useSaveDay } from './settings'

// The calendar in it needs the DOM, and the page must not wait for it.
const load = () => import('./DaySheet').then((module) => module.DaySheet)

/** My day over whatever page is open: its key, its settings, and the sheet once it is needed. */
export function MyDay({ person }: { person: string }) {
  const open = useMyDayOpen()
  const settings = useDaySettings(person)
  const save = useSaveDay(person)
  const [Sheet, setSheet] = useState<Awaited<ReturnType<typeof load>> | null>(null)

  useShortcut('day', toggleMyDay, { ignoreEventWhen: overMyDay })

  // Fetched after the page has settled, so the first press opens it at once.
  useEffect(() => {
    if (Sheet) return
    const fetch = () =>
      load().then(
        (found) => setSheet(() => found),
        () => {
          if (!open) return
          setMyDay(false)
          toast.error('tiko was updated. Reload the page to open My day.', { duration: ERROR_MS })
        },
      )
    const timer = setTimeout(fetch, open ? 0 : 1500)
    return () => clearTimeout(timer)
  }, [Sheet, open])

  // A reminder's board, "Show on board" and the browser's Back lead away from it.
  const board = useAddressBoard()
  const element = useAddressElement()
  const was = useRef(board)
  useEffect(() => {
    if (element || was.current !== board) setMyDay(false)
    was.current = board
  }, [board, element])
  useEffect(() => () => setMyDay(false), [])

  // Without its settings it would open on the defaults and jump.
  if (!Sheet || settings.isPending) return null
  return (
    <Sheet
      person={person}
      open={open}
      onClose={() => setMyDay(false)}
      kept={settings.data?.widgets ?? {}}
      onSettings={save}
    />
  )
}
