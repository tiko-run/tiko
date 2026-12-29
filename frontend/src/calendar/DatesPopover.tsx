import { CalendarRange } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { DayFields, type Range } from '@/calendar/DayFields'
import { fitsRange, monday } from '@/calendar/grid'
import type { CalendarSettings } from '@/calendar/settings'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatDay, parseDay, today } from '@/modules/gantt/timeline'

const PRESETS = [2, 4, 6]

/** `weeks` whole weeks from this one. */
function weeksFromNow(weeks: number) {
  const start = monday(today())
  return { start: formatDay(start), end: formatDay(start + weeks * 7 - 1) }
}

type Props = {
  settings: CalendarSettings
  onRange: (range: Range) => void
  side?: 'top' | 'bottom'
  /** Without its word, where the calendar's own bar is narrow. */
  iconOnly?: boolean
}

/** Any days up to a year as the calendar's period. */
export function DatesPopover({ settings: { range }, onRange, side, iconOnly }: Props) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(range ?? weeksFromNow(2))
  const valid =
    Boolean(draft.start && draft.end) && fitsRange(parseDay(draft.start), parseDay(draft.end))
  // A range that holds together shows at once; Enter only closes.
  const pick = (next: Range) => {
    setDraft(next)
    if (next.start && next.end && fitsRange(parseDay(next.start), parseDay(next.end))) onRange(next)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (valid) setOpen(false)
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(range ?? weeksFromNow(2))
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          size={iconOnly ? 'icon-sm' : 'sm'}
          variant={open ? 'secondary' : 'ghost'}
          aria-label="Dates"
          title={iconOnly ? 'Dates' : undefined}
        >
          <CalendarRange className="size-4" strokeWidth={1.75} />
          {!iconOnly && 'Dates'}
        </Button>
      </PopoverTrigger>
      <PopoverContent side={side} className="w-66 p-3">
        <form onSubmit={submit} className="flex flex-col gap-2">
          <div role="group" aria-label="From this week" className="flex gap-1">
            {PRESETS.map((weeks) => (
              <Button
                key={weeks}
                type="button"
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => pick(weeksFromNow(weeks))}
              >
                {weeks} weeks
              </Button>
            ))}
          </div>
          <DayFields value={draft} onChange={pick} />
          {/* Enter needs a button to press. */}
          <input type="submit" hidden />
          {!valid && (
            <p role="alert" className="text-destructive text-ui">
              The end must be after the start, at most a year apart.
            </p>
          )}
        </form>
      </PopoverContent>
    </Popover>
  )
}
