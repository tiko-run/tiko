import {
  dateOf,
  dayName,
  placeWeek,
  weekday,
  type Bar,
  type Item,
  type Period,
} from '@/calendar/grid'
import type { Adding } from '@/calendar/AddTask'
import type { Drag } from '@/calendar/edit'
import { TaskChip, type Chips } from '@/calendar/TaskChip'
import { taskRef } from '@/canvas/tasks-context'
import { formatDate, formatSpan, parseDay, type Day, type Grip } from '@/modules/gantt/timeline'
import { cn } from '@/lib/utils'
import { shortKey } from '@/sources/registry'
import { BoardSourceMark } from '@/sources/SourceMark'

/** Two lines with the key and who has the task, one, a smaller one, or a bare stripe. */
export type Density = 'roomy' | 'compact' | 'small' | 'slim'

type Props = {
  chips: Chips
  drag: Drag | null
  onAdd: (adding: Adding) => void
  dueOnly: boolean
  first: Day
  items: Item[]
  height: number
  density: Density
  /** The days shown; the others of the week are muted, or left empty with `cut`. */
  within: Period
  cut?: boolean
  now: Day
  onDay: (day: Day) => void
}

const LANE = { roomy: 42, compact: 20, small: 16, slim: 5 }
const GAP = { roomy: 4, compact: 2, small: 2, slim: 2 }
const TOP = { roomy: 26, compact: 26, small: 20, slim: 18 }
// The line under the bars for "+3"; stripes have no room for it.
const MORE = { roomy: 18, compact: 18, small: 16, slim: 0 }

const FILL = {
  new: 'bg-status-new text-status-new-foreground',
  indeterminate: 'bg-status-progress text-status-progress-foreground',
  done: 'bg-status-done text-status-done-foreground',
}

// A stripe takes the ink of its status: the fill alone is too pale at this height.
const STRIPE = {
  new: 'bg-status-new-foreground/50 dark:bg-status-new/70',
  indeterminate: 'bg-status-progress-foreground/60 dark:bg-status-progress',
  done: 'bg-status-done-foreground/60 dark:bg-status-done',
}

