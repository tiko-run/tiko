import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { listReminders, type MyReminders } from '@/api/reminders'
import { FRESH_MS, REMINDERS, shownAt } from './reminders'

const WAIT_MS = 1_000

export type Block = { data: MyReminders; fired: boolean; today: boolean }

/**
 * The list for one visit to Home. What the first answer holds decides whether there is a block and
 * which columns it has: anything new later would push the boards under the pointer.
 */
export function useAttention(): { ready: boolean; block: Block | null } {
  const [arrived] = useState(() => Date.now())
  const [late, setLate] = useState(false)
  const [first, setFirst] = useState<{ fired: boolean; today: boolean } | null>(null)
  const { data, dataUpdatedAt, errorUpdatedAt } = useQuery({
    queryKey: REMINDERS,
    queryFn: () => listReminders(),
    staleTime: FRESH_MS,
    refetchInterval: 30_000,
    retry: false,
  })
  const answered = !!data && dataUpdatedAt >= arrived - FRESH_MS
  const ready = !!first || answered || late || errorUpdatedAt >= arrived

  useEffect(() => {
    const timer = setTimeout(() => setLate(true), WAIT_MS)
    return () => clearTimeout(timer)
  }, [])

  if (ready && !first) {
    const { fired, today } = answered
      ? shownAt(data, dataUpdatedAt)
      : { fired: { rows: [] }, today: { rows: [] } }
    setFirst({ fired: fired.rows.length > 0, today: today.rows.length > 0 })
  }
  return {
    ready,
    block: first && data && (first.fired || first.today) ? { data, ...first } : null,
  }
}
