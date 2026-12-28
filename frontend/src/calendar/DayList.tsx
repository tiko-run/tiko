import type { Task } from '@/api/tasks'
import { AddTask } from '@/calendar/AddTask'
import { dayGroups, type Item } from '@/calendar/grid'
import { TaskChip, type Chips } from '@/calendar/TaskChip'
import { StatusLozenge } from '@/canvas/nodes/TaskBits'
import { taskRef } from '@/canvas/tasks-context'
import type { Day } from '@/modules/gantt/timeline'
import { cn } from '@/lib/utils'
import { shortKey } from '@/sources/registry'
import { BoardSourceMark } from '@/sources/SourceMark'

type Props = {
  items: Item[]
  day: Day
  now: Day
  chips: Chips
  adding: Day | null
  onAdding: (day: Day | null) => void
}

/** One day as a list. */
export function DayList({ items, day, now, chips, adding, onAdding }: Props) {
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
        <AddTask
          day={day}
          open={adding === day}
          onOpen={(open) => onAdding(open ? day : null)}
          edit={chips.edit}
          label="Add task"
        />
      )}
    </div>
  )
}

type RowProps = {
  task: Task
  /** Where the row is, so the same task elsewhere does not open with it. */
  place: string
  chips: Chips
  /** Only the title, in the list of tasks without dates; the row can be dragged onto a day. */
  undated?: boolean
}

export function TaskRow({ task, place, undated, chips }: RowProps) {
  const key = shortKey(task.source, task.key, task.type_name)
  const done = task.status_category === 'done'
  return (
    <TaskChip
      chips={chips}
      id={`${place}:${taskRef(task)}`}
      task={task}
      label={`${key} ${task.summary}`}
      onPointerDown={(event) => undated && chips.press(event, { task, grip: 'move', lane: 0 })}
      className={cn(
        'hover:bg-accent flex h-8 w-full items-center gap-2 rounded-md px-2 text-left',
        undated && chips.edit && 'cursor-grab touch-none',
      )}
    >
      <BoardSourceMark source={task.source} />
      {!undated && (
        <span className={cn('text-primary font-mono text-xs', done && 'line-through')}>{key}</span>
      )}
      <span className={cn('min-w-0 flex-1 truncate', done && 'text-muted-foreground')}>
        {task.summary}
      </span>
      {!undated && <StatusLozenge task={task} />}
    </TaskChip>
  )
}