/** Seven days with the tasks that cross them. */
export function Week(props: Props) {
  const { first, items, height, density, within, cut, now, onDay, chips, drag, onAdd, dueOnly } =
    props
  const { edit, press } = chips
  const lane = LANE[density] + GAP[density]
  const top = TOP[density]
  const tiny = density === 'small' || density === 'slim'
  const lanes = Math.max(1, Math.floor((height - top - MORE[density]) / lane))
  const { bars, more } = placeWeek(items, first, lanes, cut ? within : undefined)
  return (
    <div className={cn('relative', !cut && 'border-b last:border-b-0')} style={{ height }}>
      <div className="grid h-full grid-cols-7">
        {more.map((hidden, column) => {
          const day = first + column
          const out = day < within.first || day > within.last
          if (out && cut) return <div key={day} />
          return (
            <div
              key={day}
              data-day={day}
              onClick={(event) => {
                if (edit && event.target === event.currentTarget)
                  onAdd({ day, at: event.currentTarget })
              }}
              className={cn(
                'relative min-w-0',
                cut ? 'px-0.5' : 'border-l p-1 first:border-l-0',
                edit && 'cursor-cell',
                weekday(day) >= 5 && 'bg-muted/50',
              )}
            >
              <button
                type="button"
                aria-label={dayName(day)}
                aria-current={day === now ? 'date' : undefined}
                onClick={() => onDay(day)}
                className={cn(
                  'hover:bg-accent rounded-full px-1 tabular-nums',
                  tiny ? 'h-4 min-w-4 text-[11px] leading-4' : 'h-5 min-w-5 text-xs',
                  out && 'text-muted-foreground',
                  day === now &&
                    'bg-primary text-primary-foreground hover:bg-primary font-semibold',
                )}
              >
                {dateOf(day)}
              </button>
              {hidden > 0 && density !== 'slim' && (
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
            chips={chips}
            id={chip}
            task={bar.task}
            label={labelOf(bar)}
            onPointerDown={(event) => {
              const grip = (event.target as HTMLElement).dataset.grip as Grip | undefined
              press(event, {
                task: bar.task,
                grip: grip ?? 'move',
                // On its due day alone it still moves with all its days.
                span: { start: bar.start, end: bar.to },
                lane: bar.lane,
              })
            }}
            className={cn(
              'absolute truncate text-left hover:brightness-95 focus-visible:z-10',
              density === 'slim'
                ? STRIPE[bar.task.status_category]
                : FILL[bar.task.status_category],
              density === 'small' ? 'px-1 text-[11px] leading-4' : 'px-1.5 text-xs',
              !bar.cutStart && 'rounded-l-[4px]',
              !bar.cutEnd && 'rounded-r-[4px]',
              !bar.cutEnd && density !== 'slim' && 'border-r-[3px] border-current',
              !bar.cutEnd &&
                density !== 'slim' &&
                bar.due === undefined &&
                'border-r-2 border-dashed',
              bar.moved &&
                !bar.late &&
                'outline-warning outline-1 -outline-offset-1 outline-dashed',
              edit && 'cursor-grab touch-none',
              drag?.task === bar.task && 'opacity-40',
              bar.late &&
                (density === 'slim'
                  ? 'bg-destructive'
                  : 'ring-destructive ring-[1.5px] ring-inset'),
            )}
            style={{
              left: `calc(${(bar.left / 7) * 100}% + ${bar.cutStart ? 0 : 3}px)`,
              width: `calc(${((bar.right - bar.left + 1) / 7) * 100}% - ${(bar.cutStart ? 0 : 3) + (bar.cutEnd ? 0 : 3)}px)`,
              top: top + bar.lane * lane,
              height: LANE[density],
            }}
          >
            {density !== 'slim' && <BarText bar={bar} density={density} />}
            {edit && !dueOnly && !bar.cutStart && (
              <span data-grip="start" className="absolute inset-y-0 left-0 w-2 cursor-ew-resize" />
            )}
            {edit && !dueOnly && !bar.cutEnd && (
              <span data-grip="end" className="absolute inset-y-0 right-0 w-2 cursor-ew-resize" />
            )}
          </TaskChip>
        )
      })}
      {drag && (
        <Landing
          drag={drag}
          first={first}
          top={top + Math.min(drag.lane, lanes - 1) * lane}
          height={LANE[density]}
        />
      )}
    </div>
  )
}

/** Where a dragged task would land in this week, over what is there. */
function Landing(props: { drag: Drag; first: Day; top: number; height: number }) {
  const { drag, first, top, height } = props
  const from = Math.max(drag.start, first)
  const to = Math.min(drag.end, first + 6)
  if (from > to) return null
  return (
    <div
      className="border-primary bg-accent text-primary pointer-events-none absolute z-10 truncate rounded-[4px] border border-dashed px-1.5 text-xs leading-[18px] font-medium"
      style={{
        left: `${((from - first) / 7) * 100}%`,
        width: `${((to - from + 1) / 7) * 100}%`,
        top,
        height,
      }}
    >
      {height > 10 && formatSpan(drag)}
    </div>
  )
}

function BarText({ bar: { task }, density }: { bar: Bar; density: Density }) {
  const mark = <BoardSourceMark source={task.source} className="mr-1 align-[-2px]" />
  const done = task.status_category === 'done'
  if (density !== 'roomy')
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

function labelOf({ task, late, moved, start, to }: Bar) {
  const key = shortKey(task.source, task.key, task.type_name)
  const when =
    moved || !(task.due || task.start)
      ? `planned ${formatSpan({ start, end: to })}`
      : task.due
        ? `${late ? 'overdue since' : 'due'} ${formatDate(parseDay(task.due))}`
        : `starts ${formatDate(parseDay(task.start!))}`
  return `${key} ${task.summary}, ${when}`
}
