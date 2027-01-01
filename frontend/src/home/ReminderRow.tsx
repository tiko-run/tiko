import { Check } from 'lucide-react'
import type { MouseEvent } from 'react'
import type { MyReminder } from '@/api/reminders'
import { Button } from '@/components/ui/button'
import { boardHref, goTo } from '@/lib/navigation'
import { relativeTime } from '@/lib/time'
import { LaterButton } from '@/timers/SnoozeButtons'
import { formatClock } from '@/timers/time'
import { reminderTitle } from './reminders'
import type { MarkReminders } from './useMarkReminders'

type Props = {
  reminder: MyReminder
  /** It went off already. */
  went: boolean
  /** Left out where the rows stand under their board's name. */
  board?: boolean
  mark: MarkReminders
}

/** One reminder away from its board: done at the left, the board on a click, later at the right. */
export function ReminderRow({ reminder, went, board: named = true, mark }: Props) {
  const { board, id, at } = reminder
  const title = reminderTitle(reminder)
  const time = went ? relativeTime(at) : formatClock(Date.parse(at))

  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    goTo(board.id, { element: id })
  }
  const done = (event: MouseEvent<HTMLButtonElement>) => {
    // The row goes: the keyboard moves on to the one beside it.
    const row = event.currentTarget.closest('li')
    const next = row?.nextElementSibling ?? row?.previousElementSibling
    if (document.activeElement === event.currentTarget) next?.querySelector('button')?.focus()
    mark([reminder], 'done')
  }

  return (
    <li className="group hover:bg-accent flex items-center rounded-md pr-1">
      <Button
        variant="ghost"
        size="icon"
        className="group/done shrink-0 hover:bg-transparent"
        aria-label={`Done: ${title}`}
        title="Done"
        onClick={done}
      >
        <span
          data-went={went}
          className="reminder-circle flex size-[18px] items-center justify-center rounded-full"
        >
          <Check
            className="size-3 opacity-0 group-hover/done:opacity-100 group-focus-visible/done:opacity-100"
            strokeWidth={2.5}
          />
        </span>
      </Button>
      <Button
        asChild
        variant="row"
        size="row"
        className="min-w-0 flex-1 py-1.5 pl-1 hover:bg-transparent"
      >
        <a href={boardHref(board.id, id)} onClick={open}>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium">{title}</span>
            <span className="text-muted-foreground flex text-caption tabular-nums">
              {named && <span className="truncate">{board.name}</span>}
              <span className="shrink-0 whitespace-pre">{named ? ` · ${time}` : time}</span>
            </span>
          </span>
        </a>
      </Button>
      <LaterButton
        size="sm"
        className="text-muted-foreground shrink-0 opacity-100 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 sm:pointer-fine:opacity-0"
        onSnooze={(until) => mark([reminder], until)}
      />
    </li>
  )
}
