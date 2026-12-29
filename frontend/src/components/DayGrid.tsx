import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { dateOf, dayName, monday, monthStart, sameMonth } from '@/calendar/grid'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { isWeekend, today, type Day } from '@/modules/gantt/timeline'

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
// Always six, so nothing under the grid moves from month to month.
const WEEKS = 6

const STEPS: Record<string, (day: Day) => Day> = {
  ArrowLeft: (day) => day - 1,
  ArrowRight: (day) => day + 1,
  ArrowUp: (day) => day - 7,
  ArrowDown: (day) => day + 7,
  Home: monday,
  End: (day) => monday(day) + 6,
  PageUp: (day) => sameDate(day, -1),
  PageDown: (day) => sameDate(day, 1),
}

/** The same date a month away, or that month's last day. */
function sameDate(day: Day, by: number) {
  return Math.min(monthStart(day, by) + dateOf(day) - 1, monthStart(day, by + 1) - 1)
}

const title = (day: Day) =>
  new Date(day * 86_400_000).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  })

type Props = {
  /** The month shown first, and again whenever this day changes. */
  at?: Day
  /** Chosen days: separate ones, or the two ends of `span`. */
  chosen: readonly Day[]
  /** The days between are tinted. */
  span?: { start: Day; end: Day }
  onPick: (day: Day) => void
  disabled?: boolean
  label?: string
}

/** A month to pick days from; arrows, Page Up and Page Down move by keyboard. */
export function DayGrid({ at, chosen, span, onPick, disabled, label = 'Pick a day' }: Props) {
  const now = today()
  const [focus, setFocus] = useState(at ?? now)
  const [seen, setSeen] = useState(at)
  if (at !== seen) {
    setSeen(at)
    if (at !== undefined) setFocus(at)
  }
  const grid = useRef<HTMLDivElement>(null)
  const byKey = useRef(false)
  useEffect(() => {
    if (!byKey.current) return
    byKey.current = false
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }, [focus])

  const move = (event: KeyboardEvent) => {
    const step = STEPS[event.key]
    if (!step) return
    event.preventDefault()
    byKey.current = true
    setFocus(step(focus))
  }
  const first = monday(monthStart(focus))
  return (
    <div className="flex w-full flex-col gap-1">
      <div className="flex items-center gap-1">
        <span className="flex-1 pl-2 text-ui font-medium" aria-live="polite">
          {title(focus)}
        </span>
        {!sameMonth(focus, now) && (
          <Button type="button" size="xs" variant="ghost" onClick={() => setFocus(now)}>
            Today
          </Button>
        )}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label="Previous month"
          onClick={() => setFocus(sameDate(focus, -1))}
        >
          <ChevronLeft strokeWidth={1.75} />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label="Next month"
          onClick={() => setFocus(sameDate(focus, 1))}
        >
          <ChevronRight strokeWidth={1.75} />
        </Button>
      </div>
      <div ref={grid} role="grid" aria-label={label} onKeyDown={move} className="flex flex-col">
        <div role="row" className="grid grid-cols-7">
          {WEEKDAYS.map((name) => (
            <span
              key={name}
              role="columnheader"
              className="text-muted-foreground py-1 text-center text-label"
            >
              {name}
            </span>
          ))}
        </div>
        {Array.from({ length: WEEKS }, (_, week) => (
          <div key={week} role="row" className="grid grid-cols-7 py-px">
            {Array.from({ length: 7 }, (_, column) => {
              const day = first + week * 7 + column
              const on = chosen.includes(day)
              const between = span && day >= span.start && day <= span.end
              return (
                <div
                  key={day}
                  role="gridcell"
                  aria-selected={on || between || false}
                  className={cn(
                    between && 'bg-primary/10',
                    between && (day === span.start || column === 0) && 'rounded-l-md',
                    between && (day === span.end || column === 6) && 'rounded-r-md',
                  )}
                >
                  <button
                    type="button"
                    tabIndex={day === focus ? 0 : -1}
                    disabled={disabled}
                    aria-label={dayName(day)}
                    aria-current={day === now ? 'date' : undefined}
                    onClick={() => {
                      setFocus(day)
                      onPick(day)
                    }}
                    className={cn(
                      'hover:bg-foreground/7 focus-visible:ring-ring relative grid h-7 w-full place-items-center rounded-md text-ui tabular-nums outline-none focus-visible:ring-1',
                      isWeekend(day) && 'text-muted-foreground',
                      !sameMonth(day, focus) && 'text-muted-foreground/50',
                      day === now &&
                        'after:bg-primary font-semibold after:absolute after:bottom-0.5 after:size-1 after:rounded-full',
                      on && 'bg-primary text-primary-foreground hover:bg-primary',
                      on && day === now && 'after:bg-primary-foreground',
                    )}
                  >
                    {dateOf(day)}
                  </button>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
