import {
  dateOf,
  dayName,
  placeWeek,
  sameMonth,
  weekday,
  type Bar,
  type Item,
} from '@/calendar/grid'
import type { Chips } from '@/calendar/DayList'
import { TaskChip } from '@/calendar/TaskChip'
import { taskRef } from '@/canvas/tasks-context'
import { formatDate, parseDay, type Day } from '@/modules/gantt/timeline'
import { cn } from '@/lib/utils'
import { shortKey } from '@/sources/registry'
import { BoardSourceMark } from '@/sources/SourceMark'

/** A bar of one line, or of two with the key and who has the task. */
export type Density = 'compact' | 'roomy'

type Props = Chips & {
  first: Day
  items: Item[]
  height: number
  density: Density
  /** Any day of the open month: the others are muted. */
  month?: Day
  now: Day
  onDay: (day: Day) => void
}

const LANE = { compact: 20, roomy: 42 }
const GAP = { compact: 2, roomy: 4 }
const TOP = 26
// The line under the bars for "+3".
const MORE = 18

const FILL = {
  new: 'bg-status-new text-status-new-foreground',
  indeterminate: 'bg-status-progress text-status-progress-foreground',
  done: 'bg-status-done text-status-done-foreground',
}

/** Seven days with the tasks that cross them. */
export function Week(props: Props) {
  const { first, items, height, density, month, now, onDay, open, onOpen, removeOf } = props
  const lane = LANE[density] + GAP[density]
  const lanes = Math.max(1, Math.floor((height - TOP - MORE) / lane))
  const { bars, more } = placeWeek(items, first, lanes)
  return (
    <div className="relative border-b last:border-b-0" style={{ height }}>
      <div className="grid h-full grid-cols-7">
        {more.map((hidden, column) => {
          const day = first + column
          const out = month !== undefined && !sameMonth(day, month)
          return (
            <div
              key={day}
              data-day={day}
              className={cn(
                'relative min-w-0 border-l p-1 first:border-l-0',
                weekday(day) >= 5 && 'bg-muted/50',
              )}
            >
              <button
                type="button"
                aria-label={dayName(day)}
                aria-current={day === now ? 'date' : undefined}
                onClick={() => onDay(day)}
                className={cn(
                  'hover:bg-accent h-5 min-w-5 rounded-full px-1 text-xs tabular-nums',
                  out && 'text-muted-foreground',
                  day === now &&
                    'bg-primary text-primary-foreground hover:bg-primary font-semibold',
                )}
              >
                {dateOf(day)}
              </button>
              {hidden > 0 && (
                <button
                  type="button"
                  aria-label={`${hidden} more on ${dayName(day)}`}
                  onClick={() => onDay(day)}
                  className="text-muted-foreground hover:text-foreground absolute bottom-0 left-1 h-4 px-1 text-[11px] leading-4 tabular-nums"
                >
                  +{hidden}
                </button>
              )}
            </div>
          )
        })}
      </div>
      {bars.map((bar) => {
        const chip = `${first}:${taskRef(bar.task)}`
        return (
          <TaskChip
            key={chip}
            task={bar.task}
            label={labelOf(bar)}
            open={open === chip}
            onOpen={(next) => onOpen(next ? chip : null)}
            onRemove={removeOf?.(bar.task)}
            className={cn(
              'absolute truncate px-1.5 text-left text-xs hover:brightness-95 focus-visible:z-10',
              FILL[bar.task.status_category],
              !bar.cutStart && 'rounded-l-[4px]',
              !bar.cutEnd && 'rounded-r-[4px] border-r-[3px] border-current',
              !bar.cutEnd && !bar.task.due && 'border-r-2 border-dashed',
              bar.late && 'ring-destructive ring-[1.5px] ring-inset',
            )}
            style={{
              left: `calc(${(bar.left / 7) * 100}% + ${bar.cutStart ? 0 : 3}px)`,
              width: `calc(${((bar.right - bar.left + 1) / 7) * 100}% - ${(bar.cutStart ? 0 : 3) + (bar.cutEnd ? 0 : 3)}px)`,
              top: TOP + bar.lane * lane,
              height: LANE[density],
            }}
          >
            <BarText bar={bar} density={density} />
          </TaskChip>
        )
      })}
    </div>
  )
}

function BarText({ bar: { task }, density }: { bar: Bar; density: Density }) {
  const mark = <BoardSourceMark source={task.source} className="mr-1 align-[-2px]" />
  const done = task.status_category === 'done'
  if (density === 'compact')
    return (
      <>
        {mark}
        <span className={cn(done && 'line-through')}>{task.summary}</span>
      </>
    )
  return (
    <>
      <span className={cn('block truncate font-medium', done && 'line-through')}>
        {task.summary}
      </span>
      <span className="block truncate">
        {mark}
        <span className="font-mono">{shortKey(task.source, task.key, task.type_name)}</span>
        {task.assignee_name && ` · ${task.assignee_name}`}
      </span>
    </>
  )
}

function labelOf({ task, late }: Bar) {
  const key = shortKey(task.source, task.key, task.type_name)
  const when = task.due
    ? `${late ? 'overdue since' : 'due'} ${formatDate(parseDay(task.due))}`
    : `starts ${formatDate(parseDay(task.start!))}`
  return `${key} ${task.summary}, ${when}`
}
