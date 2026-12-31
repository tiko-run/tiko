import type { Task } from '@/api/tasks'
import { Plus } from 'lucide-react'
import type { Adding } from '@/calendar/AddTask'
import { dayGroups, type Item } from '@/calendar/grid'
import { TaskChip, type Chips } from '@/calendar/TaskChip'
import { StatusLozenge } from '@/canvas/nodes/TaskBits'
import { taskRef } from '@/canvas/tasks-context'
import { Button } from '@/components/ui/button'
import type { Day } from '@/modules/gantt/timeline'
import { cn } from '@/lib/utils'
import { shortKey } from '@/sources/registry'
import { BoardSourceMark } from '@/sources/SourceMark'

type Props = {
  items: Item[]
  day: Day
  now: Day
  chips: Chips
  onAdd: (adding: Adding) => void
}

/** One day as a list. */
export function DayList({ items, day, now, chips, onAdd }: Props) {
  const groups = dayGroups(items, day, now)
  return (
    <div data-day={day} className="nowheel min-w-0 flex-1 overflow-y-auto p-3">
      {groups.length === 0 && (
        <p className="text-muted-foreground px-2 py-1">Nothing planned for this day.</p>
      )}
      {groups.map((group) => (
        <section key={group.name} aria-label={group.name} className="pb-3">
          <h4 className="text-muted-foreground px-2 pb-1 text-xs font-medium tabular-nums">
            {group.name} · {group.items.length}
          </h4>
          {group.items.map(({ task }) => (
            <TaskRow key={taskRef(task)} task={task} place="day" chips={chips} />
          ))}
        </section>
      ))}
      {chips.edit && (
        <Button
          variant="ghost"
          size="sm"
          onClick={(event) => onAdd({ day, at: event.currentTarget })}
        >
          <Plus strokeWidth={1.75} />
          Add task
        </Button>
      )}
    </div>
  )
}

type RowProps = {
  task: Task
  /** Where the row is, so the same task elsewhere does not open with it. */
  place: string
  chips: Chips
}

export function TaskRow({ task, place, chips }: RowProps) {
  const key = shortKey(task.source, task.key, task.type_name)
  const done = task.status_category === 'done'
  return (
    <TaskChip
      chips={chips}
      id={`${place}:${taskRef(task)}`}
      task={task}
      label={`${key} ${task.summary}`}
      className="hover:bg-accent flex h-8 w-full items-center gap-2 rounded-md px-2 text-left"
    >
      <BoardSourceMark source={task.source} />
      <span
        className={cn(
          'text-primary max-w-1/3 shrink-0 truncate font-mono text-xs',
          done && 'line-through',
        )}
      >
        {key}
      </span>
      <span className={cn('min-w-0 flex-1 truncate', done && 'text-muted-foreground')}>
        {task.summary}
      </span>
      <span className="max-w-2/5 shrink-0 truncate *:inline">
        <StatusLozenge task={task} />
      </span>
    </TaskChip>
  )
}
