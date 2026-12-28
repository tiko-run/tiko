import { useOnViewportChange } from '@xyflow/react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import type { Task } from '@/api/tasks'
import { DayList, TaskRow } from '@/calendar/DayList'
import { itemsOf, monday, step, titleOf, weeksOfMonth } from '@/calendar/grid'
import { isOff, trackersOf } from '@/calendar/groups'
import { ProjectFilter } from '@/calendar/ProjectFilter'
import type { CalendarEdit } from '@/calendar/edit'
import type { CalendarSettings, Place, Plan, View } from '@/calendar/settings'
import type { Chips } from '@/calendar/TaskChip'
import { useTaskDrag } from '@/calendar/useTaskDrag'
import { useToday } from '@/calendar/useToday'
import { Week, type Density } from '@/calendar/Week'
import { taskRef } from '@/canvas/tasks-context'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Day } from '@/modules/gantt/timeline'
import { cn } from '@/lib/utils'

type Props = {
  tasks: Task[]
  settings: CalendarSettings
  onSettings: (next: CalendarSettings) => void
  place: Place
  onPlace: (next: Place) => void
  width: number
  height: number
  plan: Plan
  /** Absent for a person who only looks. */
  edit?: CalendarEdit
}

const VIEWS: { value: View; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
]
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// Below this the controls take two rows; which it is depends on the width alone.
const ONE_ROW = 860
const BAR = 44
const TWO_BARS = 80
const HEAD = 25
const UNDATED = 280

