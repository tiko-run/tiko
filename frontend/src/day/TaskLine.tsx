import { LocateFixed } from 'lucide-react'
import { useState } from 'react'
import type { Task } from '@/api/tasks'
import { CardDetails, miniCardWidth } from '@/canvas/nodes/CardDetails'
import { Overdue, StatusLozenge } from '@/canvas/nodes/TaskBits'
import { taskRef } from '@/canvas/tasks-context'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { formatDate, parseDay, type Day } from '@/modules/gantt/timeline'
import { shortKey } from '@/sources/registry'
import { SourceMark } from '@/sources/SourceMark'
import { showOnBoard } from './on-board'

function dueText({ due }: Task, now: Day) {
  if (!due) return 'No due date'
  const day = parseDay(due)
  if (day === now) return 'Due today'
  if (day === now + 1) return 'Due tomorrow'
  return `Due ${formatDate(day, Number(due.slice(0, 4)) !== new Date().getFullYear())}`
}

type Props = {
  task: Task
  now: Day
  /** Its status too, where the list is not about what to start. */
  status?: boolean
}

/** A task in a list of My day: two lines, as a reminder has. */
export function TaskLine({ task, now, status = false }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <li>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="row" size="row" className="w-full items-start gap-0 py-1.5 pr-2 pl-0">
            <span className="flex h-5 w-8 shrink-0 items-center justify-center">
              <SourceMark source={task.source} />
            </span>
            <span className="min-w-0 flex-1 pl-1">
              <span className="block truncate text-body font-medium" title={task.summary}>
                {task.summary}
              </span>
              <span className="text-muted-foreground flex items-center text-caption tabular-nums">
                <span className="text-primary max-w-1/2 shrink-0 truncate font-mono">
                  {shortKey(task.source, task.key, task)}
                </span>
                {task.due && parseDay(task.due) < now ? (
                  <Overdue task={task} />
                ) : (
                  <span className="truncate whitespace-pre">{` · ${dueText(task, now)}`}</span>
                )}
              </span>
            </span>
            {status && (
              <span className="shrink-0 self-center pl-3">
                <StatusLozenge task={task} />
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className={cn(miniCardWidth(task.source), 'p-3')}>
          <CardDetails task={task} mine />
          <ShowOnBoard task={task} />
        </PopoverContent>
      </Popover>
    </li>
  )
}

/** The way from a task to its card, when the board under My day has one. */
export function ShowOnBoard({ task }: { task: Task }) {
  const show = showOnBoard(taskRef(task))
  if (!show) return null
  return (
    <Button variant="ghost" size="sm" className="-ml-1.5 self-start" onClick={show}>
      <LocateFixed strokeWidth={1.75} />
      Show on board
    </Button>
  )
}
