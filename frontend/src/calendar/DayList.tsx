import type { Task } from '@/api/tasks'
import { dayGroups, type Item } from '@/calendar/grid'
import { TaskChip } from '@/calendar/TaskChip'
import { StatusLozenge } from '@/canvas/nodes/TaskBits'
import { taskRef } from '@/canvas/tasks-context'
import type { Day } from '@/modules/gantt/timeline'
import { cn } from '@/lib/utils'
import { shortKey } from '@/sources/registry'
import { BoardSourceMark } from '@/sources/SourceMark'

export type Chips = {
  /** The chip whose mini-card is open. */
  open: string | null
  onOpen: (chip: string | null) => void
  /** Takes a task off the calendar; undefined for one that comes from elsewhere on the board. */
  removeOf?: (task: Task) => (() => void) | undefined
}

type Props = Chips & { items: Item[]; day: Day; now: Day }

/** One day as a list. */
export function DayList({ items, day, now, ...chips }: Props) {
  const groups = dayGroups(items, day, now)
  return (
    <div className="nowheel min-w-0 flex-1 overflow-y-auto p-3">
      {groups.length === 0 && (
        <p className="text-muted-foreground px-2 py-1">Nothing planned for this day.</p>
      )}
      {groups.map((group) => (
        <section key={group.name} aria-label={group.name} className="pb-3">
          <h4 className="text-muted-foreground px-2 pb-1 text-xs font-medium tabular-nums">
            {group.name} · {group.items.length}
          </h4>
          {group.items.map(({ task }) => (
            <TaskRow key={taskRef(task)} task={task} place="day" {...chips} />
          ))}
        </section>
      ))}
    </div>
  )
}

type RowProps = Chips & {
  task: Task
  /** Where the row is, so the same task elsewhere does not open with it. */
  place: string
  /** Only the title, for a narrow list. */
  plain?: boolean
}

export function TaskRow({ task, place, plain, open, onOpen, removeOf }: RowProps) {
  const chip = `${place}:${taskRef(task)}`
  const key = shortKey(task.source, task.key, task.type_name)
  const done = task.status_category === 'done'
  return (
    <TaskChip
      task={task}
      label={`${key} ${task.summary}`}
      open={open === chip}
      onOpen={(next) => onOpen(next ? chip : null)}
      onRemove={removeOf?.(task)}
      className="hover:bg-accent flex h-8 w-full items-center gap-2 rounded-md px-2 text-left"
    >
      <BoardSourceMark source={task.source} />
      {!plain && (
        <span className={cn('text-primary font-mono text-xs', done && 'line-through')}>{key}</span>
      )}
      <span className={cn('min-w-0 flex-1 truncate', done && 'text-muted-foreground')}>
        {task.summary}
      </span>
      {!plain && <StatusLozenge task={task} />}
    </TaskChip>
  )
}
