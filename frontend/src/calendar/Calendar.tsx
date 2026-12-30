import { ChevronLeft, ChevronRight, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useViewportStart } from '@/canvas/viewport-start'
import type { Task } from '@/api/tasks'
import { AddTask, type Adding } from '@/calendar/AddTask'
import { DatesPopover } from '@/calendar/DatesPopover'
import { DayList } from '@/calendar/DayList'
import { minWeek } from '@/calendar/density'
import type { CalendarEdit } from '@/calendar/edit'
import { itemsOf, periodOf, titleOf, weeksOf } from '@/calendar/grid'
import { isOff, trackersOf } from '@/calendar/groups'
import { Months } from '@/calendar/Months'
import { ProjectFilter } from '@/calendar/ProjectFilter'
import type { CalendarSettings, Place, Plan, View } from '@/calendar/settings'
import type { Chips } from '@/calendar/TaskChip'
import { useTaskDrag } from '@/calendar/useTaskDrag'
import { useToday } from '@/calendar/useToday'
import { ViewMenu } from '@/calendar/ViewMenu'
import { Week } from '@/calendar/Week'
import { Button } from '@/components/ui/button'
import { parseDay, type Day } from '@/modules/gantt/timeline'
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
  /** Whether the view is picked here and not in a toolbar outside. */
  ownViews?: boolean
  /** The person's own open tasks, on no board. */
  mine?: boolean
  below?: Chips['below']
  /** What an empty calendar says; an empty text says nothing. */
  empty?: string
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const BAR = 44
// Narrow and with the views in the bar: the period takes a line of its own.
const TALL_BAR = 76
const NARROW = 520
const HEAD = 25
// Own dates up to this long are drawn as weeks, longer ones as months side by side.
const MAX_WEEKS = 9
const LONG: View[] = ['quarter', 'half', 'year']

