import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { checkReminders, listReminders, type MyReminder } from '@/api/reminders'
import { getSettings } from '@/api/settings'
import { primeAudio } from '@/focus/alerts'
import { FRESH_MS, REMINDERS, reminderTitle } from '@/home/reminders'
import { boardInAddress, goTo } from '@/lib/navigation'
import { ring } from './alerts'
import { keyOf, wentOff } from './elsewhere'
import { onTabs, tellTabs, useLeadTab } from './tabs'
import { formatClock } from './time'

const POLL_MS = 30_000
// A background tab wakes once a minute: a longer silence means the computer slept.
const SLEPT_MS = 2 * 60_000
// The server's clock writes when a status reminder goes off, and it may differ from ours.
const CLOCKS_DIFFER_MS = 10 * 60_000

/**
 * Sets off the person's reminders of every board on whatever page of tiko is open. It draws
 * nothing: the notes are `useElsewhere`, the open board rings for its own.
 */
export function ReminderWatch({ person }: { person: string }) {
  const queryClient = useQueryClient()
  const lead = useLeadTab()
  const { data, dataUpdatedAt } = useQuery({
    queryKey: REMINDERS,
    queryFn: () => listReminders(),
    staleTime: FRESH_MS,
    refetchInterval: lead && POLL_MS,
    refetchIntervalInBackground: true,
    retry: false,
  })
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings })
  const checked = useQuery({
    queryKey: ['reminders-check'],
    queryFn: checkReminders,
    enabled: lead && !!data && data.watching > 0,
    refetchInterval: (settings.data?.refresh_interval_s ?? 30) * 1000,
    refetchIntervalInBackground: true,
    retry: false,
  })

  // The chime needs a page gesture first; any click on the page counts.
  useEffect(() => {
    window.addEventListener('pointerdown', primeAudio, { once: true })
    return () => window.removeEventListener('pointerdown', primeAudio)
  }, [])

  useEffect(() => {
    if (checked.data?.fired) void queryClient.invalidateQueries({ queryKey: REMINDERS })
  }, [queryClient, checked.data, checked.dataUpdatedAt])

  useEffect(
    () =>
      onTabs((word) => {
        if (word.person !== person) return
        if (word.list) queryClient.setQueryData(REMINDERS, word.list)
        else void queryClient.invalidateQueries({ queryKey: REMINDERS })
      }),
    [queryClient, person],
  )
  useEffect(() => {
    if (!data) return
    if (lead) tellTabs({ person: data.person, list: data })
    // Another account signed in from another tab: this one has to find out who it is now.
    if (data.person !== person) void queryClient.invalidateQueries({ queryKey: ['auth'] })
  }, [lead, person, data, dataUpdatedAt, queryClient])

  const seen = useRef<Set<string> | null>(null)
  const looked = useRef(0)
  useEffect(() => {
    if (!data || data.person !== person) return
    const all = [...data.fired, ...data.today]
    let timer: ReturnType<typeof setTimeout>
    const look = () => {
      const now = Date.now()
      const due = all.filter((r) => Date.parse(r.at) <= now)
      const fresh = due.filter((r) => !seen.current?.has(keyOf(r)))
      // What went off before this page came, or while the computer slept, waits on Home.
      const quiet = seen.current === null || now - looked.current > SLEPT_MS
      looked.current = now
      seen.current ??= new Set()
      for (const r of fresh) seen.current.add(keyOf(r))
      if (!quiet) {
        const late = (r: MyReminder) =>
          now - Date.parse(r.at) > (r.watch ? CLOCKS_DIFFER_MS : SLEPT_MS)
        const live = fresh.filter((r) => !late(r))
        if (live.length > 0) {
          wentOff(live)
          alertOf(live)
        }
      }
      const next = Math.min(
        ...all.map((r) => Date.parse(r.at) - now).filter((ms) => ms > 0),
        POLL_MS,
      )
      timer = setTimeout(look, next)
    }
    look()
    return () => clearTimeout(timer)
  }, [data, person])

  return null
}

function alertOf(reminders: MyReminder[]) {
  // A board alerts for its own while it is open, for everyone on it.
  const elsewhere = reminders.filter((r) => r.board.id !== boardInAddress())
  ring(
    elsewhere.map((r) => ({
      key: keyOf(r),
      tag: `${r.board.id}:${r.id}`,
      title: reminderTitle(r),
      body: `On ${r.board.name} · ${formatClock(Date.parse(r.at))}`,
      open: () => goTo(r.board.id, { element: r.id }),
    })),
  )
}
