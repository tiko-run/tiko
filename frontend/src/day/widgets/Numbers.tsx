import { useMemo, useState } from 'react'
import type { Task } from '@/api/tasks'
import { useToday } from '@/calendar/useToday'
import { taskRef } from '@/canvas/tasks-context'
import { Scroller } from '@/components/Scroller'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import type { Day } from '@/modules/gantt/timeline'
import { sortOut, useMyTasks } from '../tasks'
import { TaskLine } from '../TaskLine'

const FIRST = 50

/** How things stand in three numbers; a click lists the tasks behind one. */
export function Numbers() {
  const { tasks, waiting, none, more, moreDated } = useMyTasks()
  const now = useToday()
  const { overdue, week, open } = useMemo(() => sortOut(tasks, now), [tasks, now])
  if (none) return null
  // Nothing has answered yet: a zero would be a promise.
  const unknown = waiting.length > 0 && tasks.length === 0
  const shared = { now, unknown }
  return (
    <div className="flex items-center gap-1">
      <Count name="Overdue" tasks={overdue} more={moreDated} {...shared} warn />
      <Count name="Due this week" tasks={week} more={moreDated} {...shared} />
      <Count name="Open" tasks={open} more={more} {...shared} />
    </div>
  )
}

type CountProps = {
  name: string
  tasks: Task[]
  /** The tracker has more of them than were read. */
  more: boolean
  now: Day
  unknown: boolean
  warn?: boolean
}

function Count({ name, tasks, more, now, unknown, warn = false }: CountProps) {
  const [all, setAll] = useState(false)
  const count = `${tasks.length}${more ? '+' : ''}`
  const rows = all ? tasks : tasks.slice(0, FIRST)
  return (
    <Popover onOpenChange={() => setAll(false)}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className="data-[state=open]:bg-accent h-9 gap-1.5 px-2.5 max-md:px-2"
          disabled={tasks.length === 0}
          title={more ? 'At least this many: a tracker has more than tiko reads' : undefined}
        >
          <span
            className={cn(
              'min-w-[1ch] text-heading font-semibold tabular-nums',
              warn && tasks.length > 0 && 'text-destructive',
            )}
          >
            {unknown ? '–' : count}
          </span>
          <span className="text-muted-foreground text-ui font-normal">{name}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(26rem,calc(100vw-2rem))] gap-0 p-1.5">
        <h3 className="px-2 pt-1 pb-1.5 text-ui font-semibold">
          {name}
          <span className="text-muted-foreground pl-2 font-normal tabular-nums">{count}</span>
        </h3>
        <Scroller viewportClassName="max-h-90">
          <ul>
            {rows.map((task) => (
              <TaskLine key={taskRef(task)} task={task} now={now} status />
            ))}
          </ul>
          {rows.length < tasks.length && (
            <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
              Show all {tasks.length}
            </Button>
          )}
        </Scroller>
      </PopoverContent>
    </Popover>
  )
}
