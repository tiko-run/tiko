import { dateOf, dayName, dueCounts, monthName, monthsOf, weekday, weeksOf } from '@/calendar/grid'
import { Button } from '@/components/ui/button'
import type { Period } from '@/calendar/grid'
import { minWeek, type Density } from '@/calendar/density'
import { Week } from '@/calendar/Week'
import type { Day } from '@/modules/gantt/timeline'
import { cn } from '@/lib/utils'

type Props = Omit<
  React.ComponentProps<typeof Week>,
  'first' | 'height' | 'density' | 'within' | 'cut'
> & {
  period: Period
  width: number
  height: number
  onMonth: (day: Day) => void
}

const TITLE = 28
// Every month has room for six weeks, so their rows line up side by side.
const WEEKS = 6
const MIN_HEAT = 16

/** How many months stand side by side, and how much of a task each day can show. */
function layout(count: number, width: number): { columns: number; density: Density | 'heat' } {
  if (count <= 4) return { columns: width < 700 ? 1 : count, density: 'small' }
  if (count <= 6) return { columns: width < 600 ? 2 : 3, density: 'slim' }
  return { columns: width < 600 ? 3 : width < 1200 ? 4 : 6, density: 'heat' }
}

/** A long period as small months. */
export function Months({ period, width, height, onMonth, ...week }: Props) {
  const months = monthsOf(period)
  const { columns, density } = layout(months.length, width)
  const rows = Math.ceil(months.length / columns)
  // Hairlines between the months take a pixel each.
  const fits = Math.floor(((height - (rows - 1)) / rows - TITLE) / WEEKS)
  const row = Math.max(fits, density === 'heat' ? MIN_HEAT : minWeek(density))
  const counts = density === 'heat' ? dueCounts(week.items) : undefined
  return (
    <div
      className={cn(
        'bg-border grid min-w-0 flex-1 gap-px',
        row > fits && 'nowheel overflow-y-auto',
      )}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {months.map((month) => (
        <section
          key={month.first}
          aria-label={monthName(month.first)}
          className="bg-card min-w-0 px-1"
        >
          <h4 className="flex items-center" style={{ height: TITLE }}>
            <Button
              variant="ghost"
              size="xs"
              type="button"
              className="w-fit px-1 font-semibold"
              onClick={() => onMonth(month.first)}
            >
              {monthName(month.first)}
            </Button>
          </h4>
          {weeksOf(month).map((first) =>
            density === 'heat' ? (
              <HeatWeek
                key={first}
                {...{ first, within: month, height: row, counts: counts! }}
                now={week.now}
                onDay={week.onDay}
              />
            ) : (
              <Week key={first} {...week} {...{ first, density, within: month, height: row }} cut />
            ),
          )}
        </section>
      ))}
    </div>
  )
}

const HEAT = ['', 'bg-primary/15', 'bg-primary/35', 'bg-primary/70 text-primary-foreground']

/** Days tinted by how many tasks are due. */
function HeatWeek(props: {
  first: Day
  within: Period
  height: number
  counts: Map<Day, number>
  now: Day
  onDay: (day: Day) => void
}) {
  const { first, within, height, counts, now, onDay } = props
  return (
    <div className="grid grid-cols-7 gap-px pb-px" style={{ height }}>
      {Array.from({ length: 7 }, (_, column) => {
        const day = first + column
        if (day < within.first || day > within.last) return <span key={day} />
        const due = counts.get(day) ?? 0
        const label = `${dayName(day)}, ${due} due`
        return (
          <button
            key={day}
            type="button"
            aria-label={label}
            title={label}
            aria-current={day === now ? 'date' : undefined}
            onClick={() => onDay(day)}
            className={cn(
              'hover:ring-primary min-h-0 min-w-0 rounded-tag text-label tabular-nums hover:ring-1',
              weekday(day) >= 5 && 'text-muted-foreground',
              HEAT[Math.min(due, 3)],
              day === now && 'ring-primary font-semibold ring-[1.5px] ring-inset',
            )}
          >
            {dateOf(day)}
          </button>
        )
      })}
    </div>
  )
}
