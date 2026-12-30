import { useState } from 'react'
import { Calendar } from '@/calendar/Calendar'
import type { CalendarSettings, Place } from '@/calendar/settings'
import { useToday } from '@/calendar/useToday'
import { Button } from '@/components/ui/button'
import { calendarSchema } from '@/modules/calendar/schema'
import type { Day } from '@/modules/gantt/timeline'
import { openSettings } from '@/settings/store'
import { setMyDay } from '../open'
import { ShowOnBoard } from '../TaskLine'
import { useMyTasks } from '../tasks'
import type { WidgetProps } from '../widget'

/** What is kept, over the defaults of My day; a week does not fit a phone. */
export function readCalendar(kept: Record<string, unknown>): CalendarSettings {
  const defaults = { view: window.innerWidth < 768 ? 'day' : 'week' }
  const read = calendarSchema.safeParse({ ...defaults, ...kept })
  const { view, range, dueOnly, off } = read.success ? read.data : calendarSchema.parse(defaults)
  return { view, range, dueOnly, off, hideDone: false }
}

// Where the person was stays while the tab lives, and only for that day.
let left: { on: Day; place: Place } | null = null

export function forgetPlace() {
  left = null
}

/** The person's tasks on days, over all of their trackers. */
export function DayCalendar({
  settings,
  onSettings,
  width,
  height,
}: WidgetProps<CalendarSettings>) {
  const { tasks, waiting, none } = useMyTasks()
  const now = useToday()
  const [place, setPlace] = useState<Place>(() => (left?.on === now ? left.place : {}))
  if (none)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="max-w-80 text-body">
          Connect a tracker, and the tasks assigned to you show up here with their dates.
        </p>
        <Button
          onClick={() => {
            setMyDay(false)
            openSettings('tracker')
          }}
        >
          Connect a tracker
        </Button>
      </div>
    )
  return (
    <Calendar
      tasks={tasks}
      settings={settings}
      onSettings={(next) => onSettings(changed(settings, next))}
      place={place}
      onPlace={(next) => {
        const merged = { ...place, ...next }
        left = { on: now, place: merged }
        setPlace(merged)
      }}
      width={width}
      height={height}
      plan={NO_PLAN}
      ownViews
      mine
      below={(task) => <ShowOnBoard task={task} />}
      empty={waiting.length > 0 ? '' : 'No open tasks are assigned to you.'}
    />
  )
}

const NO_PLAN = {}

/** Only what was changed: a week shown by default here must not become the choice of a phone. */
function changed(was: CalendarSettings, next: CalendarSettings): Partial<CalendarSettings> {
  const { view, range, dueOnly, off } = next
  return {
    ...(view !== was.view && { view }),
    ...(range !== was.range && { range }),
    ...(dueOnly !== was.dueOnly && { dueOnly }),
    ...(off !== was.off && { off }),
  }
}
