import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { listReminders } from '@/api/reminders'
import { Scroller } from '@/components/Scroller'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { useNow } from '@/timers/clock'
import { byBoard, REMINDERS, type BoardGroup } from './reminders'
import { ReminderRow } from './ReminderRow'
import type { MarkReminders } from './useMarkReminders'

// The most the server gives and takes at once; finishing them brings the next.
const LIMIT = 500

type Props = {
  /** Which part comes first. */
  first: 'fired' | 'today'
  open: boolean
  onOpenChange: (open: boolean) => void
  mark: MarkReminders
}

/** Every reminder that waits: what went off, board by board, and what is still to come today. */
export function AllReminders({ first, open, onOpenChange, mark }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        // Focus stays on the window: the first thing in it would be a Done.
        onOpenAutoFocus={(event) => event.preventDefault()}
        className="flex h-[min(640px,calc(100dvh-2rem))] flex-col gap-2 overflow-hidden px-0 pb-0 sm:max-w-[520px]"
      >
        <DialogTitle className="px-5 pt-1 text-title font-semibold">Reminders</DialogTitle>
        <Waiting first={first} mark={mark} />
      </DialogContent>
    </Dialog>
  )
}

function Waiting({ first, mark }: Pick<Props, 'first' | 'mark'>) {
  const now = useNow()
  const { data, error } = useQuery({
    queryKey: [...REMINDERS, 'all'],
    queryFn: () => listReminders({ limit: LIMIT }),
    refetchInterval: 30_000,
    retry: false,
  })
  if (error && !data) {
    return <p className="text-destructive px-5 text-ui">{error.message}</p>
  }
  if (!data) return null
  const today = data.today.filter((r) => Date.parse(r.at) > now)
  const passed = data.today.filter((r) => Date.parse(r.at) <= now)
  const groups = byBoard([...passed, ...data.fired], now)

  const later = today.length > 0 && (
    <section aria-label="Later today" className="flex flex-col gap-1">
      <h3 className="flex min-h-7 items-center px-2 text-ui font-semibold">Later today</h3>
      <ul>
        {today.map((reminder) => (
          <ReminderRow
            key={`${reminder.board.id}:${reminder.id}`}
            reminder={reminder}
            went={false}
            mark={mark}
          />
        ))}
      </ul>
    </section>
  )

  return (
    <Scroller className="flex-1" viewportClassName="flex flex-col gap-5 px-3 pt-2 pb-5">
      {first === 'today' && later}
      {groups.map((group) => (
        <BoardReminders key={group.board.id} group={group} mark={mark} />
      ))}
      {first === 'fired' && later}
      {today.length === 0 && groups.length === 0 && (
        <p className="text-muted-foreground px-2 text-ui">Nothing waits for you.</p>
      )}
    </Scroller>
  )
}

function BoardReminders({ group, mark }: { group: BoardGroup; mark: MarkReminders }) {
  const { board, recent, old } = group
  const [unfolded, setUnfolded] = useState(false)
  const every = [...recent, ...old]
  const row = (reminder: (typeof every)[number]) => (
    <ReminderRow key={reminder.id} reminder={reminder} went board={false} mark={mark} />
  )
  return (
    <section aria-label={board.name} className="flex flex-col gap-1">
      <div className="flex min-h-7 items-center justify-between gap-2 pr-1 pl-2">
        <h3 className="truncate text-ui font-semibold">{board.name}</h3>
        {every.length > 1 && (
          <Button
            size="sm"
            variant="ghost"
            className="shrink-0 tabular-nums"
            aria-label={`Done all ${every.length} on ${board.name}`}
            onClick={() => mark(every, 'done')}
          >
            Done all {every.length}
          </Button>
        )}
      </div>
      <ul>{recent.map(row)}</ul>
      {old.length > 0 && (
        <>
          <Button
            variant="row"
            size="row"
            className="text-muted-foreground w-full"
            aria-expanded={unfolded}
            onClick={() => setUnfolded(!unfolded)}
          >
            <ChevronDown
              className={cn('transition-transform', !unfolded && '-rotate-90')}
              strokeWidth={1.75}
            />
            {old.length} older than a week
          </Button>
          {unfolded && <ul>{old.map(row)}</ul>}
        </>
      )}
    </section>
  )
}
