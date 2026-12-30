import { reminderTitle } from '@/home/reminders'
import { useMarkReminders } from '@/home/useMarkReminders'
import { goTo } from '@/lib/navigation'
import { keyOf, useElsewhere } from './elsewhere'
import { formatClock } from './time'
import type { Note } from './TimerNotes'

/** Notes about my reminders of other boards; each names its board and opens it. */
export function useElsewhereNotes(board: string | null): Note[] {
  const mark = useMarkReminders()
  return useElsewhere(board).map((r) => ({
    key: keyOf(r),
    title: reminderTitle(r),
    detail: `${r.board.name} · Went off at ${formatClock(Date.parse(r.at))}`,
    open: () => goTo(r.board.id, { element: r.id }),
    done: () => mark([r], 'done'),
    snooze: (at) => mark([r], at),
  }))
}
