import { useQueryClient } from '@tanstack/react-query'
import type { Me } from '@/api/auth'
import { markReminders, type MyReminder, type MyReminders } from '@/api/reminders'
import { toast } from 'sonner'
import { toastError, toastUndo } from '@/lib/toast'
import { tellTabs } from '@/timers/tabs'
import { formatDue } from '@/timers/time'
import { markOf, REMINDERS, reminderTitle, without } from './reminders'

export type MarkReminders = (reminders: MyReminder[], how: 'done' | number) => void

/**
 * Finishes reminders of one board or puts them off, without opening it. The rows go at once; the
 * list is read again after the answer, so what somebody changed meanwhile shows as it is.
 */
export function useMarkReminders(): MarkReminders {
  const queryClient = useQueryClient()
  const reread = () => {
    const person = queryClient.getQueryData<{ me: Me | null }>(['auth'])?.me?.id
    if (person) tellTabs({ person })
    return queryClient.invalidateQueries({ queryKey: REMINDERS })
  }

  return async (reminders, how) => {
    const board = reminders[0]?.board
    if (!board) return
    const now = Date.now()
    const marks = reminders.map((r) => markOf(r, how, now))
    // A poll on its way would bring the rows back.
    await queryClient.cancelQueries({ queryKey: REMINDERS })
    queryClient.setQueriesData<MyReminders>(
      { queryKey: REMINDERS },
      (data) => data && without(data, reminders),
    )
    try {
      const { changed } = await markReminders(board.id, marks)
      if (changed.length === 0) {
        toast(
          reminders.length === 1
            ? 'Somebody changed or deleted this reminder meanwhile.'
            : 'Somebody changed or deleted these reminders meanwhile.',
        )
        return
      }
      const undo = async () => {
        const back = marks
          .filter((mark) => changed.includes(mark.id))
          .map(({ expect, to, ...rest }) => ({ ...rest, expect: to, to: expect }))
        try {
          const { skipped } = await markReminders(board.id, back)
          const left = Object.keys(skipped).length
          if (left > 0) {
            toast(`${left} ${left === 1 ? 'was' : 'were'} changed meanwhile and stay as they are.`)
          }
        } catch (error) {
          toastError(error as Error)
        } finally {
          void reread()
        }
      }
      toastUndo(said(reminders, how, changed.length, marks[0].to.due_at), undo)
    } catch (error) {
      toastError(error as Error)
    } finally {
      void reread()
    }
  }
}

function said(
  reminders: MyReminder[],
  how: 'done' | number,
  count: number,
  next: string | null,
): string {
  if (how !== 'done') return `Put off until ${formatDue(how)}`
  if (reminders.length > 1) return `${count} ${count === 1 ? 'reminder' : 'reminders'} done`
  const [reminder] = reminders
  if (reminder.repeat && !reminder.watch && next) {
    return `Done until ${formatDue(Date.parse(next))}`
  }
  return `"${reminderTitle(reminder)}" is done`
}
