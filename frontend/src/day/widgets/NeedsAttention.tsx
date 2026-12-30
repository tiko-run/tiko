import { useQuery } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { listReminders } from '@/api/reminders'
import { useToday } from '@/calendar/useToday'
import { taskRef } from '@/canvas/tasks-context'
import { Scroller } from '@/components/Scroller'
import { Button } from '@/components/ui/button'
import { FRESH_MS, REMINDERS } from '@/home/reminders'
import { ReminderRow } from '@/home/ReminderRow'
import { useMarkReminders } from '@/home/useMarkReminders'
import { useNow } from '@/timers/clock'
import { sortOut, useMyTasks } from '../tasks'
import { TaskLine } from '../TaskLine'

const FIRST = 5

/** What cannot wait: reminders that went off, late tasks, and those due soon nobody started. */
export function NeedsAttention() {
  const { tasks, waiting, none, notCovered } = useMyTasks()
  const now = useToday()
  const { overdue, soon } = useMemo(() => sortOut(tasks, now), [tasks, now])
  const clock = useNow()
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: REMINDERS,
    queryFn: () => listReminders(),
    staleTime: FRESH_MS,
    retry: false,
  })
  const mark = useMarkReminders()
  const reminders = useMemo(
    () =>
      [...(data?.fired ?? []), ...(data?.today ?? [])]
        .filter((r) => Date.parse(r.at) <= clock)
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    [data, clock],
  )
  // The server sends the latest ones and says how many there are.
  const older = data ? data.fired_total - data.fired.length : 0
  const unread = isError && !data
  const count = reminders.length + older + overdue.length + soon.length
  return (
    <>
      <h3 className="flex h-11 shrink-0 items-center gap-2 border-b px-3.5 text-body font-semibold">
        Needs attention
        {count > 0 && (
          <span className="text-muted-foreground text-ui font-normal tabular-nums">{count}</span>
        )}
      </h3>
      <Scroller className="flex-1" viewportClassName="p-1.5">
        {unread && (
          <div className="text-muted-foreground flex items-center justify-between gap-2 px-2 py-1 text-ui">
            Your reminders did not load.
            <Button
              size="sm"
              variant="outline"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              Try again
            </Button>
          </div>
        )}
        {count === 0 && waiting.length === 0 && !isPending && !unread && (
          <p className="text-muted-foreground px-2 py-2 text-ui">
            {none
              ? 'Reminders that went off show up here. Connect a tracker to see its tasks too.'
              : 'Nothing needs you right now.'}
          </p>
        )}
        <Part name="Reminders" older={older}>
          {reminders.map((r) => (
            <ReminderRow key={`${r.board.id}:${r.id}`} reminder={r} went mark={mark} />
          ))}
        </Part>
        <Part name="Overdue">
          {overdue.map((task) => (
            <TaskLine key={taskRef(task)} task={task} now={now} />
          ))}
        </Part>
        <Part name="Due in two days, not started">
          {soon.map((task) => (
            <TaskLine key={taskRef(task)} task={task} now={now} />
          ))}
        </Part>
        {notCovered.length > 0 && (
          <p className="text-muted-foreground px-2 py-1 text-caption">
            Not here yet: {notCovered.map(({ name }) => name).join(', ')}.
          </p>
        )}
      </Scroller>
    </>
  )
}

function Part({
  name,
  older = 0,
  children,
}: {
  name: string
  /** Those there are beyond the rows here. */
  older?: number
  children: ReactNode[]
}) {
  const [all, setAll] = useState(false)
  const rest = children.length - FIRST
  if (children.length === 0) return null
  return (
    <section aria-label={name} className="pb-2">
      <h4 className="text-muted-foreground flex h-7 items-center px-2 text-caption font-medium tabular-nums">
        {name} · {children.length + older}
      </h4>
      <ul>{all ? children : children.slice(0, FIRST)}</ul>
      {!all && rest > 0 && (
        <Button
          size="sm"
          variant="ghost"
          className="text-muted-foreground"
          onClick={() => setAll(true)}
        >
          {rest + older} more
        </Button>
      )}
      {(all || rest <= 0) && older > 0 && (
        <p className="text-muted-foreground px-2 py-1 text-caption">
          {older} older {older === 1 ? 'one shows' : 'ones show'} up as you finish these.
        </p>
      )}
    </section>
  )
}