/** Tasks on days. The board's module and My day draw this one component. */
export function Calendar(props: Props) {
  const { tasks, settings, onSettings, place, onPlace, width, height, plan, edit, mine } = props
  const narrow = props.ownViews === true && width < NARROW
  const bar = narrow ? TALL_BAR : BAR
  const now = useToday()
  const { off, hideDone, dueOnly } = settings
  // One mini-card at a time, by where it was opened; it would drift from a panned board.
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState<Adding | null>(null)
  useViewportStart(open !== null || adding !== null, () => {
    setOpen(null)
    setAdding(null)
  })
  const root = useRef<HTMLDivElement>(null)
  const { drag, press, wasDrag } = useTaskDrag(root, edit?.onPlan)
  // A press that closes a popover only closes it, and does not start adding on the day under it.
  const closes = useRef(false)

  const message =
    props.empty ??
    (edit
      ? 'Click a day to add a task that starts there. Tasks of the cards you put on the board show up here by themselves.'
      : 'No tasks to show yet.')

  // Without its details a task has no dates and no title to show.
  const readable = useMemo(() => tasks.filter((task) => task.state === 'ok'), [tasks])
  const trackers = useMemo(() => trackersOf(readable), [readable])
  const { items, undated } = useMemo(() => {
    const shown = readable.filter(
      (task) => !isOff(task, off) && !(hideDone && task.status_category === 'done'),
    )
    return itemsOf(shown, dueOnly, now, plan)
  }, [readable, off, hideDone, dueOnly, now, plan])

  const range = settings.range && {
    start: parseDay(settings.range.start),
    end: parseDay(settings.range.end),
  }
  const within = settings.view === 'custom' && range ? `${range.start}:${range.end}` : undefined
  const peek =
    place.peek?.over === settings.view && place.within === within ? place.peek : undefined
  // Another view or other dates picked since: coming back to the first one must not bring the day back.
  const stale = place.peek !== undefined && !peek
  useEffect(() => {
    if (stale) onPlace({ peek: undefined })
  }, [stale, onPlace])
  const view: View = peek?.view ?? settings.view
  const day =
    (within === undefined || place.within === within ? place.day : undefined) ??
    (within === undefined ? now : range!.start)
  const period = periodOf(view, day, range)

  const goTo = (next: Day | undefined) => onPlace({ day: next, within })
  const look = (to: 'day' | 'month') => (next: Day) =>
    onPlace({ day: next, within, peek: { view: to, over: settings.view } })

  const weeks = weeksOf(period)
  const months = LONG.includes(view) || weeks.length > MAX_WEEKS
  const body = height - bar
  // Many weeks in a low calendar: smaller bars first, then it scrolls.
  const fits = (body - HEAD) / weeks.length
  const density =
    weeks.length <= 2 && width >= 640 ? 'roomy' : fits < minWeek('compact') ? 'small' : 'compact'
  const week = Math.max(fits, minWeek(density))
  const chips: Chips = {
    ...{ open, onOpen: setOpen, plan, edit, press, wasDrag, mine },
    below: props.below,
  }
  const onAdd = (next: Adding) => {
    if (!closes.current) setAdding(next)
  }
  const shared = { items, chips, drag, dueOnly, now, onAdd, onDay: look('day') }

  return (
    <div
      ref={root}
      className={cn(
        'bg-card flex max-h-full max-w-full flex-col text-ui',
        drag && 'cursor-grabbing select-none',
      )}
      style={{ width, height }}
      onPointerDownCapture={() => {
        closes.current = document.querySelector('[data-slot="popover-content"]') !== null
      }}
      // A key press closes nothing under the pointer, so it always adds.
      onKeyDownCapture={() => {
        closes.current = false
      }}
    >
      <div
        className={cn(
          'flex shrink-0 items-center gap-1 border-b px-2',
          narrow && 'flex-wrap content-center',
        )}
        style={{ height: bar }}
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Earlier"
          onClick={() => goTo(period.first - 1)}
        >
          <ChevronLeft strokeWidth={1.75} />
        </Button>
        <Button variant="outline" size="sm" onClick={() => goTo(within ? now : undefined)}>
          Today
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Later"
          onClick={() => goTo(period.last + 1)}
        >
          <ChevronRight strokeWidth={1.75} />
        </Button>
        <h3
          aria-live="polite"
          className={cn(
            'min-w-0 flex-1 truncate px-1 text-sm font-semibold',
            narrow && '-order-1 basis-full',
          )}
        >
          {titleOf(view, period)}
        </h3>
        {peek && (
          <Button variant="ghost" size="sm" onClick={() => onPlace({ peek: undefined })}>
            <Undo2 strokeWidth={1.75} />
            Back
          </Button>
        )}
        {props.ownViews && (
          <>
            <ViewMenu
              settings={settings}
              onView={(next) => onSettings({ ...settings, view: next })}
            />
            <DatesPopover
              settings={settings}
              onRange={(next) => onSettings({ ...settings, view: 'custom', range: next })}
              iconOnly
            />
          </>
        )}
        <ProjectFilter
          mine={mine}
          short={narrow}
          trackers={trackers}
          undated={undated.length}
          settings={settings}
          onSettings={onSettings}
        />
      </div>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {view === 'day' ? (
          <DayList {...{ items, day, now, chips, onAdd }} />
        ) : months ? (
          <Months {...shared} {...{ period, width }} height={body} onMonth={look('month')} />
        ) : (
          <div
            className={cn('flex min-w-0 flex-1 flex-col', week > fits && 'nowheel overflow-y-auto')}
          >
            <div
              className="text-muted-foreground bg-card sticky top-0 z-20 grid shrink-0 grid-cols-7 border-b text-xs font-medium"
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
                {...shared}
                first={first}
                within={period}
                height={week}
                density={density}
              />
            ))}
          </div>
        )}
        {readable.length === 0 && message && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
            <p className="bg-card text-muted-foreground max-w-80 rounded-md border p-4 text-center">
              {message}
            </p>
          </div>
        )}
      </div>
      {adding && edit && <AddTask {...{ adding, edit, undated }} onClose={() => setAdding(null)} />}
    </div>
  )
}