/** Tasks on days. The board's module and My day draw this one component. */
export function Calendar(props: Props) {
  const { tasks, settings, onSettings, place, onPlace, width, height, plan, edit } = props
  const now = useToday()
  const day = place.day ?? now
  const view: View = place.peek ? 'day' : settings.view
  const { off, hideDone, dueOnly } = settings
  // One mini-card at a time, by where it was opened; it would drift from a panned board.
  const [open, setOpen] = useState<string | null>(null)
  // The day a task is being added on.
  const [adding, setAdding] = useState<Day | null>(null)
  useOnViewportChange({
    onStart: () => {
      setOpen(null)
      setAdding(null)
    },
  })
  const root = useRef<HTMLDivElement>(null)
  const { drag, press, wasDrag } = useTaskDrag(root, edit?.onPlan)
  // A press that closes a popover only closes it, and does not start adding on the day under it.
  const closes = useRef(false)

  // Without its details a task has no dates and no title to show.
  const readable = useMemo(() => tasks.filter((task) => task.state === 'ok'), [tasks])
  const trackers = useMemo(() => trackersOf(readable), [readable])
  const { items, undated } = useMemo(() => {
    const shown = readable.filter(
      (task) => !isOff(task, off) && !(hideDone && task.status_category === 'done'),
    )
    return itemsOf(shown, dueOnly, now, plan)
  }, [readable, off, hideDone, dueOnly, now, plan])

  const goTo = (next: Day | undefined) => onPlace({ day: next })
  const openDay = (next: Day) => onPlace({ day: next, peek: true })
  const setView = (next: View) => {
    onPlace({ peek: false })
    if (next !== settings.view) onSettings({ ...settings, view: next })
  }

  const wide = width >= ONE_ROW
  const bar = wide ? BAR : TWO_BARS
  const weeks = view === 'month' ? weeksOfMonth(day) : [monday(day)]
  const density: Density = view === 'month' || width < 640 ? 'compact' : 'roomy'
  const chips: Chips = { open, onOpen: setOpen, plan, edit, press, wasDrag }
  const onAdding = (next: Day | null) => {
    if (next === null || !closes.current) setAdding(next)
  }

  return (
    <div
      ref={root}
      className={cn('bg-card flex flex-col text-[13px]', drag && 'cursor-grabbing select-none')}
      style={{ width, height }}
      onPointerDownCapture={() => {
        closes.current = document.querySelector('[data-slot="popover-content"]') !== null
      }}
    >
      <div
        className={cn('flex shrink-0 gap-2 border-b px-2', wide ? 'items-center' : 'flex-col py-2')}
        style={{ height: bar }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Previous ${view}`}
            onClick={() => goTo(step(view, day, -1))}
          >
            <ChevronLeft strokeWidth={1.75} />
          </Button>
          <Button variant="outline" size="sm" onClick={() => goTo(undefined)}>
            Today
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Next ${view}`}
            onClick={() => goTo(step(view, day, 1))}
          >
            <ChevronRight strokeWidth={1.75} />
          </Button>
          <h3 aria-live="polite" className="min-w-0 flex-1 truncate px-1 text-sm font-semibold">
            {titleOf(view, day)}
          </h3>
          {!wide && <Views view={view} onView={setView} />}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {wide && <Views view={view} onView={setView} />}
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            aria-label="Days a task takes"
            value={dueOnly ? 'due' : 'span'}
            onValueChange={(value) =>
              value && onSettings({ ...settings, dueOnly: value === 'due' })
            }
          >
            <ToggleGroupItem value="span">Start to due</ToggleGroupItem>
            <ToggleGroupItem value="due">Due only</ToggleGroupItem>
          </ToggleGroup>
          <ProjectFilter trackers={trackers} settings={settings} onSettings={onSettings} />
          <Button
            variant="outline"
            size="sm"
            aria-pressed={Boolean(place.undated)}
            className={cn('w-28 tabular-nums', place.undated && 'bg-muted')}
            onClick={() => onPlace({ undated: !place.undated })}
          >
            No dates {undated.length}
          </Button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {view === 'day' ? (
          <DayList {...{ items, day, now, chips, adding, onAdding }} />
        ) : (
          <div className="flex min-w-0 flex-1 flex-col">
            <div
              className="text-muted-foreground grid shrink-0 grid-cols-7 border-b text-xs font-medium"
              style={{ height: HEAD }}
            >
              {WEEKDAYS.map((weekday) => (
                <span key={weekday} className="truncate px-2 leading-6">
                  {weekday}
                </span>
              ))}
            </div>
            {weeks.map((first) => (
              <Week
                key={first}
                first={first}
                items={items}
                height={(height - bar - HEAD) / weeks.length}
                density={density}
                month={view === 'month' ? day : undefined}
                now={now}
                onDay={openDay}
                dueOnly={dueOnly}
                {...{ chips, drag, adding, onAdding }}
              />
            ))}
          </div>
        )}
        {readable.length === 0 && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
            <p className="bg-card text-muted-foreground max-w-80 rounded-md border p-4 text-center">
              {edit
                ? 'Click a day to add a task that starts there. Tasks of the cards you put on the board show up here by themselves.'
                : 'No tasks to show yet.'}
            </p>
          </div>
        )}
        {place.undated && (
          <aside
            aria-label="Tasks without dates"
            // Over the days, so opening it moves nothing.
            className="nowheel bg-card animate-in slide-in-from-right absolute inset-y-0 right-0 z-20 max-w-full overflow-y-auto border-l p-2 shadow-lg duration-200 motion-reduce:animate-none"
            style={{ width: UNDATED }}
          >
            <div className="flex h-7 items-center justify-between pl-2">
              <h4 className="font-medium">No dates</h4>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close"
                onClick={() => onPlace({ undated: false })}
              >
                <X strokeWidth={1.75} />
              </Button>
            </div>
            <p className="text-muted-foreground px-2 pb-1 text-xs">
              {undated.length
                ? edit
                  ? 'Drag a task onto a day to plan it.'
                  : 'These tasks have no dates.'
                : 'Every task here has a date.'}
            </p>
            {undated.map((task) => (
              <TaskRow key={taskRef(task)} task={task} place="undated" undated chips={chips} />
            ))}
          </aside>
        )}
      </div>
    </div>
  )
}

function Views({ view, onView }: { view: View; onView: (view: View) => void }) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      spacing={0}
      aria-label="View"
      value={view}
      onValueChange={(value) => value && onView(value as View)}
    >
      {VIEWS.map(({ value, label }) => (
        <ToggleGroupItem key={value} value={value}>
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
